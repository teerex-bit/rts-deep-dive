// Isolated full Awaken operator probe only. Short-lived server continuation
// claims are HMAC-authenticated; no client can change the session or deadline.
import {createHmac,timingSafeEqual} from 'node:crypto';
export const PROBE_DURATION_MS=1800000;
export const PROBE_GUARD_MS=1830000;
export const PROBE_STEP_MS=120000;
const validId=s=>typeof s==='string'&&/^live_[A-Za-z0-9_-]{1,250}$/.test(s);
export function makeProbeClaim({sessionId,actorId,startedAt,deadline,recordingId},secret){
 if(!validId(sessionId)||typeof actorId!=='string'||!actorId||actorId.length>128||
 !Number.isSafeInteger(startedAt)||deadline!==startedAt+PROBE_GUARD_MS||typeof secret!=='string'||secret.length<20)throw Error('Invalid probe claim');
 if(recordingId!==undefined&&(typeof recordingId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recordingId)))throw Error('Invalid recording identity');
 const data=Buffer.from(JSON.stringify({sessionId,actorId,startedAt,deadline,...(recordingId?{recordingId}:{})})).toString('base64url');
 return data+'.'+createHmac('sha256',secret).update('sai-buffer-probe:'+data).digest('base64url');
}
export function readProbeClaim(token,secret,now=Date.now()){
 if(typeof token!=='string'||token.length>2048||typeof secret!=='string'||secret.length<20)return null;
 const parts=token.split('.');if(parts.length!==2)return null;
 const [data,sig]=parts;let received,expected;
 try{received=Buffer.from(sig,'base64url');expected=createHmac('sha256',secret).update('sai-buffer-probe:'+data).digest()}catch{return null}
 if(received.length!==expected.length||!timingSafeEqual(received,expected))return null;
 try{
  const claim=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
  if(!validId(claim.sessionId)||typeof claim.actorId!=='string'||!claim.actorId||
   !Number.isSafeInteger(claim.startedAt)||claim.deadline!==claim.startedAt+PROBE_GUARD_MS||
   (claim.recordingId!==undefined&&(typeof claim.recordingId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claim.recordingId)))||
   now<claim.startedAt-5000||now>claim.deadline+30000)return null;
  return claim;
 }catch{return null}
}
// Run as a tracked background operation; tolerate one transient renewal failure.
// Each continuation request and provider close is bounded to 12 seconds by the caller.
// 120s wait + 12s + 2s + 12s + 12s = 158s, below the 180s route limit.
// The original authenticated deadline is never extended.
export async function runProbeGuard(claim,{wait,continueGuard,close,now=Date.now,report=()=>{}}){
 const retryDelay=2000,requestBudget=12000;
 const closeAtDeadline=async()=>{
  const left=claim.deadline-now();
  if(left>0)await wait(left);
  try{await close(claim.sessionId);report('deadline_close_confirmed')}catch{report('deadline_close_unconfirmed')}
 };
 if(claim.deadline-now()<=PROBE_STEP_MS+requestBudget+retryDelay){await closeAtDeadline();return}
 await wait(PROBE_STEP_MS);
 for(let attempt=0;attempt<2;attempt++){
  if(claim.deadline-now()<=requestBudget+retryDelay){await closeAtDeadline();return}
  try{
   if(await continueGuard()){report(attempt===0?'continuation_confirmed':'continuation_recovered');return}
  }catch{}
  if(attempt===0){
   report('continuation_retry');
   if(claim.deadline-now()<=requestBudget+retryDelay){await closeAtDeadline();return}
   await wait(retryDelay);
  }
 }
 try{await close(claim.sessionId);report('early_close_confirmed')}catch{report('early_close_unconfirmed')}
}
