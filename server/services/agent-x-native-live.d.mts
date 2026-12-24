export const NATIVE_LIVE_MODEL:'gpt-live-1.1';
export const NATIVE_LIVE_DEFAULT_VOICE:'vesper';
export function createNativeLiveSession(config:{sdp:string;approvedExcerpt:string;voice?:string;knowledgeEnabled?:boolean},dependencies:{apiKey:string;request?:typeof fetch;authorize:()=>Promise<boolean>;reserve:()=>Promise<{settle:(result:{kind:string})=>Promise<void>}|null>;watchdog:(sessionId:string)=>Promise<boolean>}):Promise<{sessionId:string;sdp:string}>;
