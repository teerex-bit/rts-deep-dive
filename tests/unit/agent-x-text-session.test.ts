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
  it('begins from authored source without invented participant turn; opening is idempotent', async()=>{
    const f=fixture(),session=await createAgentXTextSession(f.deps);
    if(session.kind!=='ready')throw new Error('Expected ready');
    expect(await session.begin()).toMatchObject({kind:'success',text:'Guide reply'});
    expect(await session.begin()).toMatchObject({kind:'success',text:'Guide reply'});
    expect(f.provider.respond).toHaveBeenCalledTimes(1);
    const opening=f.provider.respond.mock.calls[0][0];
    expect(opening.input.every(x=>x.role==='developer')).toBe(true);
    expect(opening.input.at(-1)?.content).toContain('Begin the active authored session');
    expect(await session.send('Continue')).toMatchObject({kind:'success'});
    expect(f.provider.respond.mock.calls[1][0].input.slice(-2)).toEqual([
      {role:'assistant',content:'Guide reply'},{role:'user',content:'Continue'}
    ]);
    expect(f.budget.reserve).toHaveBeenCalledTimes(2);
  });
  it('reopens the unfinished session with an application-owned welcome back, without another first-time introduction',async()=>{
    const f=fixture(),first=await createAgentXTextSession(f.deps);
    if(first.kind!=='ready')throw new Error('Expected ready');
    first.close();
    const returned=await createAgentXTextSession(f.deps);
    if(returned.kind!=='ready')throw new Error('Expected ready');
    expect(returned.mode).toBe('welcome-back-and-restart');
    expect(returned.sessionKey).toBe('introduction');
    const prepared=await returned.prepareVoice({kind:'opening',inputId:'return'});
    expect(prepared).toMatchObject({kind:'prepared',text:'Welcome back.\n\nGuide reply',chunks:['Welcome back.\n\n','Guide reply']});
    const instruction=f.provider.respond.mock.calls[0][0].input.at(-1)?.content;
    expect(instruction).toContain('Do not reintroduce yourself');
    expect(instruction).not.toContain('introduce yourself as SAI');
  });
  it('voice prepare does not commit unheard guide text and rejects invalid chunk boundary',async()=>{
    const f=fixture(),session=await createAgentXTextSession(f.deps);
    if(session.kind!=='ready')throw new Error('Expected ready');
    const reply=('First authored thought. '.repeat(12))+('Second authored thought. '.repeat(12));
    f.provider.respond.mockResolvedValueOnce({kind:'success',text:reply,usage:{inputTokens:10,outputTokens:4}});
    const voice=await session.prepareVoice({kind:'opening',inputId:'opening-1'});
    if(voice.kind!=='prepared')throw new Error('Expected voice');
    expect(voice.chunks.join('')).toBe(reply);
    expect(voice.chunks.length).toBeGreaterThan(1);
    expect(await session.send('Continue')).toEqual({kind:'busy'});
    await expect(session.commitVoiceDelivery({turnId:voice.turnId,state:'interrupted',deliveredText:reply.slice(0,1),undeliveredText:reply.slice(1)})).rejects.toThrow('boundary');
    await session.commitVoiceDelivery({turnId:voice.turnId,state:'interrupted',deliveredText:voice.chunks[0],undeliveredText:voice.chunks.slice(1).join('')});
    expect(await session.send('Explain that')).toMatchObject({kind:'success'});
    const next=f.provider.respond.mock.calls[1][0];
    expect(next.input.slice(-4)).toEqual([
      {role:'assistant',content:voice.chunks[0]},
      {role:'developer',content:expect.stringContaining('UNSPOKEN candidate text')},
      {role:'assistant',content:voice.chunks.slice(1).join('')},
      {role:'user',content:'Explain that'},
    ]);
    // The generated remainder is labelled application-only, not silently inserted into heard history.
    expect(next.input.some(x=>x.role==='assistant'&&x.content===reply)).toBe(false);
  });
  it('explicit voice resume replays the exact unheard suffix without generation or fabricated dialogue',async()=>{
    const f=fixture(),session=await createAgentXTextSession(f.deps);
    if(session.kind!=='ready')throw new Error('Expected ready');
    expect(await session.prepareVoice({kind:'resume',inputId:'empty'})).toEqual({kind:'no_turn'});
    const reply=('First authored thought. '.repeat(12))+('Second authored thought. '.repeat(12));
    f.provider.respond.mockResolvedValueOnce({kind:'success',text:reply,usage:{inputTokens:10,outputTokens:4}});
    const first=await session.prepareVoice({kind:'opening',inputId:'opening'});
    if(first.kind!=='prepared')throw new Error('Expected voice');
    const heard=first.chunks[0], remaining=first.chunks.slice(1).join('');
    await session.commitVoiceDelivery({turnId:first.turnId,state:'interrupted',deliveredText:heard,undeliveredText:remaining});
    const resumed=await session.prepareVoice({kind:'resume',inputId:'resume-1'});
    if(resumed.kind!=='prepared')throw new Error('Expected resume');
    expect(resumed.text).toBe(remaining);
    expect(resumed.chunks.join('')).toBe(remaining);
    await session.commitVoiceDelivery({turnId:resumed.turnId,state:'interrupted',deliveredText:'',undeliveredText:remaining});
    const second=await session.prepareVoice({kind:'resume',inputId:'resume-2'});
    if(second.kind!=='prepared')throw new Error('Expected resume');
    expect(second.text).toBe(remaining);
    await session.commitVoiceDelivery({turnId:second.turnId,state:'complete',deliveredText:remaining,undeliveredText:''});
    expect(f.provider.respond).toHaveBeenCalledTimes(1);
    expect(f.budget.reserve).toHaveBeenCalledTimes(1);
    expect(await session.prepareVoice({kind:'resume',inputId:'empty-again'})).toEqual({kind:'no_turn'});
    await session.send('A question');
    expect(f.provider.respond.mock.calls[1][0].input.slice(-3)).toEqual([
      {role:'assistant',content:heard},{role:'assistant',content:remaining},{role:'user',content:'A question'}
    ]);
  });
  it('voice delivery rejects owner change; only committed chunks enter history',async()=>{
    const f=fixture(),session=await createAgentXTextSession(f.deps);
    if(session.kind!=='ready')throw new Error('Expected ready');
    const voice=await session.prepareVoice({kind:'participant',inputId:'s1',transcript:'Hello'});
    if(voice.kind!=='prepared')throw new Error('Expected voice');
    f.changeActor();
    await expect(session.commitVoiceDelivery({turnId:voice.turnId,state:'complete',deliveredText:voice.text,undeliveredText:''})).rejects.toThrow('another participant');
  });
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

describe('connection-scoped voice bridge against the actual engine',()=>{
  async function connection(){
    const {createAgentXVoiceConnection}=await import('../../server/services/agent-x-voice-connection');
    const f=fixture();
    let roster:string|null=actor;
    const render=vi.fn(async (text:string)=>({kind:'success' as const,verified:true,transcript:text,bytes:new Uint8Array([1,2,3])}));
    const c=createAgentXVoiceConnection({enabled:true,deployment:'preview',authorizeActor:async()=>roster,
      start:()=>createAgentXTextSession(f.deps),renderer:{render},budget:{reserve:async()=>({settle:async()=>{}})}});
    const send=(id:string,action:string,extra:Record<string,unknown>={})=>c.receive(JSON.stringify({id,action,...extra}));
    return {f,c,send,render,revoke:()=>{roster=null;}};
  }
  it('opens, delivers acknowledged clips only, interrupts and resumes the exact engine suffix',async()=>{
    const {f,send,render}=await connection();
    const text='First authored thought. '.repeat(20)+'Second authored thought. '.repeat(20);
    f.provider.respond.mockResolvedValueOnce({kind:'success',text,usage:{inputTokens:10,outputTokens:4}});
    expect(await send('o','open',{consent:true})).toEqual({id:'o',kind:'ready',mode:'begin',sessionKey:'introduction'});
    const turn=await send('b','begin');
    expect(turn.kind).toBe('ready');const turnId=turn.turnId;
    const clip=await send('r','render',{turnId,index:0});
    expect(clip.kind).toBe('audio');expect(clip.base64).toBe('AQID');
    expect(await send('a','acknowledge',{turnId,index:0})).toMatchObject({kind:'acknowledged'});
    const unheard=await send('r2','render',{turnId,index:1});
    expect(unheard.kind).toBe('audio');
    expect(await send('i','submit',{transcript:'Hold on'})).toMatchObject({kind:'interrupted'});
    const resumed=await send('c','submit',{transcript:'Continue'});
    expect(resumed.kind).toBe('ready');
    const again=await send('r3','render',{turnId:resumed.turnId,index:0});
    expect(again.text).toBe(unheard.text);
    expect(f.provider.respond).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(3);
  });
  it('writes completion only after acknowledged authored ending and an explicit participant action',async()=>{
    const {f,send}=await connection();
    f.provider.respond.mockResolvedValueOnce({kind:'success',text:'authored lesson',usage:null});
    await send('o','open',{consent:true});
    expect(await send('early','complete')).toMatchObject({kind:'not_ready'});
    const turn=await send('b','begin');
    expect(await send('during','complete')).toMatchObject({kind:'busy'});
    await send('r','render',{turnId:turn.turnId,index:0});
    expect(await send('unheard','complete')).toMatchObject({kind:'busy'});
    expect(await send('a','acknowledge',{turnId:turn.turnId,index:0})).toMatchObject({kind:'delivered',completionReady:true});
    expect(f.deps.repository.save).toHaveBeenCalledTimes(1);
    expect(await send('complete','complete')).toMatchObject({kind:'session_completed'});
    expect(f.deps.repository.save).toHaveBeenLastCalledWith(actor,expect.objectContaining({sessionKey:'introduction',expectedRevision:1,state:'completed'}));
    expect(await send('repeat','complete')).toMatchObject({kind:'restart_required'});
    expect(f.deps.repository.save).toHaveBeenCalledTimes(2);
  });
  it('does not trust browser identity, refuses duplicate mutations, and discards state on roster loss',async()=>{
    const {f,send,revoke}=await connection();
    expect(await send('invalid','open',{consent:true,actorId:other})).toMatchObject({kind:'invalid_message'});
    expect(await send('o','open',{consent:true})).toMatchObject({kind:'ready'});
    expect(await send('o','open',{consent:true})).toMatchObject({kind:'duplicate'});
    revoke();
    expect(await send('b','begin')).toMatchObject({kind:'authentication_required'});
    expect(f.provider.respond).not.toHaveBeenCalled();
    expect(await send('again','open',{consent:true})).toMatchObject({kind:'restart_required'});
  });
  it('closes a late engine created after the socket was disposed during opening',async()=>{
    const {createAgentXVoiceConnection}=await import('../../server/services/agent-x-voice-connection');
    const f=fixture(),entry=await createAgentXTextSession(f.deps);
    if(entry.kind!=='ready')throw new Error('Expected engine');
    const close=vi.spyOn(entry,'close');
    type EntryResult=Awaited<ReturnType<typeof createAgentXTextSession>>;
    let finish!:(r:EntryResult)=>void;
    const start=vi.fn(()=>new Promise<EntryResult>(r=>{finish=r;}));
    const c=createAgentXVoiceConnection({enabled:true,deployment:'preview',authorizeActor:async()=>actor,start,
      renderer:{render:async()=>({kind:'provider_error'})},budget:{reserve:async()=>null}});
    const pending=c.receive(JSON.stringify({id:'o',action:'open',consent:true}));
    await vi.waitFor(()=>expect(start).toHaveBeenCalledOnce());
    c.dispose();finish(entry);
    expect(await pending).toMatchObject({kind:'authentication_required'});
    expect(close).toHaveBeenCalledOnce();
    expect(f.provider.respond).not.toHaveBeenCalled();
  });
  it('does not dispatch a paid model call if the socket closes during budget reservation',async()=>{
    const {f,c,send}=await connection();
    await send('o','open',{consent:true});
    let finish!:(reservation:{settle:typeof f.settle})=>void;
    f.budget.reserve.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const pending=send('b','begin');
    await vi.waitFor(()=>expect(f.budget.reserve).toHaveBeenCalledTimes(1));
    c.dispose();
    finish({settle:f.settle});
    expect(await pending).toMatchObject({kind:'authentication_required'});
    expect(f.provider.respond).not.toHaveBeenCalled();
    expect(f.settle).toHaveBeenCalledWith({kind:'unavailable',usage:null});
  });
  it('disconnect invalidates an in-flight model result without returning generated text',async()=>{
    const {f,c,send}=await connection();
    await send('o','open',{consent:true});
    let finish!:(r:GuideResult)=>void;
    f.provider.respond.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
    const pending=send('b','begin');
    await vi.waitFor(()=>expect(f.provider.respond).toHaveBeenCalledTimes(1));
    c.dispose();
    finish({kind:'success',text:'Unheard response',usage:{inputTokens:10,outputTokens:4}});
    expect(await pending).toMatchObject({kind:'authentication_required'});
    expect(f.settle).toHaveBeenCalledTimes(1);
  });
});

describe('participant continuity adapter in guide session',()=>{
  it('loads owner context, saves only a verbatim selected discovery and never speaks metadata',async()=>{
    const f=fixture();
    const old={id:'old',sessionKey:'awaken',text:'I noticed that I get impatient.'};
    const participantHistory={list:vi.fn(async()=>[old]),save:vi.fn(async()=>{})};
    const session=await createAgentXTextSession({...f.deps,participantHistory});
    if(session.kind!=='ready')throw new Error('Expected ready');
    await session.begin();
    expect(f.provider.respond.mock.calls[0][0].input.some(x=>x.role==='user'&&x.content.includes(old.text))).toBe(true);
    f.provider.respond.mockResolvedValueOnce({kind:'success',text:'That is worth noticing.\n[SAI_SAVE]{"excerpt":"I noticed I rush when I am worried."}',usage:null});
    expect(await session.send('Today I noticed I rush when I am worried.')).toMatchObject({kind:'success',text:'That is worth noticing.'});
    expect(participantHistory.save).toHaveBeenCalledWith(actor,expect.objectContaining({sessionKey:'introduction'}),'I noticed I rush when I am worried.');
    f.provider.respond.mockResolvedValueOnce({kind:'success',text:'Thank you.\n[SAI_SAVE]{"excerpt":"invented discovery not supplied"}',usage:null});
    await session.send('Continue');
    expect(participantHistory.save).toHaveBeenCalledTimes(1);
    f.changeActor();
    await expect(session.send('Continue')).rejects.toThrow('another participant');
  });
  it('does not confuse a failed history read with an empty record',async()=>{
    const f=fixture();
    await expect(createAgentXTextSession({...f.deps,participantHistory:{list:async()=>{throw new Error('history unavailable')},save:async()=>{}}})).rejects.toThrow('history unavailable');
    expect(f.provider.respond).not.toHaveBeenCalled();
  });
});


it('a complete prepared returning Introduction avoids a new guide request but a participant question remains live',async()=>{
  const f=fixture();
  const preparedIntroduction={
    opening:vi.fn(async (_source:unknown,mode:string)=>mode==='welcome-back-and-restart'?'Welcome back.\n\nauthored lesson':null),
    lookup:vi.fn(async (_source:unknown,text:string)=>({kind:'success' as const,verified:true as const,transcript:text,bytes:new Uint8Array([9,8,7])})),
  };
  const first=await createAgentXTextSession({...f.deps,preparedIntroduction});
  if(first.kind!=='ready')throw new Error('Expected engine');
  first.close();
  const returned=await createAgentXTextSession({...f.deps,preparedIntroduction});
  if(returned.kind!=='ready')throw new Error('Expected engine');
  const opening=await returned.prepareVoice({kind:'opening',inputId:'return'});
  if(opening.kind!=='prepared')throw new Error('Expected voice');
  expect(opening.text).toBe('Welcome back.\n\nauthored lesson');
  expect(f.provider.respond).not.toHaveBeenCalled();
  expect(f.budget.reserve).not.toHaveBeenCalled();
  expect(returned.completionReady()).toBe(false);
  expect(await returned.lookupPreparedAudio?.(opening.chunks[0])).toMatchObject({kind:'success',verified:true});
  await returned.commitVoiceDelivery({turnId:opening.turnId,state:'interrupted',deliveredText:opening.chunks[0],undeliveredText:opening.chunks.slice(1).join('')});
  const question=await returned.prepareVoice({kind:'participant',inputId:'question',transcript:'Explain that'});
  expect(question).toMatchObject({kind:'prepared',text:'Guide reply'});
  expect(f.provider.respond).toHaveBeenCalledTimes(1);
  expect(f.budget.reserve).toHaveBeenCalledTimes(1);
});
