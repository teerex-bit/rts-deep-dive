import { scryptSync, timingSafeEqual, createHash, randomBytes } from 'node:crypto';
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
