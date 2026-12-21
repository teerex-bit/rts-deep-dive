import { describe, expect, it, vi, beforeEach } from 'vitest';
import type pg from 'pg';
import { startAgentXPilot } from '../../server/services/agent-x-pilot-entry';
import { loadAgentXPilotSources } from '../../server/ai/agent-x-vault-sources';
import { createAgentXTextSession } from '../../server/services/agent-x-text-session';

vi.mock('../../server/ai/agent-x-vault-sources', () => ({ loadAgentXPilotSources: vi.fn() }));
vi.mock('../../server/services/agent-x-text-session', () => ({ createAgentXTextSession: vi.fn() }));
const actor = { id:'00000000-0000-4000-8000-000000000001', email:null };
function fixture() {
  const getUser = vi.fn(async () => ({ data: { user: actor as typeof actor | null }, error: null }));
  const budget = { reserve: vi.fn(async () => null) };
  const database = { query: vi.fn() } as unknown as Pick<pg.Pool,'query'>;
  return {
    getUser, deps: { database, actorClient:{ auth:{getUser} }, model:'fixture', maxOutputTokens:100,
      budget, enabled:true, deployment:'preview' },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadAgentXPilotSources).mockResolvedValue({ sources:'private-source-fixture',governance:'private-governance-fixture' });
  vi.mocked(createAgentXTextSession).mockResolvedValue({kind:'complete'});
});
describe('private consented Agent X entry', () => {
  it('rejects disabled or production use before auth or source access', async () => {
    const f = fixture();
    expect(await startAgentXPilot(true,{...f.deps,enabled:false})).toEqual({kind:'disabled'});
    expect(await startAgentXPilot(true,{...f.deps,deployment:'production'})).toEqual({kind:'disabled'});
    expect(f.getUser).not.toHaveBeenCalled();
    expect(loadAgentXPilotSources).not.toHaveBeenCalled();
  });
  it('requires an explicit consent action before accessing protected materials', async () => {
    const f = fixture();
    for(const nonConsent of [undefined,false,'true',{consent:true}]) {
      expect(await startAgentXPilot(nonConsent,f.deps)).toEqual({kind:'consent_required'});
    }
    expect(loadAgentXPilotSources).not.toHaveBeenCalled();
    expect(createAgentXTextSession).not.toHaveBeenCalled();
  });
  it('requires a verified participant before reading the protected snapshots', async () => {
    const f = fixture();
    f.getUser.mockResolvedValueOnce({data:{user:null},error:null});
    expect(await startAgentXPilot(true,f.deps)).toEqual({kind:'authentication_required'});
    expect(loadAgentXPilotSources).not.toHaveBeenCalled();
  });
  it('fails closed if the participant changes during source loading', async () => {
    const f = fixture();
    f.getUser.mockResolvedValueOnce({data:{user:actor},error:null})
      .mockResolvedValueOnce({data:{user:{...actor,id:'00000000-0000-4000-8000-000000000002'}},error:null});
    expect(await startAgentXPilot(true,f.deps)).toEqual({kind:'authentication_required'});
    expect(createAgentXTextSession).not.toHaveBeenCalled();
  });
  it('passes protected snapshots only to the internal session engine, not the return value', async () => {
    const f = fixture();
    expect(await startAgentXPilot(true,f.deps)).toEqual({kind:'complete'});
    expect(createAgentXTextSession).toHaveBeenCalledWith(expect.objectContaining({
      actorClient:f.deps.actorClient,sources:'private-source-fixture',governance:'private-governance-fixture',budget:f.deps.budget,
    }));
    expect(f.deps.budget.reserve).not.toHaveBeenCalled();
  });
  it('sanitizes source failures and never starts a session on missing sources', async () => {
    const f = fixture();
    vi.mocked(loadAgentXPilotSources).mockRejectedValueOnce(new Error('private detail'));
    expect(await startAgentXPilot(true,f.deps)).toEqual({kind:'unavailable'});
    expect(createAgentXTextSession).not.toHaveBeenCalled();
  });
});
