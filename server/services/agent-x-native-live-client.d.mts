type StartupGate={readonly ready:boolean;attach:(stream:MediaStream)=>void;release:()=>void};
export function createNativeLiveStartupGate():StartupGate;
type NativeEvent={type:'session.startup_output'|'session.startup_input';startMs?:number;endMs?:number}|{type:'session.transport_ready'|'session.resumed'|'session.started'|'session.closed'|'session.unconfirmed'|'error';reason?:string}|{type:'session.input_transcript.delta'|'session.output_transcript.delta';delta:string;startMs?:number;endMs?:number}|{type:'session.delegation.created';delegationId:string};
export function openNativeLive(input:{peer:RTCPeerConnection;stream:MediaStream;audio:HTMLAudioElement;outputGate?:StartupGate;speechWake?:boolean;exchange:(sdp:string|undefined)=>Promise<{sdp:string}>;onEvent?:(event:NativeEvent)=>void;onStage?:(stage:string)=>void;onMedia?:(status:string)=>void;deadlineMs?:number}):Promise<{close:()=>void;readonly ready:boolean}>;
export function nativeLiveDiagnostic(stage:string,error:unknown):string;
export function nativeLiveMediaCounters(reports:RTCStatsReport):{sent:number|null;received:number|null;micEnergy:number|null};


export function createParticipantOpening(options?:{now?:()=>number}):{greetingFinished():void;participantHeard():void;check():boolean};

export const PARTICIPANT_OPENING_COPY:Readonly<{greeting:string;followup:string}>;
export function loadParticipantOpening(options:{fetcher?:typeof fetch;decode:(data:ArrayBuffer)=>Promise<AudioBuffer>}):Promise<{greeting:AudioBuffer;followup:AudioBuffer}>;
