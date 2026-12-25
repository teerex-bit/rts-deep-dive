import { describe, expect, it, vi } from 'vitest';
import { openAgentXSession, inspectAgentXSession } from '../../server/services/agent-x-session-service';
import {addPracticeSkip,hasPracticeSkip} from '../../server/services/agent-x-practice-skip-token';
import { sourceDigest, resolveApprovedAgentXSession } from '../../server/ai/agent-x-approved-source';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const keys = ['introduction','awaken','see-yourself','see-god','become','join'];
const sources = JSON.stringify(Object.fromEntries(keys.map(key => {
  const paragraphs = key === 'become' ? ['first', 'BECOME5 / 8', 'second'] : [key, 'authored text'];
  return [key, { documentId: 'fixture-' + key, revision: 'fixture-1', sha256: sourceDigest(paragraphs), paragraphs }];
})));
const actorClient = (actorId: string | null) => ({ auth: { getUser: async () => ({
  data: { user: actorId ? { id: actorId, email: null } : null }, error: null,
}) } });
type Checkpoint = { state: 'active'|'paused'|'completed'; revision: number; completedAt: Date | null };
type Key = { sessionKey: string; scriptVersion: string };
const identity = (actorId: string, key: Key) => [actorId, key.sessionKey, key.scriptVersion].join(':');
function fixture() {
  const state = new Map<string, Checkpoint>();
  const repository = {
    get: vi.fn(async (actorId: string, key: Key) => state.get(identity(actorId, key)) ?? null),
    save: vi.fn(async (actorId: string, input: Key & { expectedRevision: number; state: Checkpoint['state'] }) => {
      const key = identity(actorId, input);
      const prior = state.get(key);
      if ((prior?.revision ?? 0) !== input.expectedRevision) return null;
      const next: Checkpoint = { state: input.state, revision: input.expectedRevision + 1, completedAt: null };
      state.set(key, next);
      return next;
    }),
  };
  const complete = (session: Parameters<typeof resolveApprovedAgentXSession>[0], completedAt: Date) => {
    const key = resolveApprovedAgentXSession(session, sources);
    state.set(identity(id, key), { state: 'completed', revision: 2, completedAt });
  };
  return { state, repository, complete };
}
describe('authenticated Agent X session opening', () => {
  it('rejects unauthenticated requests before reading or writing participant state', async () => {
    const { repository } = fixture();
    await expect(openAgentXSession({ repository, sources, actorClient: actorClient(null) })).rejects.toThrow('authenticated session');
    expect(repository.get).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('inspects the participant stage without starting or mutating a checkpoint', async () => {
    const {repository}=fixture();
    const info=await inspectAgentXSession({repository,sources,actorClient:actorClient(id)});
    expect(info).toMatchObject({kind:'ready',mode:'begin',source:{sessionKey:'introduction'},checkpoint:null});
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('begins at the approved introduction and starts an independent session for each actor', async () => {
    const { repository } = fixture();
    const first = await openAgentXSession({ repository, sources, actorClient: actorClient(id) });
    expect(first).toMatchObject({ kind: 'ready', mode: 'begin', source: { sessionKey: 'introduction', paragraphs: ['introduction','authored text'] } });
    expect(repository.save).toHaveBeenCalledWith(id, expect.objectContaining({ sessionKey: 'introduction', expectedRevision: 0 }));
    const resumed = await openAgentXSession({ repository, sources, actorClient: actorClient(id) });
    expect(resumed).toMatchObject({ kind: 'ready', mode: 'welcome-back-and-restart', source: { sessionKey: 'introduction' } });
    const independent = await openAgentXSession({ repository, sources, actorClient: actorClient(other) });
    expect(independent).toMatchObject({ kind: 'ready', mode: 'begin' });
    expect(repository.save).toHaveBeenLastCalledWith(other, expect.objectContaining({ sessionKey: 'introduction' }));
  });
  it('advances only after completion and the exact authored 24-hour gate', async () => {
    const { repository, complete } = fixture();
    const completedAt = new Date('2026-12-21T15:00:00Z');
    complete('introduction', completedAt);
    complete('awaken', completedAt);
    const dep = { repository, sources, actorClient: actorClient(id) };
    expect(await openAgentXSession({ ...dep, now: () => completedAt.getTime() + 86_400_000 - 1 })).toEqual({
      kind: 'practice_pending', after: 'awaken', unlockAt: '2026-12-22T15:00:00.000Z',
    });
    expect(repository.save).not.toHaveBeenCalled();
    expect(await openAgentXSession({ ...dep, now: () => completedAt.getTime() + 86_400_000 })).toMatchObject({
      kind: 'ready', source: { sessionKey: 'see-yourself' },
    });
  });
  it('honors the founder-approved 24-hour See God Clearly practice before Become', async () => {
    const { repository, complete } = fixture();
    const earlier = new Date('2026-12-01T00:00:00Z');
    const completedAt = new Date('2026-12-21T15:00:00Z');
    for (const session of ['introduction','awaken','see-yourself'] as const) complete(session, earlier);
    complete('see-god', completedAt);
    const dep = { repository, sources, actorClient: actorClient(id) };
    expect(await openAgentXSession({ ...dep, now: () => completedAt.getTime() + 86_400_000 - 1 })).toEqual({
      kind: 'practice_pending', after: 'see-god', unlockAt: '2026-12-22T15:00:00.000Z',
    });
    expect(repository.save).not.toHaveBeenCalled();
    expect(await openAgentXSession({ ...dep, now: () => completedAt.getTime() + 86_400_000 })).toMatchObject({
      kind: 'ready', source: { sessionKey: 'become-first' },
    });
  });
  it('permits each completed private practice gate only with its exact actor-bound override', async () => {
    const {repository,complete}=fixture();
    const completedAt=new Date('2026-12-21T15:00:00Z'),unlockAt='2026-12-22T15:00:00.000Z';
    const dep={repository,sources,actorClient:actorClient(id),now:()=>completedAt.getTime()+1};
    const ordered=['introduction','awaken','see-yourself','see-god','become-first'] as const;
    const next=['see-yourself','see-god','become-first','become-second'];
    let cookie:string|undefined;
    complete('introduction',completedAt);
    for(let i=1;i<ordered.length;i++){
      const sessionKey=ordered[i];complete(sessionKey,completedAt);
      const allows=(binding:Parameters<typeof hasPracticeSkip>[2])=>hasPracticeSkip(cookie,'fixture-secret',binding);
      expect(await inspectAgentXSession({...dep,practiceOverride:allows})).toEqual({kind:'practice_pending',after:sessionKey,unlockAt});
      const source=resolveApprovedAgentXSession(sessionKey,sources);
      cookie=addPracticeSkip(cookie,'fixture-secret',{actorId:id,sessionKey,scriptVersion:source.scriptVersion,revision:2,unlockAt});
      expect(await inspectAgentXSession({...dep,practiceOverride:allows})).toMatchObject({kind:'ready',source:{sessionKey:next[i-1]}});
      expect(await inspectAgentXSession(dep)).toMatchObject({kind:'practice_pending',after:'awaken'});
    }
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('does not write progress when the approved source is invalid', async () => {
    const { repository } = fixture();
    await expect(openAgentXSession({ repository, sources: '{}', actorClient: actorClient(id) })).rejects.toThrow('unavailable');
    expect(repository.save).not.toHaveBeenCalled();
  });
});
