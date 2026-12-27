export const NATIVE_LIVE_MODEL:'gpt-live-1.1';
export const NATIVE_LIVE_DEFAULT_VOICE:'vesper';
export function createNativeLiveSession(config:{sdp:string;approvedExcerpt:string;voice?:string;knowledgeEnabled?:boolean;scriptureEnabled?:boolean},dependencies:{apiKey:string;request?:typeof fetch;authorize:()=>Promise<boolean>;reserve:()=>Promise<{settle:(result:{kind:string})=>Promise<void>}|null>;watchdog:(sessionId:string)=>Promise<boolean>}):Promise<{sessionId:string;sdp:string}>;

export function nativeLiveOffer(sdp:unknown):string;
export function nativeLiveAnswer(value:unknown):{sessionId:string;sdp:string};
export function nativeLiveConfig(config:{sdp:string;approvedExcerpt:string;voice?:string;knowledgeEnabled?:boolean;scriptureEnabled?:boolean}):{session:{instructions:string;input:Array<{type:string;role:string;content:Array<{type:string;text:string}>}>;[key:string]:unknown};transport:object};
export function configureParticipantSpeechWake<T extends ReturnType<typeof nativeLiveConfig>>(payload:T,options:{instructions:string;readyInstruction:string}):T;
