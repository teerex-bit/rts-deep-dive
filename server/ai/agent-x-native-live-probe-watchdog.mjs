// Isolated full Awaken operator probe only. Short-lived server continuation
// claims are HMAC-authenticated; no client can change the session or deadline.
import {createHmac,timingSafeEqual} from 'node:crypto';
export const PROBE_DURATION_MS=1800000;
export const PROBE_GUARD_MS=1830000;
export const PROBE_STEP_MS=120000;
const validId=s=>typeof s==='string'&&/^live_[A-Za-z0-9_-]{1,250}$/.test(s);
export function makeProbeClaim({sessionId,actorId,startedAt,deadline},secret){
 if(!validId(sessionId)||typeof actorId!=='string'||!actorId||actorId.length>128||
 !Number.isSafeInteger(startedAt)||deadline!==startedAt+PROBE_GUARD_MS||typeof secret!=='string'||secret.length<20)throw Error('Invalid probe claim');
 const data=Buffer.from(JSON.stringify({sessionId,actorId,startedAt,deadline})).toString('base64url');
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
   now<claim.startedAt-5000||now>claim.deadline+30000)return null;
  return claim;
 }catch{return null}
}
// Run as a tracked background operation; if a continuation fails, attempt
// a trusted early close. Never exceed one function invocation's time limit.
// This is a best-effort watchdog, not a provider-guaranteed billing cap.
export async function runProbeGuard(claim,{wait,continueGuard,close,now=Date.now,report=()=>{}}){
 const left=claim.deadline-now();
 if(left<=PROBE_STEP_MS){
  if(left>0)await wait(left);
  try{await close(claim.sessionId);report('deadline_close_confirmed')}catch{report('deadline_close_unconfirmed')}
  return;
 }
 await wait(PROBE_STEP_MS);
 try{if(await continueGuard())return}catch{}
 try{await close(claim.sessionId);report('early_close_confirmed')}catch{report('early_close_unconfirmed')}
}
