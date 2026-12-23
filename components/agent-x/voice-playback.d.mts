export type Clip = {kind:'audio';turnId:string;index:number;text:string;hasNext?:boolean;bytes:Uint8Array};
export type VoiceReply = {kind:string;completionReady?:boolean};
export interface VoicePlaybackTransport {
  render(input:{turnId:string;index:number}):Promise<Clip|VoiceReply>;
  acknowledge(input:{turnId:string;index:number}):Promise<VoiceReply>;
  interrupt():Promise<VoiceReply>;
}
export function createBrowserVoicePlayback(options:{
  transport:VoicePlaybackTransport;
  onFrame?:(frame:{text:string;speaking:boolean})=>void;
  onRecordedClip?:(event:{clip:Clip;outcome:'ended'|'stopped'|'failed';playedSeconds:number})=>void;
  createAudio?:()=>HTMLAudioElement;
  createURL?:(bytes:Uint8Array)=>string;
  revokeURL?:(url:string)=>void;
}):{playTurn(turnId:string):Promise<VoiceReply>;interrupt():Promise<VoiceReply>};
