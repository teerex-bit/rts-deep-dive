import { randomUUID } from 'node:crypto';
import { openPrivateVoiceSession, type VoiceDependencies, type VoiceSession } from './agent-x-voice/private-voice-session.mjs';
import type { createAgentXTextSession } from './agent-x-text-session';
import type { startAgentXPilot } from './agent-x-pilot-entry';

type Engine = Extract<Awaited<ReturnType<typeof createAgentXTextSession>>, {kind:'ready'}>;
type Dependencies = Pick<VoiceDependencies,'budget'|'renderer'|'maxClipBytes'> & {
  enabled:boolean;
  deployment:string|undefined;
  // The host must independently verify the signed-in actor against its private
  // roster on every call, not just accept a WebSocket upgrade or a client ID.
  authorizeActor:()=>Promise<string|null>;
  start:()=>Promise<Awaited<ReturnType<typeof startAgentXPilot>>>;
};
type Request = {id:string;action:'open';consent:true}
 | {id:string;action:'begin'|'resume'|'interrupt'|'close'|'complete'}
 | {id:string;action:'submit';transcript:string}
 | {id:string;action:'render'|'acknowledge';turnId:string;index:number};
const idPattern=/^[A-Za-z0-9_-]{1,120}$/;
const keys=(r:Record<string,unknown>,expected:string[])=>Object.keys(r).length===expected.length&&expected.every(k=>Object.hasOwn(r,k));
function parse(raw:string):Request|null {
  if(typeof raw!=='string'||Buffer.byteLength(raw)>80000)return null;
  let input:unknown;try{input=JSON.parse(raw);}catch{return null;}
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const r=input as Record<string,unknown>;
  if(typeof r.id!=='string'||!idPattern.test(r.id))return null;
  const id=r.id,action=r.action;
  if(action==='open'&&r.consent===true&&keys(r,['id','action','consent']))return {id,action,consent:true};
  if((action==='begin'||action==='resume'||action==='interrupt'||action==='close'||action==='complete')&&keys(r,['id','action']))return {id,action};
  if(action==='submit'&&typeof r.transcript==='string'&&r.transcript.trim()&&r.transcript.length<=12000&&keys(r,['id','action','transcript']))return {id,action,transcript:r.transcript};
  if((action==='render'||action==='acknowledge')&&typeof r.turnId==='string'&&idPattern.test(r.turnId)&&typeof r.index==='number'&&Number.isSafeInteger(r.index)&&r.index>=0&&r.index<10000&&keys(r,['id','action','turnId','index']))return {id,action,turnId:r.turnId,index:r.index};
  return null;
}
const failures=new Set(['disabled','consent_required','authentication_required','unavailable','busy','no_turn','pending_delivery','duplicate','context_limit','invalid_message','opening_not_available','stale_chunk','budget_blocked','accounting_error','voice_unavailable','invalid_ack','interrupt_pending','provider_error','incomplete','refusal','timeout','restart_required','complete','conflict','practice_pending']);
/** One connection owns one real engine. No durable transcript, no client
 * identity/handle, no replay of uncertain mutations on reconnect. Host owns
 * origin checking, upgrade authentication, frame limits and socket lifecycle.
 * This is a server protocol adapter, not an enabled network route. */
export function createAgentXVoiceConnection(deps:Dependencies){
  let engine:Engine|null=null,voice:VoiceSession|null=null,owner:string|null=null;
  let closed=false,opening=false;
  // Diagnostic audio is intentionally unverified; never use it for completion.
  const diagnostic=Number.isFinite(deps.renderer.diagnosticUntil)&&Number(deps.renderer.diagnosticUntil)>Date.now();
  const seen=new Set<string>();
  function dispose(){closed=true;voice=null;engine?.close();engine=null;owner=null;seen.clear();}
  async function allowed(){
    if(closed)return false;
    try{return owner!==null&&await deps.authorizeActor()===owner&&!closed;}catch{return false;}
  }
  const reply=(id:string|null,value:Record<string,unknown>)=>({id,...value});
  async function receive(raw:string):Promise<Record<string,unknown>>{
    if(deps.enabled!==true||deps.deployment!=='preview')return reply(null,{kind:'disabled'});
    const r=parse(raw);if(!r)return reply(null,{kind:'invalid_message'});
    const fail=(kind:string)=>reply(r.id,{kind});
    if(closed)return fail('restart_required');
    if(seen.has(r.id))return fail('duplicate');
    if(seen.size>=20000){dispose();return fail('context_limit');}
    seen.add(r.id);
    try{
      if(r.action==='open'){
        if(opening||engine)return fail('busy');
        opening=true;
        try{
          owner=await deps.authorizeActor();
          if(!owner||closed){dispose();return fail('authentication_required');}
          const entry=await deps.start();
          // The socket may have disconnected while sources/checkpoint were
          // loading. A late-created engine must never remain live or leak.
          if(closed){if(entry.kind==='ready')entry.close();return fail('authentication_required');}
          if(entry.kind!=='ready'){
            owner=null;
            if(entry.kind==='practice_pending')return reply(r.id,{kind:entry.kind,unlockAt:entry.unlockAt});
            return fail(failures.has(entry.kind)?entry.kind:'unavailable');
          }
          engine=entry;
          const initial=await entry.voiceBinding();
          if(initial.actorId!==owner||!await allowed()){dispose();return fail('authentication_required');}
          const handle=randomUUID();
          const session=await openPrivateVoiceSession({handle,consent:true},{
            enabled:true,deployment:'preview',budget:deps.budget,renderer:deps.renderer,maxClipBytes:deps.maxClipBytes,
            preparedAudio:entry.lookupPreparedAudio,
            authorize:async h=>{
              if(h!==handle||!await allowed())return null;
              const b=await entry.voiceBinding();
              return b.actorId===owner&&b.revision===initial.revision?b:null;
            },
            guide:{
              prepare:(_binding,event)=>entry.prepareVoice(event),
              commitDelivery:(_binding,delivery)=>{
                if(delivery.state!=='complete'&&delivery.state!=='interrupted')throw new Error('Voice delivery is not terminal.');
                return entry.commitVoiceDelivery({...delivery,state:delivery.state});
              },
            },
          });
          if(session.kind!=='ready'||!await allowed()){dispose();return fail('authentication_required');}
          voice=session;
          return reply(r.id,{kind:'ready',mode:entry.mode,sessionKey:entry.sessionKey});
        }finally{opening=false;}
      }
      if(!voice||!engine)return fail(opening?'busy':'restart_required');
      if(!await allowed()){dispose();return fail('authentication_required');}
      if(r.action==='complete'){
        if(diagnostic)return fail('not_ready');
        const result=await engine.complete();
        if(result.kind==='session_completed'){dispose();return fail(result.kind);}
        return fail(result.kind);
      }
      const session=voice;
      const result=await (r.action==='begin'?session.begin(r.id):
        r.action==='resume'?session.resume(r.id):
        r.action==='submit'?session.submit({inputId:r.id,transcript:r.transcript}):
        r.action==='render'?session.render({turnId:r.turnId,index:r.index}):
        r.action==='acknowledge'?session.acknowledge({turnId:r.turnId,index:r.index}):
        r.action==='interrupt'?session.interrupt():session.close());
      if(!await allowed()){dispose();return fail('authentication_required');}
      if(result.kind==='closed'){dispose();return fail('closed');}
      if(result.kind==='authentication_required'||result.kind==='accounting_error'||result.kind==='restart_required'){dispose();return fail(result.kind);}
      if(result.kind==='ready')return reply(r.id,{kind:'ready',turnId:result.turnId});
      if(result.kind==='delivered'&&!diagnostic&&engine?.completionReady())return reply(r.id,{kind:'delivered',completionReady:true});
      if(result.kind==='audio')return reply(r.id,{kind:'audio',turnId:result.turnId,index:result.index,text:result.text,hasNext:result.hasNext,base64:Buffer.from(result.bytes).toString('base64')});
      return fail(result.kind);
    }catch{dispose();return fail('restart_required');}
  }
  return {receive,dispose};
}
