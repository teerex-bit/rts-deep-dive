import type pg from 'pg';
import { requireActor, AuthenticationRequiredError } from '../auth/require-actor';
import { loadAgentXPilotSources } from '../ai/agent-x-vault-sources';
import { createAgentXTextSession } from './agent-x-text-session';

type EngineDependencies = Parameters<typeof createAgentXTextSession>[0];
type Dependencies = Omit<EngineDependencies, 'sources' | 'governance'> & {
  database: Pick<pg.Pool, 'query'>;
  enabled?: boolean;
  deployment?: string;
};

// Internal entry point for the private pilot. The caller supplies only a
// deliberate consent action, never an actor, script, revision, or transcript.
// Refuse before reading any protected material or creating a checkpoint when
// consent or authentication is absent. A real paid provider remains separately gated.
export async function startAgentXPilot(consent: unknown, deps: Dependencies) {
  const enabled = deps.enabled ?? process.env.RTS_AGENT_X_PRIVATE_PILOT_ENABLED === '1';
  const deployment = deps.deployment ?? process.env.VERCEL_ENV;
  if (!enabled || deployment === 'production') return { kind: 'disabled' as const };
  if (consent !== true) return { kind: 'consent_required' as const };
  try {
    const actor = await requireActor(deps.actorClient);
    const snapshots = await loadAgentXPilotSources(deps.database);
    const confirmed = await requireActor(deps.actorClient);
    if (confirmed.id !== actor.id) return { kind: 'authentication_required' as const };
    return await createAgentXTextSession({
      repository: deps.repository, actorClient: deps.actorClient,
      model: deps.model, maxOutputTokens: deps.maxOutputTokens,
      budget: deps.budget, provider: deps.provider, participantHistory:deps.participantHistory,
      sources: snapshots.sources, governance: snapshots.governance,preparedIntroduction:deps.preparedIntroduction,
    });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) return { kind: 'authentication_required' as const };
    return { kind: 'unavailable' as const };
  }
}
