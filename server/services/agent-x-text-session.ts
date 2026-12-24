import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { requireActor } from '../auth/require-actor';
import { buildAgentXGuideRequest, extractSaiResponse, openAiAgentXGuideProvider, readGuideGovernance, type AgentXGuideProvider, type GuideResult } from '../ai/agent-x-guide';
import { appendAuthoredOpening } from '../ai/agent-x-guide-opening';
import { splitVoiceChunks } from './agent-x-voice-chunks';
import type { PreparedIntroductionRuntime } from './agent-x-prepared-introduction';
import { configuredAgentXRepository, openAgentXSession, type AgentXActorClient, type AgentXSessionRepository } from './agent-x-session-service';

import type { SaiHistoryRepository } from '../data/history-repository';
type BudgetReservation = { settle(result: { kind: GuideResult['kind']; usage: { inputTokens: number; outputTokens: number } | null }): Promise<void> };
type PilotBudget = { reserve(input: { actorId: string; model: string; inputBytes: number; maxOutputTokens: number }): Promise<BudgetReservation | null> };
type Dependencies = {
  repository?: AgentXSessionRepository; actorClient?: AgentXActorClient; sources?: string; governance?: string;
  model: string; maxOutputTokens: number; budget: PilotBudget; provider?: AgentXGuideProvider; participantHistory?: SaiHistoryRepository; preparedIntroduction?:PreparedIntroductionRuntime;
};
type GuideEvent = {kind:'opening';inputId:string}|{kind:'participant';inputId:string;transcript:string}|{kind:'resume';inputId:string};
type VoiceCommit = {turnId:string;state:'complete'|'interrupted';deliveredText:string;undeliveredText:string};
type PendingVoice = {turnId:string;event:GuideEvent;text:string;chunks:string[]};
type Failure = {kind:'busy'|'budget_blocked'|'accounting_error'|'context_limit'|'opening_not_available'|'restart_required'|'no_turn'};

// Isolated integration draft against actual pilot engine. Existing text send contract retained.
// Coaching history and speech-delivery tracking remain process local, never durable lesson completion.
export async function createAgentXTextSession(deps: Dependencies) {
  const governance = readGuideGovernance(deps.governance);
  const repository = deps.repository ?? configuredAgentXRepository();
  const opening = await openAgentXSession({ repository, actorClient: deps.actorClient, sources: deps.sources });
  if (opening.kind !== 'ready') return opening;
  const { actorId, source, mode, checkpoint } = opening;
  if(deps.participantHistory)await deps.participantHistory.list(actorId);
  const key = { sessionKey: source.sessionKey, scriptVersion: source.scriptVersion };
  const provider = deps.provider ?? openAiAgentXGuideProvider();
  const history: { role: 'user' | 'assistant'; content: string }[] = [];
  let active = true, busy = false;
  let openingBegun = false, textOpening: Extract<GuideResult,{kind:'success'}>|null = null;
  let pendingVoice: PendingVoice|null = null, undeliveredVoiceText = '';

  // Derive the spoken ending from this exact approved snapshot, not a model
  // completion flag or browser-provided curriculum. Become's trailing status
  // labels follow its closing guide-only note and are not the spoken boundary.
  const normalized=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const paragraphs=source.paragraphs.map(p=>p.trim()).filter(Boolean);
  const closingNote=source.sessionKey==='become-second'?paragraphs.reduce((last,p,i)=>/^\[Guide only:/i.test(p)?i:last,-1):-1;
  const spoken=(source.sessionKey==='become-second'?(closingNote<0?[]:paragraphs.slice(0,closingNote)):paragraphs).filter(p=>!p.startsWith('['));
  const ending=normalized(spoken.at(-1)??'');
  function completionReady(){
    if(!active||busy||!openingBegun||pendingVoice||undeliveredVoiceText.trim()||!ending)return false;
    const delivered=normalized(history.filter(t=>t.role==='assistant').map(t=>t.content).join(' '));
    return (' '+delivered+' ').includes(' '+ending+' ');
  }

  async function verifyActive() {
    const actor = await requireActor(deps.actorClient);
    if (actor.id !== actorId) throw new Error('Agent X session belongs to another participant.');
    const current = await repository.get(actorId, key);
    if (!active || current?.state !== 'active' || current.revision !== checkpoint.revision) throw new Error('Agent X session is no longer active.');
  }
  function close() { active = false; history.length = 0; textOpening=null; pendingVoice=null; undeliveredVoiceText=''; }

  async function generate(event:Exclude<GuideEvent,{kind:'resume'}>):Promise<GuideResult|Failure> {
    await verifyActive();
    const transcript=event.kind==='participant'?event.transcript:undefined;
    if (transcript!==undefined && (typeof transcript !== 'string' || !transcript.trim() || transcript.length > 12000)) throw new Error('Invalid participant message.');
    if (history.reduce((n, item) => n + item.content.length, (transcript?.length??0)+undeliveredVoiceText.length) > 100000) return { kind: 'context_limit' };
    const savedContext=deps.participantHistory?await deps.participantHistory.list(actorId):undefined;
    await verifyActive();
    const requestBase = buildAgentXGuideRequest({ source, mode, governance, model: deps.model, maxOutputTokens: deps.maxOutputTokens,
      history, participantText:transcript, undeliveredVoiceText, savedContext });
    const request = event.kind==='opening'?appendAuthoredOpening(requestBase,mode):requestBase;
    const reservation = await deps.budget.reserve({ actorId, model: request.model, inputBytes: Buffer.byteLength(JSON.stringify(request)), maxOutputTokens: request.max_output_tokens });
    if (!reservation) return { kind: 'budget_blocked' };
    // Reservation can block on a concurrent worker. Revalidate the actor and
    // checkpoint before any paid request, especially after socket disposal.
    try { await verifyActive(); }
    catch (error) {
      try { await reservation.settle({ kind: 'unavailable', usage: null }); }
      catch { close(); return { kind: 'accounting_error' }; }
      throw error;
    }
    let result: GuideResult;
    try { result = await provider.respond(request); } catch { result = { kind: 'provider_error' }; }
    // Failed/unknown transport must not be treated as free.
    try { await reservation.settle({ kind: result.kind, usage: result.kind === 'success' ? result.usage : null }); }
    catch { close(); return { kind: 'accounting_error' }; }
    await verifyActive();
    if(result.kind==='success'&&deps.participantHistory){
      const parsed=extractSaiResponse(result.text,transcript);
      if(!parsed.spoken.trim())return {kind:'incomplete'};
      if(parsed.excerpt){
        try{await deps.participantHistory.save(actorId,source,parsed.excerpt);}catch{return {kind:'unavailable'};}
      }
      await verifyActive();
      return {...result,text:event.kind==='opening'&&mode==='welcome-back-and-restart'?'Welcome back.\n\n'+parsed.spoken:parsed.spoken};
    }
    if(result.kind==='success'&&event.kind==='opening'&&mode==='welcome-back-and-restart'&&result.text.trim())return {...result,text:'Welcome back.\n\n'+result.text};
    return result;
  }
  function record(event:GuideEvent,delivered:string,undelivered:string) {
    if(event.kind==='participant') history.push({role:'user',content:event.transcript});
    if(delivered) history.push({role:'assistant',content:delivered});
    undeliveredVoiceText=undelivered;
  }

  return {
    kind: 'ready' as const, mode, sessionKey: source.sessionKey, scriptVersion: source.scriptVersion,
    async begin():Promise<GuideResult|Failure> {
      if(busy||pendingVoice) return {kind:'busy'};
      busy=true;
      try {
        await verifyActive();
        if(textOpening) return textOpening;
        if(openingBegun||history.length) return {kind:'opening_not_available'};
        const event:GuideEvent={kind:'opening',inputId:'application-opening'};
        const result=await generate(event);
        if(result.kind==='provider_error'||result.kind==='timeout') {close();return {kind:'restart_required'};}
        if(result.kind==='success') {
          openingBegun=true;
          record(event,result.text,'');
          textOpening=result;
        }
        return result;
      } finally {busy=false;}
    },
    async send(participantText: string): Promise<GuideResult|Failure> {
      if (typeof participantText !== 'string' || !participantText.trim() || participantText.length > 12000) throw new Error('Invalid participant message.');
      if (busy||pendingVoice) return { kind: 'busy' };
      busy = true;
      try {
        const event:GuideEvent={kind:'participant',inputId:'typed',transcript:participantText};
        const result=await generate(event);
        if (result.kind === 'success') record(event,result.text,'');
        return result;
      } finally { busy = false; }
    },
    // Server-only identity for the connection-scoped voice bridge. Never return
    // this binding to a browser. Revalidate the actor and checkpoint every time.
    async voiceBinding() {
      await verifyActive();
      return {actorId,revision:checkpoint.revision};
    },
    lookupPreparedAudio:deps.preparedIntroduction&&source.sessionKey==='introduction'?async(text:string)=>{
      return deps.preparedIntroduction!.lookup(source,text);
    }:undefined,
    async prepareVoice(event:GuideEvent) {
      if(busy||pendingVoice)return {kind:'busy' as const};
      busy=true;
      try {
        if(event.kind==='opening'&&(openingBegun||history.length))return {kind:'opening_not_available' as const};
        // Explicit playback resume is not a new model turn. Replay the exact
        // unacknowledged suffix, without fabricating participant dialogue or
        // advancing the curriculum. It remains unspoken until acknowledged.
        await verifyActive();
        let text:string;
        if(event.kind==='resume'){
          if(!undeliveredVoiceText.trim())return {kind:'no_turn' as const};
          text=undeliveredVoiceText;
        } else {
          // Only the complete version-bound prepared returning Introduction
          // may bypass live opening generation. Other sessions, first visits
          // and every participant question retain the existing guide path.
          let prepared:string|null=null;
          if(event.kind==='opening'&&source.sessionKey==='introduction'&&deps.preparedIntroduction){
            prepared=await deps.preparedIntroduction.opening(source,mode);
            await verifyActive();
          }
          if(prepared){text=prepared;openingBegun=true;}
          else{
            const result=await generate(event);
            if(result.kind==='provider_error'||result.kind==='timeout'){close();return {kind:'restart_required' as const};}
            if(result.kind!=='success')return {kind:result.kind};
            if(event.kind==='opening')openingBegun=true;
            text=result.text;
          }
        }
        const turnId=randomUUID(), chunks=splitVoiceChunks(text);
        pendingVoice={turnId,event,text,chunks};
        return {kind:'prepared' as const,turnId,text,chunks:[...chunks]};
      }finally{busy=false;}
    },
    async commitVoiceDelivery(delivery:VoiceCommit) {
      if(busy)throw new Error('Guide busy.');
      busy=true;
      try {
        await verifyActive();
        const turn=pendingVoice;
        if(!turn||turn.turnId!==delivery.turnId||(delivery.state!=='complete'&&delivery.state!=='interrupted')||
           delivery.deliveredText+delivery.undeliveredText!==turn.text||
           (delivery.state==='complete'&&delivery.undeliveredText!==''))
          throw new Error('Invalid voice delivery.');
        const prefixes=new Set(['']);
        let prefix='';
        for(const chunk of turn.chunks){prefix+=chunk;prefixes.add(prefix);}
        if(!prefixes.has(delivery.deliveredText))throw new Error('Unverified delivery boundary.');
        record(turn.event,delivery.deliveredText,delivery.undeliveredText);
        pendingVoice=null;
      }finally{busy=false;}
    },
    completionReady,
    // Deliberate participant action only. The revision-checked repository is
    // the sole durable authority. Closing or acknowledging a clip never saves completion.
    async complete() {
      if(busy||pendingVoice)return {kind:'busy' as const};
      if(!completionReady())return {kind:'not_ready' as const};
      busy=true;
      try{
        await verifyActive();
        const saved=await repository.save(actorId,{...key,expectedRevision:checkpoint.revision,state:'completed'});
        if(!saved)return {kind:'conflict' as const};
        close();
        return {kind:'session_completed' as const};
      }finally{busy=false;}
    },
    async pause() {
      if (busy||pendingVoice) return { kind: 'busy' as const };
      busy = true;
      try {
        await verifyActive();
        const saved = await repository.save(actorId, { ...key, expectedRevision: checkpoint.revision, state: 'paused' });
        if (!saved) return { kind: 'conflict' as const };
        close();
        return { kind: 'paused' as const };
      } finally { busy = false; }
    },
    close,
  };
}

