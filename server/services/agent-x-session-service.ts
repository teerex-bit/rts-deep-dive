import pg from 'pg';
import type {PracticeBinding} from './agent-x-practice-skip-token';
import { agentXSessions } from '../../domain/agent-x-sessions';
import { resolveApprovedAgentXSession } from '../ai/agent-x-approved-source';
import { requireActor } from '../auth/require-actor';
import { agentXCheckpointRepository } from '../data/agent-x-checkpoint-repository';

export type AgentXSessionRepository = ReturnType<typeof agentXCheckpointRepository>;
export type AgentXActorClient = Parameters<typeof requireActor>[0];
type Source = ReturnType<typeof resolveApprovedAgentXSession>;
type Checkpoint = NonNullable<Awaited<ReturnType<AgentXSessionRepository['get']>>>;
type Dependencies = Readonly<{
  repository?: AgentXSessionRepository;
  actorClient?: AgentXActorClient;
  sources?: string;
  now?: () => number;
  // Server-only policy, supplied solely by the isolated founder walkthrough.
  practiceOverride?: (binding:PracticeBinding)=>boolean;
}>;
export type Opening =
  | { kind: 'ready'; mode: 'begin' | 'welcome-back-and-restart'; source: Source; checkpoint: Checkpoint; actorId: string }
  | { kind: 'practice_pending'; after: Source['sessionKey']; unlockAt: string }
  | { kind: 'complete' }
  | { kind: 'conflict' };

const dayMs = 24 * 60 * 60 * 1000;
let sharedPool: pg.Pool | undefined;
export function configuredAgentXRepository(): AgentXSessionRepository {
  const connectionString = process.env.RTS_DATABASE_URL ?? process.env.DATABASE_URL
    ?? (process.env.RTS_TEST_MODE === '1' ? process.env.TEST_DATABASE_URL : undefined);
  if (!connectionString) throw new Error('Agent X checkpoint database is unavailable.');
  sharedPool ??= new pg.Pool({ connectionString });
  return agentXCheckpointRepository(sharedPool);
}

type Inspection = Exclude<Opening, {kind:'ready'} | {kind:'conflict'}> | { kind:'ready'; mode:'begin'|'welcome-back-and-restart'; source:Source; checkpoint:Checkpoint|null; actorId:string };

// Internal authenticated orchestration. No browser-provided actor, lesson,
// script version, paragraph cursor, completion flag or transcript is accepted.
// The caller must keep returned source content on the server.
export async function inspectAgentXSession(dependencies: Dependencies = {}): Promise<Inspection> {
  const actor = await requireActor(dependencies.actorClient);
  const repository = dependencies.repository ?? configuredAgentXRepository();
  const now = dependencies.now ?? Date.now;
  for (const session of agentXSessions) {
    const source = resolveApprovedAgentXSession(session.key, dependencies.sources);
    const key = { sessionKey: source.sessionKey, scriptVersion: source.scriptVersion };
    const checkpoint = await repository.get(actor.id, key);
    if (checkpoint?.state === 'completed') {
      if (source.practiceAfter === '24h') {
        if (!checkpoint.completedAt) throw new Error('Agent X completion timestamp is missing.');
        const unlockAt = checkpoint.completedAt.getTime() + dayMs;
        const unlockIso=new Date(unlockAt).toISOString();
        if (now() < unlockAt && !dependencies.practiceOverride?.({actorId:actor.id,sessionKey:key.sessionKey,scriptVersion:key.scriptVersion,revision:checkpoint.revision,unlockAt:unlockIso})) return { kind: 'practice_pending', after: source.sessionKey, unlockAt: unlockIso };
      }
      continue;
    }
    return { kind:'ready', mode:checkpoint?'welcome-back-and-restart':'begin', source, checkpoint, actorId:actor.id };
  }
  return { kind: 'complete' };
}

// Opening happens only when the participant actively starts the guide.
export async function openAgentXSession(dependencies: Dependencies = {}): Promise<Opening> {
 const inspected = await inspectAgentXSession(dependencies);
 if (inspected.kind !== 'ready') return inspected;
 if(inspected.checkpoint?.state === 'active') return {...inspected,checkpoint:inspected.checkpoint};
 const repository = dependencies.repository ?? configuredAgentXRepository();
 const checkpoint = await repository.save(inspected.actorId,{sessionKey:inspected.source.sessionKey,scriptVersion:inspected.source.scriptVersion,expectedRevision:inspected.checkpoint?.revision??0,state:'active'});
 return checkpoint?{...inspected,checkpoint}:{kind:'conflict'};
}
