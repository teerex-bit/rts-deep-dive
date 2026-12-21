import { describe, expect, it, vi } from 'vitest';
import { sourceDigest } from '../../server/ai/agent-x-approved-source';
import { createAgentXTextSession } from '../../server/services/agent-x-text-session';
import { openAiAgentXGuideProvider, type GuideRequest, type GuideResult } from '../../server/ai/agent-x-guide';

const actor = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
function snapshot(key: string, paragraphs: string[]) {
  return { documentId: 'synthetic-' + key, revision: 'fixture-1', sha256: sourceDigest(paragraphs), paragraphs };
}
const sources = JSON.stringify(Object.fromEntries(['introduction','awaken','see-yourself','see-god','become','join'].map(key => [
  key, snapshot(key, key === 'become' ? ['first','BECOME5 / 8','second'] : [key,'authored lesson']),
])));
const governance = JSON.stringify(Object.fromEntries(['standard','knowledge','alignment'].map(key => [key,snapshot(key,[key + ' text'])])));
function fixture() {
  let actorId = actor;
  let checkpoint: { state: 'active'|'paused'|'completed'; revision: number; completedAt: Date|null } | null = null;
  const repository = { get: vi.fn(async () => checkpoint), save: vi.fn(async (_actor: string, input: { state: 'active'|'paused'|'completed'; expectedRevision: number }) => {
    checkpoint = { state: input.state, revision: input.expectedRevision + 1, completedAt: null };
    return checkpoint;
  }) };
  const provider = { respond: vi.fn(async (_request: GuideRequest): Promise<GuideResult> => ({ kind: 'success', text: 'Guide reply', usage: {inputTokens:10,outputTokens:4} })) };
  const settle = vi.fn(async () => {});
  const budget = { reserve: vi.fn(async () => ({ settle })) };
  const actorClient = { auth: { getUser: async () => ({ data: { user: { id: actorId, email: null } }, error: null }) } };
  return { deps: { repository, provider, budget, actorClient, sources, governance, model: 'test-model', maxOutputTokens: 1000 }, provider, budget, settle, changeActor: () => { actorId = other; } };
}
describe('Agent X private text conversation', () => {
  it('uses the authenticated active script and exact governing sources with separate role history', async () => {
    const f = fixture();
    const session = await createAgentXTextSession(f.deps);
    if (session.kind !== 'ready') throw new Error('Expected ready');
    expect(session.sessionKey).toBe('introduction');
    expect(await session.send('Begin')).toMatchObject({ kind: 'success', text: 'Guide reply' });
    expect(await session.send('Please continue')).toMatchObject({ kind: 'success' });
    const first = f.provider.respond.mock.calls[0][0], second = f.provider.respond.mock.calls[1][0];
    expect(first.store).toBe(false);
    expect(first.input.filter(x => x.role === 'developer').map(x => x.content).join('\n')).toContain('introduction\nauthored lesson');
    expect(first.input.filter(x => x.role === 'developer').map(x => x.content).join('\n')).not.toContain('synthetic-introduction');
    expect(second.input.slice(-3)).toEqual([{ role:'user',content:'Begin' },{ role:'assistant',content:'Guide reply' },{ role:'user',content:'Please continue' }]);
    expect(f.budget.reserve).toHaveBeenCalledTimes(2);
    expect(f.settle).toHaveBeenCalledWith({kind:'success',usage:{inputTokens:10,outputTokens:4}});
  });
  it('fails closed before dispatch if governance, budget or actor is unavailable', async () => {
    const f = fixture();
    await expect(createAgentXTextSession({...f.deps,governance:'{}'})).rejects.toThrow('governing sources');
    const session = await createAgentXTextSession({...f.deps,budget:{ reserve: async()=>null }});
    if (session.kind !== 'ready') throw new Error('Expected ready');
    expect(await session.send('Begin')).toEqual({kind:'budget_blocked'});
    f.changeActor();
    await expect(session.send('Continue')).rejects.toThrow('another participant');
    expect(f.provider.respond).not.toHaveBeenCalled();
  });
  it('explicit pause clears the in-memory session and no further model request is made', async () => {
    const f = fixture();
    const session = await createAgentXTextSession(f.deps);
    if (session.kind !== 'ready') throw new Error('Expected ready');
    expect(await session.pause()).toEqual({kind:'paused'});
    await expect(session.send('Continue')).rejects.toThrow('no longer active');
    expect(f.provider.respond).not.toHaveBeenCalled();
  });
});
describe('real guide Responses transport with synthetic HTTP', () => {
  const request: GuideRequest = { model:'test-model',store:false,max_output_tokens:1000,input:[{role:'user',content:'test'}] };
  it('is disabled by default unless explicitly enabled', async () => {
    const transport = vi.fn<typeof fetch>();
    expect(await openAiAgentXGuideProvider({ apiKey:'fixture',enabled:false,fetch:transport }).respond(request)).toEqual({kind:'unavailable'});
    expect(transport).not.toHaveBeenCalled();
  });
  it('passes the exact request, extracts actual assistant output and records usage', async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({status:'completed',output:[{
      type:'message',role:'assistant',content:[{type:'output_text',text:'test reply'}],
    }],usage:{input_tokens:5,output_tokens:2}})));
    expect(await openAiAgentXGuideProvider({apiKey:'fixture',enabled:true,fetch:transport}).respond(request)).toEqual({
      kind:'success',text:'test reply',usage:{inputTokens:5,outputTokens:2},
    });
    expect(transport).toHaveBeenCalledWith('https://api.openai.com/v1/responses',expect.objectContaining({body:JSON.stringify(request)}));
  });
});
