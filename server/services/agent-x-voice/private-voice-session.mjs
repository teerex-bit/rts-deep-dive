import { createVoiceDelivery } from './voice-delivery.mjs';
import { pcmWav } from '../agent-x-live-stone.mjs';

const unavailable = () => ({ kind: 'unavailable' });
const result = kind => ({ kind });
// Only standalone commands are controls. A question containing the words
// "pause" or "hold on" remains participant dialogue.
const command = text => text.trim().toLowerCase().replace(/[.!?]+$/, '').trim();
const stopCommands = new Set(['hold on','pause']);
const resumeCommands = new Set(['resume','continue','keep going']);

// Split a previously failed exact passage, never rewrite it. Prefer a
// sentence boundary near the centre; otherwise use the nearest whitespace.
export function splitRetry(text) {
  if(text.trim().length<48)return null;
  const center=text.length/2;
  const points=[...text.matchAll(/\s+/g)].map(m=>m.index+m[0].length).filter(i=>i>=text.length*.30&&i<=text.length*.70&&text.slice(0,i).trim()&&text.slice(i).trim());
  const sentence=points.filter(i=>/[.!?]["'”’]?\s*$/.test(text.slice(0,i)));
  const cut=(sentence.length?sentence:points).sort((a,b)=>Math.abs(a-center)-Math.abs(b-center))[0];
  return cut?[text.slice(0,cut),text.slice(cut)]:null;
}
// Only join the exact PCM16 mono 24kHz WAV format returned by the live
// renderer. Each fragment must have independently passed word verification.
export function joinVerifiedWavs(parts) {
  const pcm=parts.map(bytes=>{
    const b=Buffer.from(bytes);
    if(b.length<46||b.toString('ascii',0,4)!=='RIFF'||b.readUInt32LE(4)!==b.length-8||
       b.toString('ascii',8,16)!=='WAVEfmt '||b.readUInt32LE(16)!==16||b.readUInt16LE(20)!==1||
       b.readUInt16LE(22)!==1||b.readUInt32LE(24)!==24000||b.readUInt32LE(28)!==48000||
       b.readUInt16LE(32)!==2||b.readUInt16LE(34)!==16||b.toString('ascii',36,40)!=='data'||
       b.readUInt32LE(40)!==b.length-44||(b.length-44)%2)throw Error('Invalid verified WAV');
    return b.subarray(44);
  });
  return pcmWav(pcm);
}

/**
 * Isolated server-side contract for one existing authenticated pilot handle.
 * Guide generation/settlement must be implemented inside the existing text
 * engine, not by calling send() (which prematurely commits unheard text).
 * Provider adapters are injected; this module makes no HTTP/audio calls.
 */
export async function openPrivateVoiceSession(input, deps) {
  if (deps.enabled !== true || deps.deployment === 'production') return result('disabled');
  if (input?.consent !== true) return result('consent_required');
  if (typeof input.handle !== 'string' || !input.handle) return result('authentication_required');
  // Binding captures verified actor and current checkpoint revision; client never supplies either.
  let binding;
  try { binding = await deps.authorize(input.handle); } catch { return result('authentication_required'); }
  if (!binding || typeof binding.actorId !== 'string' || !Number.isSafeInteger(binding.revision) || binding.revision < 0) return result('authentication_required');
  const identity = Object.freeze({actorId:binding.actorId,revision:binding.revision,handle:input.handle});
  let active = true, busy = false, current = null, rendering = false, interrupted = false, openingStarted = false;
  let currentEvent = null;
  const usedInputs = new Set(), clips = new Map();
  const same = b => b?.actorId === identity.actorId && b?.revision === identity.revision;
  async function valid() {
    if (!active) return false;
    try { const check = await deps.authorize(identity.handle); return active && same(check); } catch { return false; }
  }
  function wipe() { active = false; clips.clear(); current = null; currentEvent = null; usedInputs.clear(); }
  async function execute(action) {
    if (!await valid()) { wipe(); return result('authentication_required'); }
    if (busy) return result('busy');
    busy = true;
    try { return await action(); } catch { wipe(); return unavailable(); }
    finally { busy = false; }
  }
  async function flush() {
    if (!current) return result('no_turn');
    const delivery = current.getResult();
    if (!await valid()) { wipe(); return result('authentication_required'); }
    if (delivery.state === 'playing') return result('busy');
    // Call only for this app-verified actor, revision and prepared turn. This does not complete a lesson.
    await deps.guide.commitDelivery(identity, { turnId: delivery.turnId, state: delivery.state,
      deliveredText: delivery.deliveredText, undeliveredText: delivery.undeliveredText });
    current = null; currentEvent = null; clips.clear();
    if (!await valid()) { wipe(); return result('authentication_required'); }
    return result('delivered');
  }
  async function generate(event) {
    if (current) return result('pending_delivery');
    if (usedInputs.size >= 100) return result('context_limit');
    if (usedInputs.has(event.inputId)) return result('duplicate');
    usedInputs.add(event.inputId);
    interrupted = false;
    // Guide must reserve its own model usage and retain unknown charge just as existing text engine does.
    const prepared = await deps.guide.prepare(identity, event);
    if (!await valid()) { wipe(); return result('authentication_required'); }
    if (prepared.kind !== 'prepared') return result(prepared.kind);
    current = createVoiceDelivery({turnId:prepared.turnId,text:prepared.text,chunks:prepared.chunks});
    currentEvent = event.kind;
    if (interrupted) {
      current.interrupt();
      await flush();
      return result('interrupted');
    }
    return {kind:'ready',turnId:prepared.turnId};
  }
  const session = {
    kind:'ready',
    // Actual guide-owned opening event, never fabricated user text.
    begin(inputId) {
      if (typeof inputId !== 'string' || !inputId || inputId.length > 120) return Promise.resolve(result('invalid_message'));
      return execute(async () => {
        if (openingStarted || usedInputs.size > 0) return result('opening_not_available');
        openingStarted = true;
        return generate({kind:'opening',inputId});
      });
    },
    submit({inputId,transcript} = {}) {
      if (typeof inputId !== 'string' || !inputId || inputId.length > 120 || typeof transcript !== 'string' ||
          !transcript.trim() || transcript.length > 12000) return Promise.resolve(result('invalid_message'));
      const spoken = command(transcript);
      if (stopCommands.has(spoken)) return session.interrupt();
      if (interrupted && resumeCommands.has(spoken)) return session.resume(inputId);
      return execute(() => generate({kind:'participant',inputId,transcript}));
    },
    resume(inputId) {
      if (typeof inputId !== 'string' || !inputId || inputId.length > 120) return Promise.resolve(result('invalid_message'));
      return execute(() => generate({kind:'resume',inputId}));
    },
    render({turnId,index} = {}) {
      return execute(async () => {
        const actual = current?.nextChunk();
        const ahead = current?.lookAhead();
        const next = actual?.index===index ? actual : clips.has(actual?.index) && ahead?.index===index ? ahead : null;
        if (!next || next.turnId !== turnId) return result('stale_chunk');
        const cached = clips.get(index);
        if (cached) return {...cached, bytes: cached.bytes.slice()};
        rendering = true;
        try {
        const attempt=async text=>{
          const reservation=await deps.budget.reserve(identity,{turnId,index,inputCharacters:text.length});
          if(!reservation)return {control:result('budget_blocked')};
          const allowed=await valid();
          if(!allowed||interrupted||current?.getResult().state!=='playing'){
            try{await reservation.settle({kind:'not_dispatched',usage:null});}
            catch{wipe();return {control:result('accounting_error')};}
            if(!allowed){wipe();return {control:result('authentication_required')};}
            await flush();return {control:result('interrupted')};
          }
          let rendered;
          try{rendered=await deps.renderer.render(text);}
          catch{rendered={kind:'provider_error',usage:null};}
          try{await reservation.settle({kind:rendered.kind,usage:rendered.usage??null});}
          catch{wipe();return {control:result('accounting_error')};}
          if(!await valid()){wipe();return {control:result('authentication_required')};}
          if(interrupted||current?.getResult().state!=='playing'){
            await flush();return {control:result('interrupted')};
          }
          return {rendered};
        };
        // A server-owned, source-bound prepared clip avoids a new paid render.
        // Never use this path for a generated participant reply or the diagnostic.
        // The same verified playback and acknowledgement gates remain in force.
        let rendered;
        if((currentEvent==='opening'||currentEvent==='resume')&&deps.preparedAudio&&
           !(Number.isFinite(deps.renderer.diagnosticUntil)&&deps.renderer.diagnosticUntil>Date.now())){
          let prepared;
          try{prepared=await deps.preparedAudio(next.text);}catch{}
          if(!await valid()){wipe();return result('authentication_required');}
          if(interrupted||current?.getResult().state!=='playing'){
            await flush();return result('interrupted');
          }
          if(prepared?.kind==='success'&&prepared.verified===true&&prepared.diagnostic!==true&&
             prepared.transcript===next.text&&prepared.bytes instanceof Uint8Array&&
             prepared.bytes.length>0&&prepared.bytes.length<=(deps.maxClipBytes??2_000_000)){
            rendered=prepared;
          }
        }
        if(!rendered){
          const first=await attempt(next.text);
          if(first.control)return first.control;
          rendered=first.rendered;
        }
        if(rendered.kind==='provider_error'&&rendered.retryable===true){
          // Actual independent word mismatch on the regular live WAV path:
          // shorter exact fragments can be easier to speak faithfully. Each
          // fragment is separately reserved, settled and independently verified.
          // No partial clip is released, and no recursive retries are allowed.
          const fragments=rendered.splitWavRetry===true?splitRetry(next.text):null;
          if(fragments){
            const wavs=[];
            for(const fragment of fragments){
              const outcome=await attempt(fragment);
              if(outcome.control)return outcome.control;
              const part=outcome.rendered;
              if(part.kind!=='success'||part.verified!==true||part.diagnostic===true||
                 part.transcript!==fragment||!(part.bytes instanceof Uint8Array)||!part.bytes.length||
                 part.bytes.length>(deps.maxClipBytes??2_000_000))break;
              wavs.push(part.bytes);
            }
            if(wavs.length===fragments.length){
              try{rendered={kind:'success',verified:true,transcript:next.text,bytes:joinVerifiedWavs(wavs)};}
              catch{rendered={kind:'provider_error'};}
            }
          }else{
            const second=await attempt(next.text);
            if(second.control)return second.control;
            rendered=second.rendered;
          }
        }
        // Default: independent actual-audio verification is mandatory. A private,
        // server-configured diagnostic window permits only explicitly marked captured audio.
        const diagnostic = deps.deployment === 'preview' && rendered.diagnostic === true &&
          Number.isFinite(deps.renderer.diagnosticUntil) && deps.renderer.diagnosticUntil > Date.now() &&
          deps.renderer.diagnosticUntil - Date.now() <= 3_600_000;
        if (rendered.kind !== 'success' || (!diagnostic && rendered.verified !== true) || rendered.transcript !== next.text ||
            !(rendered.bytes instanceof Uint8Array) || !rendered.bytes.length ||
            rendered.bytes.length > (deps.maxClipBytes ?? 2_000_000)) {
          // A failed prefetched clip must not cancel the preceding clip that
          // is still playing. The client stops after acknowledging that clip.
          if (current.nextChunk()?.index===index) { current.interrupt(); await flush(); }
          return result('voice_unavailable');
        }
        const clip = {kind:'audio',turnId,index,text:next.text,hasNext:current.hasNext(index),bytes:rendered.bytes.slice()};
        clips.set(index,clip);
        return {...clip, bytes: clip.bytes.slice()};
        } finally { rendering=false; }
      });
    },
    async acknowledge({turnId,index} = {}) {
      const record = () => {
        // Acknowledge only a verified issued clip in exact playback order.
        const clip = clips.get(index);
        if (!clip || clip.turnId !== turnId || !current?.acknowledge({turnId,index})) return false;
        clips.delete(index);
        return true;
      };
      if (!await valid()) { wipe(); return result('authentication_required'); }
      if (busy && rendering) {
        // A current clip may finish while the next one is being verified.
        // It cannot be the final clip if a legitimate lookahead is running.
        if (!current?.lookAhead() || !record()) return result('invalid_ack');
        return result('acknowledged');
      }
      return execute(async () => {
        if (!record()) return result('invalid_ack');
        if (current.getResult().state === 'complete') return flush();
        return result('acknowledged');
      });
    },
    async interrupt() {
      // Can interrupt while provider renders or generation is in flight. The client stops playback
      // immediately. Reserved usage is settled by the outstanding operation, not by this handler.
      if (!await valid()) { wipe(); return result('authentication_required'); }
      interrupted = true; clips.clear();
      if (current) current.interrupt();
      if (busy) return result('interrupt_pending');
      // Serialize this commit too (two simultaneous interrupt/close events must not duplicate it).
      busy = true;
      try {
        if (current) { const outcome = await flush(); if (outcome.kind !== 'delivered') return outcome; }
        return result('interrupted');
      } catch { wipe(); return unavailable(); }
      finally { busy = false; }
    },
    close() {
      // Call interrupt first, then retry close after an in-flight operation settles; do not
      // acknowledge a shutdown as complete while provider work is unresolved.
      return execute(async () => {
        if (current) { current.interrupt(); const outcome = await flush(); if (outcome.kind !== 'delivered') return outcome; }
        wipe();
        return result('closed');
      });
    }
  };
  return session;
}

