import { createVoiceDelivery } from './voice-delivery.mjs';

const unavailable = () => ({ kind: 'unavailable' });
const result = kind => ({ kind });
// Only standalone commands are controls. A question containing the words
// "pause" or "hold on" remains participant dialogue.
const command = text => text.trim().toLowerCase().replace(/[.!?]+$/, '').trim();
const stopCommands = new Set(['hold on','pause']);
const resumeCommands = new Set(['resume','continue','keep going']);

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
  const usedInputs = new Set(), clips = new Map();
  const same = b => b?.actorId === identity.actorId && b?.revision === identity.revision;
  async function valid() {
    if (!active) return false;
    try { const check = await deps.authorize(identity.handle); return active && same(check); } catch { return false; }
  }
  function wipe() { active = false; clips.clear(); current = null; usedInputs.clear(); }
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
    current = null; clips.clear();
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
        let rendered;
        // At most one retry for a renderer-declared word/caption mismatch.
        // Every attempt must obtain its own existing budget reservation and
        // settle it before another attempt. A pause or actor change stops retry.
        for (let attempt=0;attempt<2;attempt++) {
          const reservation = await deps.budget.reserve(identity,{turnId,index,inputCharacters:next.text.length});
          if (!reservation) return result('budget_blocked');
          const allowed = await valid();
          if (!allowed || interrupted || current?.getResult().state !== 'playing') {
            try { await reservation.settle({kind:'not_dispatched',usage:null}); }
            catch { wipe(); return result('accounting_error'); }
            if (!allowed) { wipe(); return result('authentication_required'); }
            await flush(); return result('interrupted');
          }
          try { rendered = await deps.renderer.render(next.text); }
          catch { rendered = {kind:'provider_error',usage:null}; }
          try { await reservation.settle({kind:rendered.kind,usage:rendered.usage??null}); }
          catch { wipe(); return result('accounting_error'); }
          if (!await valid()) { wipe(); return result('authentication_required'); }
          if (interrupted || current?.getResult().state !== 'playing') {
            await flush(); return result('interrupted');
          }
          if (rendered.kind!=='provider_error'||rendered.retryable!==true)break;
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
