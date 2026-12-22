export type PrivateHandsFree = {start():Promise<boolean>;enable():void;dispose():void};
export function createPrivateHandsFree(options:{onStart:()=>boolean;onAudio:(audio:Blob)=>void;onUnavailable:()=>void}):PrivateHandsFree;
export function createUtteranceSegmenter(options:{onStart:()=>boolean;onAudio:(audio:Blob)=>void;minRms?:number}):{push(frame:ArrayBuffer):void;setEnabled(value:boolean):void};
