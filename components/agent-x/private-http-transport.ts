// Browser-only adapter. Relative, same-origin path; never serializes actor,
// guide history, source, curriculum revision, API keys, or inferred state.
import type { ParticipantTransport,Opening,BeginResult,PauseResult,SendResult } from './conversation-state';
const endpoint='/api/agent-x/private';
const sessionKeys=new Set(['introduction','awaken','see-yourself','see-god','become-first','become-second','join']);
const openErrors=new Set(['complete','conflict','disabled','consent_required','authentication_required','unavailable','busy','capacity']);
const beginErrors=new Set(['restart_required','authentication_required','busy','accounting_error','budget_blocked','context_limit','unavailable','provider_error','incomplete','refusal','timeout']);
const sendErrors=new Set(['invalid_message',...beginErrors]);
const pauseErrors=new Set(['paused','conflict','restart_required','authentication_required','busy']);
type Raw=Record<string,unknown>;
function asRaw(value:unknown):Raw{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Unrecognized guide response');return value as Raw;}
function kindAllowed(r:Raw,kinds:Set<string>){return typeof r.kind==='string'&&kinds.has(r.kind);}
export function createPrivatePilotHttpTransport(fetcher:typeof fetch=fetch):ParticipantTransport {
 async function invoke(body:Record<string,unknown>):Promise<Raw>{
  const response=await fetcher(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'content-type':'application/json','accept':'application/json'},body:JSON.stringify(body)});
  if(!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw Error('Unrecognized guide response');
  return asRaw(await response.json());
 }
 function recognizedReply(r:Raw,kinds:Set<string>){if(r.kind==='success'&&typeof r.text==='string'&&r.text.trim())return {kind:'success',text:r.text};if(kindAllowed(r,kinds))return {kind:r.kind};throw Error('Unrecognized guide response');}
 return {
  async open(consent){const r=await invoke({action:'open',consent});
   if(r.kind==='ready'&&typeof r.handle==='string'&&/^[-a-f0-9]{36}$/i.test(r.handle)&&typeof r.sessionKey==='string'&&sessionKeys.has(r.sessionKey)&&(r.mode==='begin'||r.mode==='welcome-back-and-restart'))return {kind:'ready',handle:r.handle,mode:r.mode,sessionKey:r.sessionKey} as Opening;
   if(r.kind==='practice_pending'){
    // Keep both strict test and non-strict application builds type-safe.
    if(r.unlockAt===null)return {kind:'practice_pending',unlockAt:null};
    if(typeof r.unlockAt==='string'&&Number.isFinite(Date.parse(r.unlockAt)))return {kind:'practice_pending',unlockAt:r.unlockAt};
   }
   if(kindAllowed(r,openErrors))return {kind:r.kind} as Opening;
   throw Error('Unrecognized guide response');
  },
  async begin(handle){return recognizedReply(await invoke({action:'begin',handle}),beginErrors) as BeginResult;},
  async send(handle,message){return recognizedReply(await invoke({action:'send',handle,message}),sendErrors) as SendResult;},
  async pause(handle){const r=await invoke({action:'pause',handle});if(kindAllowed(r,pauseErrors))return {kind:r.kind} as PauseResult;throw Error('Unrecognized guide response');},
 };
}
