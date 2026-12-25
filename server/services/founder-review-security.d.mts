export const FOUNDER_INTENT:string;
export function founderIdentity(verifiedId:unknown,user:{id:string;email:string|null}|null|undefined,configuredEmail:unknown):boolean;
export function validFounderIntent(value:unknown):boolean;
export function validFounderHash(value:unknown):boolean;
export function verifyFounderPasscode(value:unknown,configuredHash:unknown):boolean;
export function founderGrantHash(token:unknown):string|null;
