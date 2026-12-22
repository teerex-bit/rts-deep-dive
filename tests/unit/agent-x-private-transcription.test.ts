import {describe,it,expect,vi} from 'vitest';
import {createPrivateTranscriber} from '../../server/services/agent-x-private-transcription';
const input=new Uint8Array([1,2,3]);
function fixture(){
 const authorize=vi.fn(async()=>true);
 const verifyAudio=vi.fn(async()=>({bytes:input,mime:'audio/webm' as const,durationMs:1000}));
 const settle=vi.fn(async (_result:{kind:string;usage:unknown})=>{});
 const reserve=vi.fn(async (_input:{model:string;inputBytes:number;durationMs:number})=>({settle}));
 const fetcher=vi.fn(async (_url:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({text:' Hold on. ',usage:{total_tokens:4}}),{status:200}));
 const deps={enabled:true,deployment:'preview',model:'gpt-transcribe',apiKey:'fixture-only',authorize,verifyAudio,budget:{reserve},fetcher};
 return {deps,authorize,verifyAudio,reserve,settle,fetcher,run:createPrivateTranscriber(deps)};
}
describe('bounded private transcription candidate',()=>{
 it('authorizes, validates server duration, reserves and transcribes exact approved bytes',async()=>{
  const f=fixture();
  expect(await f.run(input,new AbortController().signal)).toEqual({kind:'ready',text:'Hold on.'});
  expect(f.reserve).toHaveBeenCalledWith({model:'gpt-transcribe',inputBytes:3,durationMs:1000});
  expect(f.authorize).toHaveBeenCalledTimes(3);
  const [url,init]=f.fetcher.mock.calls[0]!;
  expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
  const form=init!.body as FormData;
  expect(form.get('model')).toBe('gpt-transcribe');
  expect((form.get('file') as File).size).toBe(3);
  expect(f.settle).toHaveBeenCalledWith({kind:'success',usage:{total_tokens:4}});
 });
 it('blocks production, unapproved model, denied identity and overlong audio before provider',async()=>{
  const f=fixture(),signal=new AbortController().signal;
  expect(await createPrivateTranscriber({...f.deps,deployment:'production'})(input,signal)).toEqual({kind:'disabled'});
  expect(await createPrivateTranscriber({...f.deps,model:'other'})(input,signal)).toEqual({kind:'disabled'});
  f.authorize.mockResolvedValueOnce(false);
  expect(await f.run(input,signal)).toEqual({kind:'authentication_required'});
  f.verifyAudio.mockResolvedValueOnce({bytes:input,mime:'audio/webm',durationMs:20001});
  expect(await f.run(input,signal)).toEqual({kind:'invalid_audio'});
  expect(f.reserve).not.toHaveBeenCalled();expect(f.fetcher).not.toHaveBeenCalled();
 });
 it('never dispatches after cancellation or loss of authorization during reservation',async()=>{
  const f=fixture(),controller=new AbortController();
  f.reserve.mockImplementationOnce(async()=>{controller.abort();return {settle:f.settle};});
  expect(await f.run(input,controller.signal)).toEqual({kind:'cancelled'});
  f.authorize.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await f.run(input,new AbortController().signal)).toEqual({kind:'authentication_required'});
  expect(f.fetcher).not.toHaveBeenCalled();
  expect(f.settle).toHaveBeenCalledTimes(2);
  expect(f.settle).toHaveBeenLastCalledWith({kind:'not_dispatched',usage:null});
 });
 it('does not dispatch without a reservation',async()=>{
  const f=fixture();
  const run=createPrivateTranscriber({...f.deps,budget:{reserve:async()=>null}});
  expect(await run(input,new AbortController().signal)).toEqual({kind:'budget_blocked'});
  expect(f.fetcher).not.toHaveBeenCalled();
 });
 it('suppresses late transcripts and retains uncertain reservations without retry',async()=>{
  const f=fixture(),controller=new AbortController();
  f.fetcher.mockImplementationOnce(async()=>{controller.abort();throw new Error('connection lost');});
  expect(await f.run(input,controller.signal)).toEqual({kind:'cancelled'});
  expect(f.fetcher).toHaveBeenCalledOnce();
  expect(f.settle).toHaveBeenCalledWith({kind:'unknown',usage:null});
 });
 it('fails closed when accounting cannot be recorded',async()=>{
  const f=fixture();
  f.settle.mockRejectedValueOnce(new Error('offline'));
  expect(await f.run(input,new AbortController().signal)).toEqual({kind:'accounting_error'});
 });
});
