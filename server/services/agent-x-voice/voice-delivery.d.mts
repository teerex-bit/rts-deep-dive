/** A provider-neutral draft, not the actual authenticated transport API. */
export type VoiceTurnState = 'playing' | 'complete' | 'interrupted';
export type VoiceChunk = Readonly<{ turnId: string; index: number; text: string }>;
/** Ack only after the player confirms the entire verified chunk played. */
export type PlaybackAck = Readonly<{ turnId: string; index: number }>;
export type DeliveryResult = Readonly<{
  turnId: string;
  state: VoiceTurnState;
  acknowledgedChunks: number;
  deliveredText: string;
  undeliveredText: string;
}>;
export interface VoiceDelivery {
  nextChunk(): VoiceChunk | null;
  lookAhead(): VoiceChunk | null;
  hasNext(index:number): boolean;
  acknowledge(event: PlaybackAck): boolean;
  interrupt(): void;
  getResult(): DeliveryResult;
}
export function createVoiceDelivery(input: Readonly<{
  turnId: string;
  text: string;
  chunks: readonly string[];
}>): VoiceDelivery;
