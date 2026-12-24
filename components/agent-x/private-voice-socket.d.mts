import type { VoicePlaybackTransport, VoiceReply } from './voice-playback.mjs';
type SessionKey = 'introduction'|'awaken'|'see-yourself'|'see-god'|'become-first'|'become-second'|'join';
type OpenReply = VoiceReply & { mode?:'begin'|'welcome-back-and-restart'; sessionKey?:SessionKey; unlockAt?:string|null };
type TurnReply = VoiceReply & { turnId?:string };
export interface PrivateVoiceSocket extends VoicePlaybackTransport {
 open(consent:boolean):Promise<OpenReply>;
 begin():Promise<TurnReply>;
 submit(transcript:string):Promise<TurnReply>;
 resume():Promise<TurnReply>;
 close():Promise<VoiceReply>;
 complete():Promise<VoiceReply>;
 dispose():void;
}
export function createPrivateVoiceSocket(options?:{
 origin?:string;
 candidate?:'baseline'|'stone';
 connect?:(url:string)=>WebSocket;
 setTimer?:(fn:()=>void,ms:number)=>unknown;
 clearTimer?:(id:unknown)=>void;
 decode?:(base64:string)=>Uint8Array;
 onDisconnect?:()=>void;
 demoTrace?:boolean;
 timeoutMs?:number;
}):PrivateVoiceSocket;

