export const STONE_MODEL:'gpt-live-1.1';
export const STONE_VOICE:'stone';
export const STONE_STYLE:string;
export type LiveGuideVoice='gleam'|'vesper'|'stone'|'meridian'|'halo'|'willow';
export const LIVE_GUIDE_VOICES:readonly LiveGuideVoice[];
export function configuredLiveGuideVoice(raw?:string):LiveGuideVoice;
export function stoneSession(voice?:LiveGuideVoice):Record<string,unknown>;
export function pcmWav(parts:Uint8Array[]):Uint8Array;
export function captureStoneSpeech(text:string,options:{connect:()=>unknown;match:(expected:string,heard:string)=>boolean;timeoutMs?:number;tailMs?:number;mismatchTailMs?:number;voice?:LiveGuideVoice}):Promise<Uint8Array>;
