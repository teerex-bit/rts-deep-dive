// @vitest-environment node
import { describe,expect,it,vi } from 'vitest';
import { conversationReducer as reduce,initialConversationState as initial,type ConversationState,type Opening,type ParticipantTransport } from '../../components/agent-x/conversation-state';
import { createPrivatePilotDispatcher } from '../../server/private-pilot-dispatch';
import { createPrivatePilotHttpTransport } from '../../components/agent-x/private-http-transport';

const handle='00000000-0000-4000-8000-000000000001',origin='https://private.example.test';
const opening={kind:'ready',mode:'begin',sessionKey:'introduction',handle} as const satisfies Opening;
const request=(s:ConversationState,operation:'open'|'begin'|'send'|'pause')=>reduce(s,{type:'request',operation});
const ready=()=>reduce(request(initial,'open'),{type:'open',result:opening});
const begun=()=>reduce(request(ready(),'begin'),{type:'begun',result:{kind:'success',text:'Welcome'}});
const draft=()=>reduce(begun(),{type:'edit',text:'hello'});

describe('private guide screen contract',()=>{
 it('does not invent a participant opener; waits for actual guide response',()=>{
  const opened=ready();expect(opened.messages).toEqual([]);expect(request(opened,'send')).toBe(opened);
  expect(begun().messages).toEqual([{role:'guide',text:'Welcome'}]);expect(begun().guideStarted).toBe(true);
 });
 it('locks pending operations and appends conversation only on confirmed response',()=>{
  const s=request(draft(),'send');expect(request(s,'pause')).toBe(s);
  const done=reduce(s,{type:'sent',text:'hello',result:{kind:'success',text:'Reply'}});
  expect(done.messages).toEqual([{role:'guide',text:'Welcome'},{role:'participant',text:'hello'},{role:'guide',text:'Reply'}]);expect(done.draft).toBe('');
 });
 it('preserves an explicitly failed draft without inventing confirmed history',()=>{
  const s=reduce(request(draft(),'send'),{type:'sent',text:'hello',result:{kind:'budget_blocked'}});
  expect(s.draft).toBe('hello');expect(s.messages).toEqual([{role:'guide',text:'Welcome'}]);
 });
 it('erases memory when auth/handle/accounting fails',()=>{
  for(const kind of ['authentication_required','restart_required','accounting_error'] as const){
   const s=reduce(request(draft(),'send'),{type:'sent',text:'hello',result:{kind}});
   expect(s.session).toBeNull();expect(s.messages).toEqual([]);expect(s.draft).toBe('');
  }
 });
 it('announces pause only after server confirms; never silently resends ambiguous mutation',()=>{
  expect(reduce(request(draft(),'pause'),{type:'paused',result:{kind:'paused'}}).phase).toBe('paused');
  for(const op of ['begin','send','pause'] as const){
   const s=reduce(request(op==='begin'?ready():draft(),op),{type:'network-error'});
   expect(s.phase).toBe('restart');expect(s.session).toBeNull();expect(s.error).toContain('Nothing will be resent automatically');
  }
 });
 it('does not invent a specific time for unresolved practice boundary',()=>{
  const s=reduce(request(initial,'open'),{type:'open',result:{kind:'practice_pending',unlockAt:null}});
  expect(s.notice).not.toMatch(/24|72|day/);expect(s.phase).toBe('practice');
 });
});

function fixture(overrides:Partial<Parameters<typeof createPrivatePilotDispatcher>[0]>={}){
 const transport={
  open:vi.fn(async (_:unknown)=>({...opening,actorId:'private'})),
  begin:vi.fn(async (_:string)=>({kind:'success' as const,text:'Welcome',usage:'private'})),
  send:vi.fn(async (_:string,__:string)=>({kind:'success' as const,text:'Reply',history:'private'})),
  pause:vi.fn(async (_:string)=>({kind:'paused' as const,checkpoint:'private'})),
 };
 const run=createPrivatePilotDispatcher({enabled:true,deployment:'preview',trustedOrigin:origin,authorize:async()=>true,transport,...overrides});
 const post=(body:unknown,headers:Record<string,string>={})=>run(new Request(origin+'/api/agent-x/private',{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)}));
 return {transport,post};
}
describe('unmounted private route dispatcher',()=>{
 it('fails closed in production and without enablement',async()=>{
  for(const config of [{deployment:'production'},{enabled:false}]){const f=fixture(config);expect((await f.post({action:'open',consent:true})).status).toBe(404);expect(f.transport.open).not.toHaveBeenCalled();}
 });
 it('rejects foreign origins and requires independently verified actor',async()=>{
  const f=fixture();expect((await f.post({action:'open',consent:true},{origin:'https://different.example'})).status).toBe(403);expect(f.transport.open).not.toHaveBeenCalled();
  const denied=fixture({authorize:async()=>false});expect((await denied.post({action:'open',consent:true})).status).toBe(401);expect(denied.transport.open).not.toHaveBeenCalled();
 });
 it('rejects extra caller-controlled state and malformed inputs',async()=>{
  const f=fixture();for(const input of [{action:'open',consent:false},{action:'open',consent:true,actorId:'x'},{action:'send',handle,message:'hello',lesson:'x'},{action:'send',handle,message:'x'.repeat(12001)}]){
   expect((await f.post(input)).status).toBe(400);
  }
  expect(f.transport.open).not.toHaveBeenCalled();expect(f.transport.send).not.toHaveBeenCalled();
 });
 it('returns no internal metadata and no-cache headers',async()=>{
  const f=fixture(),r=await f.post({action:'open',consent:true});expect(r.headers.get('cache-control')).toBe('no-store');expect(await r.json()).toEqual(opening);
  expect(await (await f.post({action:'begin',handle})).json()).toEqual({kind:'success',text:'Welcome'});
  expect(await (await f.post({action:'send',handle,message:'hello'})).json()).toEqual({kind:'success',text:'Reply'});
  expect(await (await f.post({action:'pause',handle})).json()).toEqual({kind:'paused'});
 });
});
describe('browser adapter',()=>{
 it('preserves an unspecified practice gate and accepts only a valid timestamp or explicit null',async()=>{
  const fetcher=vi.fn(async (_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({kind:'practice_pending',unlockAt:null}));
  const browser=createPrivatePilotHttpTransport(fetcher);
  expect(await browser.open(true)).toEqual({kind:'practice_pending',unlockAt:null});
  const unlockAt='2026-12-22T18:00:00.000Z';
  fetcher.mockResolvedValueOnce(Response.json({kind:'practice_pending',unlockAt}));
  expect(await browser.open(true)).toEqual({kind:'practice_pending',unlockAt});
  for(const bad of [undefined,42,{},'not a date']){
   fetcher.mockResolvedValueOnce(Response.json({kind:'practice_pending',unlockAt:bad}));
   await expect(browser.open(true)).rejects.toThrow('Unrecognized guide response');
  }
 });
 it('uses relative no-cache private POST, minimal request, sanitized response',async()=>{
  const fetcher=vi.fn(async (_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({kind:'success',text:'Reply',usage:'private'}));
  const browser:ParticipantTransport=createPrivatePilotHttpTransport(fetcher);
  expect(await browser.send(handle,'hello')).toEqual({kind:'success',text:'Reply'});
  const [url,options]=fetcher.mock.calls[0];expect(url).toBe('/api/agent-x/private');expect(options?.credentials).toBe('same-origin');expect(options?.cache).toBe('no-store');expect(JSON.parse(String(options?.body))).toEqual({action:'send',handle,message:'hello'});
 });
});
