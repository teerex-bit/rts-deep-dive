import { Buffer } from 'node:buffer';
import { requireActor } from '../auth/require-actor';
import { buildAgentXGuideRequest, openAiAgentXGuideProvider, readGuideGovernance, type AgentXGuideProvider, type GuideResult } from '../ai/agent-x-guide';
import { configuredAgentXRepository, openAgentXSession, type AgentXActorClient, type AgentXSessionRepository } from './agent-x-session-service';

type BudgetReservation = { settle(result: { kind: GuideResult['kind']; usage: { inputTokens: number; outputTokens: number } | null }): Promise<void> };
type PilotBudget = { reserve(input: { actorId: string; model: string; inputBytes: number; maxOutputTokens: number }): Promise<BudgetReservation | null> };
type Dependencies = {
  repository?: AgentXSessionRepository; actorClient?: AgentXActorClient; sources?: string; governance?: string;
  model: string; maxOutputTokens: number; budget: PilotBudget; provider?: AgentXGuideProvider;
};

// This is a server-side, per-live-session engine, not a browser transport.
// It intentionally keeps conversation data only in memory and never writes
// transcript, model-derived completion, or paragraph progress to the database.
export async function createAgentXTextSession(deps: Dependencies) {
  const governance = readGuideGovernance(deps.governance);
  const repository = deps.repository ?? configuredAgentXRepository();
  const opening = await openAgentXSession({ repository, actorClient: deps.actorClient, sources: deps.sources });
  if (opening.kind !== 'ready') return opening;
  const { actorId, source, mode, checkpoint } = opening;
  const key = { sessionKey: source.sessionKey, scriptVersion: source.scriptVersion };
  const provider = deps.provider ?? openAiAgentXGuideProvider();
  const history: { role: 'user' | 'assistant'; content: string }[] = [];
  let active = true, busy = false;

  async function verifyActive() {
    const actor = await requireActor(deps.actorClient);
    if (actor.id !== actorId) throw new Error('Agent X session belongs to another participant.');
    const current = await repository.get(actorId, key);
    if (!active || current?.state !== 'active' || current.revision !== checkpoint.revision) throw new Error('Agent X session is no longer active.');
  }
  function close() { active = false; history.length = 0; }

  return {
    kind: 'ready' as const, mode, sessionKey: source.sessionKey, scriptVersion: source.scriptVersion,
    async send(participantText: string): Promise<GuideResult | { kind: 'busy' | 'budget_blocked' | 'accounting_error' | 'context_limit' }> {
      if (typeof participantText !== 'string' || !participantText.trim() || participantText.length > 12000) throw new Error('Invalid participant message.');
      if (busy) return { kind: 'busy' };
      busy = true;
      try {
        await verifyActive();
        if (history.reduce((n, item) => n + item.content.length, participantText.length) > 100000) return { kind: 'context_limit' };
        const request = buildAgentXGuideRequest({ source, mode, governance, model: deps.model, maxOutputTokens: deps.maxOutputTokens, history, participantText });
        const reservation = await deps.budget.reserve({ actorId, model: request.model, inputBytes: Buffer.byteLength(JSON.stringify(request)), maxOutputTokens: request.max_output_tokens });
        if (!reservation) return { kind: 'budget_blocked' };
        let result: GuideResult;
        try { result = await provider.respond(request); } catch { result = { kind: 'provider_error' }; }
        // A failed/unknown transport must not be treated as free; the
        // budget authority decides whether to retain the reservation.
        try { await reservation.settle({ kind: result.kind, usage: result.kind === 'success' ? result.usage : null }); }
        catch { close(); return { kind: 'accounting_error' }; }
        await verifyActive();
        if (result.kind === 'success') history.push({ role: 'user', content: participantText }, { role: 'assistant', content: result.text });
        return result;
      } finally { busy = false; }
    },
    async pause() {
      if (busy) return { kind: 'busy' as const };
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
