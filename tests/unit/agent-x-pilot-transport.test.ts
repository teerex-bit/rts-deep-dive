import { describe, expect, it, vi } from 'vitest';
import { createAgentXPilotTransport } from '../../server/services/agent-x-pilot-transport';

const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002';
function live() {
  return {kind:'ready' as const,mode:'begin' as const,sessionKey:'introduction' as const,scriptVersion:'fixture',
    begin:vi.fn(async () => ({kind:'success' as const,text:'Authored opening',usage:{inputTokens:3,outputTokens:4}})),
    send:vi.fn(async (_text:string) => ({kind:'success' as const,text:'Guide reply',usage:{inputTokens:3,outputTokens:4}})),
    pause:vi.fn(async () => ({kind:'paused' as const})),close:vi.fn()};
}
function fixture(maxSessions=2) {
  let id:string|null=A, now=0;
  const sessions:ReturnType<typeof live>[]=[];
  const start=vi.fn(async (_consent:unknown) => {const session=live();sessions.push(session);return session;});
  const actorClient={auth:{getUser:async () => ({data:{user:id ? {id,email:null}:null},error:null})}};
  const transport=createAgentXPilotTransport({start,actorClient,now:()=>now,ttlMs:100,maxSessions});
  return {transport,sessions,start,setActor:(next:string|null)=>{id=next;},advance:(n:number)=>{now+=n;}};
}
async function open(f:ReturnType<typeof fixture>) {
  const result=await f.transport.open(true);
  if(result.kind!=='ready') throw new Error('expected ready');
  return result.handle;
}
describe('private pilot transport',()=>{
  it('routes the guide-owned opening through the verified session without participant text or usage',async()=>{
    const f=fixture();const handle=await open(f);
    f.setActor(B);
    expect(await f.transport.begin(handle)).toEqual({kind:'restart_required'});
    expect(f.sessions[0].begin).not.toHaveBeenCalled();
    f.setActor(A);
    expect(await f.transport.begin(handle)).toEqual({kind:'success',text:'Authored opening'});
    expect(f.sessions[0].begin).toHaveBeenCalledOnce();
    expect(f.sessions[0].send).not.toHaveBeenCalled();
  });
  it('isolates two participants and returns no source data or provider usage',async()=>{
    const f=fixture();const a=await open(f);
    f.setActor(B);const b=await open(f);
    expect(a).not.toBe(b);
    expect(await f.transport.send(a,'attempt')).toEqual({kind:'restart_required'});
    expect(await f.transport.send(b,'hello')).toEqual({kind:'success',text:'Guide reply'});
    expect(f.sessions[0].send).not.toHaveBeenCalled();
    f.setActor(A);expect(await f.transport.send(a,'hello')).toEqual({kind:'success',text:'Guide reply'});
  });
  it('requires explicit consent and verified auth; lost handles cannot disclose history',async()=>{
    const f=fixture();
    expect(await f.transport.open(false)).toEqual({kind:'consent_required'});
    expect(f.start).not.toHaveBeenCalled();
    const a=await open(f);f.setActor(null);
    expect(await f.transport.send(a,'hello')).toEqual({kind:'authentication_required'});
    expect(f.sessions[0].send).not.toHaveBeenCalled();
    f.setActor(A);expect(await f.transport.send('missing','hello')).toEqual({kind:'restart_required'});
  });
  it('pause confirms the checkpoint and closes the in-memory session',async()=>{
    const f=fixture();const a=await open(f);
    expect(await f.transport.pause(a)).toEqual({kind:'paused'});
    expect(f.sessions[0].close).toHaveBeenCalled();
    expect(await f.transport.send(a,'hello')).toEqual({kind:'restart_required'});
  });
  it('bounds capacity and expires old handles without claiming a resume',async()=>{
    const f=fixture(1);const a=await open(f);f.setActor(B);
    expect(await f.transport.open(true)).toEqual({kind:'capacity'});
    f.advance(101);const b=await open(f);
    expect(f.sessions[0].close).toHaveBeenCalled();
    f.setActor(A);expect(await f.transport.send(a,'hello')).toEqual({kind:'restart_required'});
    f.setActor(B);expect(await f.transport.send(b,'hello')).toEqual({kind:'success',text:'Guide reply'});
  });
  it('reopening invalidates the previous handle for the same participant',async()=>{
    const f=fixture();const a=await open(f);const b=await open(f);
    expect(f.sessions[0].close).toHaveBeenCalled();
    expect(await f.transport.send(a,'hello')).toEqual({kind:'restart_required'});
    expect(await f.transport.send(b,'hello')).toEqual({kind:'success',text:'Guide reply'});
  });
  it('rejects concurrent sends, bad messages, and sanitized engine errors',async()=>{
    const f=fixture();const a=await open(f);
    let resolve!: (value:{kind:'success';text:string;usage:{inputTokens:number;outputTokens:number}})=>void;
    f.sessions[0].send.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
    const pending=f.transport.send(a,'first');
    await vi.waitFor(()=>expect(resolve).toBeTypeOf('function'));
    expect(await f.transport.send(a,'second')).toEqual({kind:'busy'});
    resolve({kind:'success',text:'reply',usage:{inputTokens:1,outputTokens:1}});
    await pending;
    expect(await f.transport.send(a,' ')).toEqual({kind:'invalid_message'});
    f.sessions[0].send.mockRejectedValueOnce(new Error('private detail'));
    expect(await f.transport.send(a,'third')).toEqual({kind:'restart_required'});
    expect(f.sessions[0].close).toHaveBeenCalled();
  });
});
