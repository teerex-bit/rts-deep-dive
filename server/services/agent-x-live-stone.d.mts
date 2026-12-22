export const STONE_MODEL:'gpt-live-1.1';
export const STONE_VOICE:'stone';
export const STONE_STYLE:string;
export function stoneSession(text:string):Record<string,unknown>;
export function pcmWav(parts:Uint8Array[]):Uint8Array;
export function captureStoneSpeech(text:string,options:{connect:()=>unknown;match:(expected:string,heard:string)=>boolean;timeoutMs?:number;tailMs?:number}):Promise<Uint8Array>;
