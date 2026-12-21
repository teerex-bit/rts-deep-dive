// Draft route adapter. Intentionally not mounted or connected to live provider.
// Credential verification and private runtime must be provided server-side.
import type { Opening, SendResult, PauseResult } from '../components/agent-x/conversation-state';
export type BeginResult = {kind:'success';text:string}|{kind:'authentication_required'|'restart_required'|'busy'|'accounting_error'|'budget_blocked'|'context_limit'|'unavailable'|'provider_error'|'incomplete'|'refusal'|'timeout'};
type Transport = {
 open(consent:unknown):Promise<Opening>;
 begin(handle:string):Promise<BeginResult>;
 send(handle:string,message:string):Promise<SendResult>;
 pause(handle:string):Promise<PauseResult>;
};
type Dependencies = {
 // Read server-only configuration. The caller must fail closed outside the private pilot.
 enabled:boolean;
 deployment:string|undefined;
 trustedOrigin:string;
 authorize:()=>Promise<boolean>;
 transport:Transport;
};
type Input = {action:'open';consent:true}|{action:'begin';handle:string}|{action:'pause';handle:string}|{action:'send';handle:string;message:string};
const MAX_BODY_BYTES=80_000;
const keyMatch=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
function checked(input:unknown):Input|null {
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const x=input as Record<string,unknown>;
 if(x.action==='open'&&keyMatch(x,['action','consent'])&&x.consent===true)return {action:'open',consent:true};
 if(typeof x.handle!=='string'||!/^[-a-f0-9]{36}$/i.test(x.handle))return null;
 if(x.action==='begin'&&keyMatch(x,['action','handle']))return {action:'begin',handle:x.handle};
 if(x.action==='pause'&&keyMatch(x,['action','handle']))return {action:'pause',handle:x.handle};
 if(x.action==='send'&&keyMatch(x,['action','handle','message'])&&typeof x.message==='string'&&x.message.trim()&&x.message.length<=12000)return {action:'send',handle:x.handle,message:x.message};
 return null;
}
const errors = new Set(['invalid_message','restart_required','busy','accounting_error','budget_blocked','context_limit','unavailable','provider_error','incomplete','refusal','timeout','disabled','consent_required','authentication_required','capacity','conflict','complete','paused']);
const sessions = new Set(['introduction','awaken','see-yourself','see-god','become-first','become-second','join']);
function safeOutput(value:unknown){
 if(!value||typeof value!=='object')return {kind:'unavailable'};
 const x=value as Record<string,unknown>;
 if(x.kind==='ready'&&typeof x.handle==='string'&&/^[-a-f0-9]{36}$/i.test(x.handle)&&typeof x.sessionKey==='string'&&sessions.has(x.sessionKey)&&['begin','welcome-back-and-restart'].includes(String(x.mode)))
   return {kind:'ready',handle:x.handle,sessionKey:x.sessionKey,mode:x.mode};
 if(x.kind==='success'&&typeof x.text==='string'&&x.text.trim())return {kind:'success',text:x.text};
 if(x.kind==='practice_pending'&&(x.unlockAt===null||(typeof x.unlockAt==='string'&&Number.isFinite(Date.parse(x.unlockAt)))))return {kind:'practice_pending',unlockAt:x.unlockAt};
 if(typeof x.kind==='string'&&errors.has(x.kind))return {kind:x.kind};
 return {kind:'unavailable'};
}
const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
async function readBody(request:Request):Promise<unknown>{
 const claimed=request.headers.get('content-length');
 if(claimed!==null&&(!/^\d+$/.test(claimed)||Number(claimed)>MAX_BODY_BYTES))throw new Error('too large');
 if(!request.body)throw new Error('missing body');
 const reader=request.body.getReader();let length=0;const chunks:Uint8Array[]=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BODY_BYTES){await reader.cancel();throw new Error('too large');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
export function createPrivatePilotDispatcher(deps:Dependencies) {
 return async (request:Request):Promise<Response>=>{
  // Prohibit production even when explicitly enabled. Validate before auth or body.
  if(!deps.enabled||deps.deployment==='production')return reply({kind:'disabled'},404);
  if(request.method!=='POST')return reply({kind:'unavailable'},405);
  let trusted:string;
  try{const u=new URL(deps.trustedOrigin);if(u.origin!==deps.trustedOrigin||u.protocol!=='https:')return reply({kind:'disabled'},404);trusted=u.origin;}
  catch{return reply({kind:'disabled'},404);}
  if(request.headers.get('origin')!==trusted||request.headers.get('sec-fetch-site')==='cross-site')return reply({kind:'unavailable'},403);
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply({kind:'invalid_message'},415);
  try{if(!await deps.authorize())return reply({kind:'authentication_required'},401);}
  catch{return reply({kind:'authentication_required'},401);}
  let input:Input|null;
  try{input=checked(await readBody(request));}catch{return reply({kind:'invalid_message'},400);}
  if(!input)return reply({kind:'invalid_message'},400);
  try{
    const result=input.action==='open'?await deps.transport.open(input.consent):input.action==='begin'?await deps.transport.begin(input.handle):input.action==='pause'?await deps.transport.pause(input.handle):await deps.transport.send(input.handle,input.message);
    return reply(safeOutput(result));
  }catch{return reply({kind:input.action==='open'?'unavailable':'restart_required'},503);}
 };
}
