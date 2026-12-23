export const STONE_MAX_MS:number;
export const TEST_UNTIL:number;
export const PARTICIPANT:string;
export function eligible():boolean;
export function blocks(paragraphs:readonly string[]):string[][];
export function streamStoneTurn(text:string,options:{connect:()=>unknown;onAudio:(pcm:Buffer)=>void;signal?:AbortSignal;timeoutMs?:number;quietMs?:number}):Promise<{bytes:number;usage:unknown}>;
