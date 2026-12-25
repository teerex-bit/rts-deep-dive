export const FOUNDER_INTENT:string;
export function founderIdentity(verifiedId:unknown,user:{id:string;email:string|null}|null|undefined,configuredEmail:unknown):boolean;
export function validFounderIntent(value:unknown):boolean;
export function validFounderHash(value:unknown):boolean;
export function verifyFounderPasscode(value:unknown,configuredHash:unknown):boolean;
export function founderGrantHash(token:unknown):string|null;
export function createFounderHash(value:unknown):string;
export function verifyFounderEnrollment(token:unknown,value:unknown,now?:number):boolean;

export function founderSessionKey(secret:string,actor:string,sessionId:string):string;
export function founderSessionMarker(key:unknown,recordingId:unknown):string|null;
export function founderSessionMatches(marker:string|null,state:{active:boolean;grant_hash:string|null}|null,recordingLive:boolean):boolean;
export function founderSessionGrantMatches(marker:string|null,state:{active:boolean;grant_hash:string|null}|null,recordingLive:boolean,token:unknown):boolean;
