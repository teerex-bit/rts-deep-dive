export type MicrophoneResult = {kind:'audio';audio:Blob}|{kind:'closed'|'busy'|'unavailable'|'permission_timeout'|'permission_denied'|'cancelled'|'too_large'|'empty'};
export interface PrivateMicrophone {
 start():Promise<MicrophoneResult>;
 finish():boolean;
 cancel():void;
 dispose():void;
 state(): 'idle'|'requesting'|'recording'|'stopping';
}
export function createPrivateMicrophone(options?:{maxDurationMs?:number}):PrivateMicrophone;
