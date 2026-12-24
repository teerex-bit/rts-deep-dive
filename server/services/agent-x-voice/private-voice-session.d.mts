import type { PlaybackAck, DeliveryResult } from './voice-delivery.mjs';
export type Binding = Readonly<{actorId:string;revision:number;handle:string}>;
export type GuideInput =
  | Readonly<{kind:'opening';inputId:string}>
  | Readonly<{kind:'participant';inputId:string;transcript:string}>
  | Readonly<{kind:'resume';inputId:string}>;
export type PilotFailure = 'disabled'|'consent_required'|'authentication_required'|'unavailable'
  |'busy'|'no_turn'|'pending_delivery'|'duplicate'|'context_limit'|'invalid_message'
  |'opening_not_available'|'stale_chunk'|'budget_blocked'|'accounting_error'|'voice_unavailable'
  |'invalid_ack'|'interrupt_pending'|'provider_error'|'incomplete'|'refusal'|'timeout'|'restart_required';
export type GuideAdapter = Readonly<{
  prepare(binding:Binding,input:GuideInput):Promise<{kind:'prepared';turnId:string;text:string;chunks:readonly string[]}|{kind:PilotFailure}>;
  commitDelivery(binding:Binding,delivery:Omit<DeliveryResult,'acknowledgedChunks'>):Promise<void>;
}>;
export type RenderUsage = Readonly<Record<string,number>>;
export interface VoiceDependencies {
  enabled:boolean;deployment:string;
  authorize(handle:string):Promise<Omit<Binding,'handle'>|null>;
  guide:GuideAdapter;
  budget:{
    reserve(binding:Binding,request:{turnId:string;index:number;inputCharacters:number}):
      Promise<{settle(result:{kind:string;usage:RenderUsage|null}):Promise<void>}|null>;
  };
  renderer:{
    diagnosticUntil?:number;
    render(text:string):Promise<{kind:'success';verified:boolean;diagnostic?:boolean;transcript:string;bytes:Uint8Array;usage?:RenderUsage|null}|{kind:'provider_error';usage?:RenderUsage|null;retryable?:boolean;splitWavRetry?:boolean}>;
  };
  /** Server-bound, independently verified prepared audio; never client supplied. */
  preparedAudio?:(text:string)=>Promise<{kind:'success';verified:true;diagnostic?:false;transcript:string;bytes:Uint8Array}|null>;
  maxClipBytes?:number;
}
export type Failure={kind:PilotFailure};
export type VoiceResult = Failure | {kind:'ready';turnId:string} | {kind:'audio';turnId:string;index:number;text:string;hasNext:boolean;bytes:Uint8Array} |
  {kind:'delivered'|'acknowledged'|'interrupted'|'closed'};
export interface VoiceSession {
  kind:'ready';
  begin(inputId:string):Promise<VoiceResult>;
  submit(input:{inputId:string;transcript:string}):Promise<VoiceResult>;
  resume(inputId:string):Promise<VoiceResult>;
  render(input:PlaybackAck):Promise<VoiceResult>;
  acknowledge(input:PlaybackAck):Promise<VoiceResult>;
  interrupt():Promise<VoiceResult>;
  close():Promise<VoiceResult>;
}
/** Draft: actual server route must derive enablement from trusted environment, never client input. */
export function openPrivateVoiceSession(input:{handle:string;consent:boolean},deps:VoiceDependencies):Promise<VoiceSession|Failure>;

