import {createHmac,timingSafeEqual} from 'node:crypto';
export const PRACTICE_SKIP_COOKIE='__Host-rts-sai-practice-skip';
export const PRACTICE_SKIP_MAX_AGE=86400;
export type PracticeBinding={actorId:string;sessionKey:string;scriptVersion:string;revision:number;unlockAt:string};
const MAX_CLAIMS=16;
const valid=(value:string)=>/^[a-f0-9]{64}$/.test(value);
function claims(raw:string|undefined){
 if(!raw||raw.length>MAX_CLAIMS*65+3)return [];
 const [v,...items]=raw.split('.');
 return v==='v1'&&items.length<=MAX_CLAIMS&&items.every(valid)?[...new Set(items)]:[];
}
function signature(secret:string,binding:PracticeBinding){
 return createHmac('sha256',secret).update('rts-private-practice-skip-v1:').update(JSON.stringify([binding.actorId,binding.sessionKey,binding.scriptVersion,binding.revision,binding.unlockAt])).digest('hex');
}
export function hasPracticeSkip(raw:string|undefined,secret:string,binding:PracticeBinding){
 const expected=Buffer.from(signature(secret,binding),'hex');
 return claims(raw).some(item=>timingSafeEqual(Buffer.from(item,'hex'),expected));
}
export function addPracticeSkip(raw:string|undefined,secret:string,binding:PracticeBinding){
 const sig=signature(secret,binding);
 return ['v1',...claims(raw).filter(item=>item!==sig).slice(-(MAX_CLAIMS-1)),sig].join('.');
}
export function privatePracticeSkipsEnabled(env:NodeJS.ProcessEnv=process.env){
 return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='work/sai-buffer-probe-20261224'&&env.RTS_AGENT_X_PRIVATE_PILOT_ENABLED==='1'&&env.RTS_AGENT_X_NATIVE_LIVE_ENABLED==='1';
}
