import { randomUUID } from 'node:crypto';
import { requireActor, AuthenticationRequiredError } from '../auth/require-actor';
import { startAgentXPilot } from './agent-x-pilot-entry';

type EngineEntry = Awaited<ReturnType<typeof startAgentXPilot>>;
type LiveSession = Pick<Extract<EngineEntry, { kind: 'ready' }>, 'kind'|'mode'|'sessionKey'|'scriptVersion'|'begin'|'send'|'pause'|'close'>;
type Entry = Exclude<EngineEntry,{kind:'ready'}>|LiveSession;
type Dependencies = {
  actorClient?: Parameters<typeof requireActor>[0];
  start: (consent: unknown) => Promise<Entry>;
  now?: () => number;
  ttlMs?: number;
  maxSessions?: number;
};
type Held = { actorId: string; handle: string; session: LiveSession; expiresAt: number; busy: boolean };

// Bounded, process-local pilot transport. All session handles are opaque and
// owner-verified on every request. No durable transcript or browser-supplied
// guide history. A vanished/expired process session must explicitly restart
// the unfinished marked session, never claim it was resumed mid-paragraph.
// This is not a serverless distributed-session or paid-budget implementation.
export function createAgentXPilotTransport(deps: Dependencies) {
  const now = deps.now ?? Date.now;
  const ttl = deps.ttlMs ?? 15 * 60_000;
  const max = deps.maxSessions ?? 16;
  const held = new Map<string, Held>();
  const opening = new Set<string>();
  function remove(item: Held) { item.session.close(); held.delete(item.handle); }
  function sweep() {
    for (const item of held.values()) if (!item.busy && item.expiresAt <= now()) remove(item);
  }
  async function actorId() {
    try { return (await requireActor(deps.actorClient)).id; }
    catch (error) {
      if (error instanceof AuthenticationRequiredError) return null;
      throw error;
    }
  }
  async function run(handle: unknown, action: (item: Held) => Promise<unknown>) {
    const actor = await actorId();
    if (!actor) return { kind: 'authentication_required' as const };
    sweep();
    if (typeof handle !== 'string') return { kind: 'restart_required' as const };
    const item = held.get(handle);
    if (!item || item.actorId !== actor) return { kind: 'restart_required' as const };
    if (item.busy || opening.has(actor)) return { kind: 'busy' as const };
    item.busy = true;
    try {
      const result = await action(item);
      item.expiresAt = now() + ttl;
      return result;
    } catch {
      remove(item);
      return { kind: 'restart_required' as const };
    } finally { item.busy = false; }
  }
  return {
    async open(consent: unknown) {
      const actor = await actorId();
      if (!actor) return { kind: 'authentication_required' as const };
      if (consent !== true) return { kind: 'consent_required' as const };
      sweep();
      if (opening.has(actor)) return { kind: 'busy' as const };
      const previous = [...held.values()].find(item => item.actorId === actor);
      if (previous?.busy) return { kind: 'busy' as const };
      if (!previous && held.size + opening.size >= max) return { kind: 'capacity' as const };
      opening.add(actor);
      try {
        const entry = await deps.start(consent);
        if (entry.kind !== 'ready') return entry;
        if (await actorId() !== actor) { entry.close(); return { kind: 'authentication_required' as const }; }
        if (previous) remove(previous);
        const handle = randomUUID();
        held.set(handle, { actorId: actor, handle, session: entry, expiresAt: now() + ttl, busy: false });
        return { kind: 'ready' as const, handle, mode: entry.mode, sessionKey: entry.sessionKey };
      } catch { return { kind: 'unavailable' as const }; }
      finally { opening.delete(actor); }
    },
    async begin(handle: unknown) {
      return run(handle, async item => {
        const result=await item.session.begin();
        if(result.kind==='accounting_error'||result.kind==='restart_required')remove(item);
        return result.kind==='success'?{kind:'success' as const,text:result.text}:{kind:result.kind};
      });
    },
    async send(handle: unknown, message: unknown) {
      if (typeof message !== 'string' || !message.trim() || message.length > 12000) return { kind: 'invalid_message' as const };
      return run(handle, async item => {
        const result = await item.session.send(message);
        if (result.kind === 'accounting_error') remove(item);
        // Do not return provider usage or any other internal metadata to browser.
        return result.kind === 'success' ? { kind: 'success' as const, text: result.text } : { kind: result.kind };
      });
    },
    async pause(handle: unknown) {
      return run(handle, async item => {
        const result = await item.session.pause();
        if (result.kind === 'paused' || result.kind === 'conflict') remove(item);
        return { kind: result.kind };
      });
    },
  };
}
