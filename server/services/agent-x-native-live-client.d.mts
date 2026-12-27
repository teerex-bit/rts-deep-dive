type NativeEvent={type:'session.started'|'session.closed'|'session.unconfirmed'|'error';reason?:string}|{type:'session.input_transcript.delta'|'session.output_transcript.delta';delta:string;startMs?:number;endMs?:number}|{type:'session.delegation.created';delegationId:string};
export function openNativeLive(input:{peer:RTCPeerConnection;stream:MediaStream;audio:HTMLAudioElement;exchange:(sdp:string|undefined)=>Promise<{sdp:string}>;onEvent?:(event:NativeEvent)=>void;onStage?:(stage:string)=>void;onMedia?:(status:string)=>void;deadlineMs?:number}):Promise<{close:()=>void;readonly ready:boolean}>;
export function nativeLiveDiagnostic(stage:string,error:unknown):string;
export function nativeLiveMediaCounters(reports:RTCStatsReport):{sent:number|null;received:number|null;micEnergy:number|null};

