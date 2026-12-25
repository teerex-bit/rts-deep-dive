import { scryptSync, timingSafeEqual, createHash, randomBytes, createHmac } from 'node:crypto';
export const FOUNDER_INTENT='Founder correction';
export function founderIdentity(verifiedId,user,configuredEmail){
 return typeof verifiedId==='string' && !!verifiedId && user?.id===verifiedId && typeof configuredEmail==='string' && !!configuredEmail && user.email?.trim().toLowerCase()===configuredEmail.trim().toLowerCase();
}
export function validFounderIntent(value){return value===FOUNDER_INTENT;}
export function validFounderHash(value){return typeof value==='string'&&/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(value);}
export function verifyFounderPasscode(value,configuredHash){
 if(typeof value!=='string'||value.length<8||value.length>128||!validFounderHash(configuredHash))return false;
 const [salt,hash]=configuredHash.split(':');
 try{return timingSafeEqual(scryptSync(value,Buffer.from(salt,'hex'),64),Buffer.from(hash,'hex'));}catch{return false;}
}
export function founderGrantHash(token){return typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)?createHash('sha256').update(token).digest('hex'):null;}

export function createFounderHash(value){
 if(typeof value!=='string'||value.length<8||value.length>128)throw Error('invalid passcode');
 const salt=randomBytes(16);return salt.toString('hex')+':'+scryptSync(value,salt,64).toString('hex');
}
export function verifyFounderEnrollment(token,value,now=Date.now()){
 const digest=founderGrantHash(token);if(!digest||typeof value!=='string'||!/^([a-f0-9]{64}):\d{13}$/.test(value))return false;
 const [expected,expiry]=value.split(':');return Number(expiry)>now&&timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(digest,'hex'));
}

export function founderSessionKey(secret,actor,sessionId){return createHmac('sha256',secret).update(JSON.stringify(['rts-founder-live',actor,sessionId])).digest('hex');}
export function founderSessionMarker(key,recordingId){
 const digest=founderGrantHash(key);
 return digest&&typeof recordingId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recordingId)?digest+':'+recordingId+':':null;
}
export function founderSessionMatches(marker,state,recordingLive){
 return !!marker&&state?.active===true&&recordingLive===true&&typeof state.grant_hash==='string'&&state.grant_hash.startsWith(marker);
}
export function founderSessionGrantMatches(marker,state,recordingLive,token){
 const digest=founderGrantHash(token);
 return !!digest&&founderSessionMatches(marker,state,recordingLive)&&state.grant_hash===marker+digest;
}
