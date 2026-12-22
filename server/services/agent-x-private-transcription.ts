import {requestPrivateTranscription} from '../ai/agent-x-transcription-provider';
import {verifyPrivatePcmAudio} from './agent-x-private-audio-validation';
import type { PrivateTranscriptionBudget } from './agent-x-private-budget';

// Candidate only; never mount until the private roster, isolated database,
// reviewed capture profile and provider policy are established.
// The verifier must fully decode/validate duration; client metadata is not
// authoritative. Never pass through a client's claimed duration.
type VerifiedAudio={bytes:Uint8Array;mime:'audio/webm'|'audio/ogg'|'audio/mp4'|'audio/wav';durationMs:number};
type Result={kind:'ready';text:string}|{kind:'disabled'|'authentication_required'|'invalid_audio'|'budget_blocked'|'cancelled'|'unavailable'|'accounting_error'};
type Dependencies={
  enabled:boolean;deployment:string;model:string;apiKey:string;
  authorize:()=>Promise<boolean>;
  verifyAudio?:(input:Uint8Array,signal:AbortSignal)=>Promise<VerifiedAudio|null>;
  budget:PrivateTranscriptionBudget;
  fetcher?:typeof fetch;
};
const extensions={'audio/webm':'webm','audio/ogg':'ogg','audio/mp4':'mp4','audio/wav':'wav'} as const;
export function createPrivateTranscriber(d:Dependencies){
  const request=d.fetcher??fetch;
  return async (input:Uint8Array,signal:AbortSignal):Promise<Result>=>{
    if(!d.enabled||d.deployment!=='preview'||process.env.VERCEL_ENV==='production'||d.model!=='gpt-transcribe'||!d.apiKey.trim())return {kind:'disabled'};
    const authorized=async()=>{try{return await d.authorize();}catch{return false;}};
    if(signal.aborted)return {kind:'cancelled'};
    if(!await authorized())return {kind:'authentication_required'};
    if(signal.aborted)return {kind:'cancelled'};
    if(!input.byteLength||input.byteLength>524288)return {kind:'invalid_audio'};
    let audio:VerifiedAudio|null;
    try{audio=await (d.verifyAudio??verifyPrivatePcmAudio)(input.slice(),signal);}catch{return {kind:signal.aborted?'cancelled':'invalid_audio'};}
    if(signal.aborted)return {kind:'cancelled'};
    if(!audio||!Object.hasOwn(extensions,audio.mime)||!audio.bytes.byteLength||audio.bytes.byteLength>524288||
       !Number.isSafeInteger(audio.durationMs)||audio.durationMs<1||audio.durationMs>20000)return {kind:'invalid_audio'};
    // Copy the verifier's approved bytes before awaiting external work.
    const blob=new Blob([new Uint8Array(audio.bytes)],{type:audio.mime});
    let claim:Awaited<ReturnType<PrivateTranscriptionBudget['reserve']>>;
    try{claim=await d.budget.reserve({model:d.model,inputBytes:blob.size,durationMs:audio.durationMs});}
    catch{return {kind:'budget_blocked'};}
    if(!claim)return {kind:signal.aborted?'cancelled':'budget_blocked'};
    let result:Result={kind:'unavailable'};
    let outcome={kind:'not_dispatched',usage:null as unknown};
    try{
      if(signal.aborted)result={kind:'cancelled'};
      else if(!await authorized())result={kind:'authentication_required'};
      else if(signal.aborted)result={kind:'cancelled'};
      else{
        const form=new FormData();
        form.append('model',d.model);
        form.append('file',blob,'reply.'+extensions[audio.mime]);
        const combined=AbortSignal.any([signal,AbortSignal.timeout(30000)]);
        outcome={kind:'unknown',usage:null};
        const response=await requestPrivateTranscription(request,d.apiKey,form,combined);
        if(response.ok){
          const body=await response.json() as {text?:unknown;usage?:unknown};
          outcome={kind:'success',usage:body.usage??null};
          const text=typeof body.text==='string'?body.text.trim():'';
          if(text&&text.length<=12000)result={kind:'ready',text};
        }
      }
    }catch{result={kind:signal.aborted?'cancelled':'unavailable'};}
    try{await claim.settle(outcome);}catch{return {kind:'accounting_error'};}
    if(signal.aborted)return {kind:'cancelled'};
    if(result.kind==='ready'&&!await authorized())return {kind:'authentication_required'};
    if(signal.aborted)return {kind:'cancelled'};
    return result;
  };
}
