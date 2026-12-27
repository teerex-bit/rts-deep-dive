// Browser-side, dependency-injected WebRTC transport for the native SAI proof.
// The application session endpoint must be authenticated and reserve its
// maximum paid lifetime before returning a peer answer.
// Disable incoming audio at the track, not the speaker element: the same
// track also feeds the recording graph. A participant's separate Mute
// setting on the player is not touched.
export function createNativeLiveStartupGate(){
  let ready=false;const tracks=new Set();
  return {get ready(){return ready},attach(stream){
    for(const track of stream.getAudioTracks()){tracks.add(track);if(!ready)track.enabled=false;}
  },release(){if(ready)return;ready=true;for(const track of tracks)track.enabled=true;tracks.clear();}};
}
export async function openNativeLive({peer,stream,audio,exchange,outputGate,speechWake=false,onEvent=()=>{},onStage=()=>{},onMedia=()=>{},makeStream=track=>new MediaStream([track]),setTimer=setTimeout,clearTimer=clearTimeout,deadlineMs=60000}){
  if(!peer||!stream||!audio||typeof exchange!=='function')throw Error('Missing browser audio transport');
  let ended=false,ready=false,closing=false,confirmed=false,timer,drain,channel,answerApplied=false;
  const transportReady=()=>{if(speechWake&&!ended&&!ready&&answerApplied&&channel?.readyState==='open'){ready=true;onEvent({type:'session.transport_ready'});}};
  const cleanup=()=>{
    if(ended)return;ended=true;clearTimer(timer);clearTimer(drain);
    if(!confirmed)onEvent({type:'session.unconfirmed'});
    for(const t of stream.getTracks())t.stop();
    try{channel?.close()}catch{}
    try{peer.close()}catch{}
    audio.srcObject=null;
  };
  const close=()=>{
    if(ended||closing)return;closing=true;
    if(!speechWake&&ready&&channel?.readyState==='open'){
      try{channel.send(JSON.stringify({type:'session.close'}));drain=setTimer(cleanup,3000);return;}catch{}
    }
    cleanup();
  };
  try{
    onStage("peer setup");
    for(const track of stream.getAudioTracks())peer.addTrack(track,stream);
    peer.addEventListener('track',event=>{
      if(ended||event.track?.kind==='video')return;
      const incoming=event.track?makeStream(event.track):event.streams?.[0];
      if(!incoming)return;
      outputGate?.attach(incoming);
      audio.srcObject=incoming;
      onMedia('Remote audio track received');
      if(typeof audio.play==='function')Promise.resolve().then(()=>audio.play()).then(()=>{
        if(!ended)onMedia('Remote audio playback started');
      }).catch(()=>{if(!ended)onMedia('Playback blocked. Tap Play in the audio controls.');});
    });
    channel=peer.createDataChannel('oai-events');
    channel.addEventListener('open',transportReady);
    channel.addEventListener('message',({data})=>{
      if(ended)return;
      let e;try{e=JSON.parse(data)}catch{return;}
      if(e.type==='session.started'&&!speechWake)ready=true;
      // Expose only status and transcripts, not echoed startup instructions.
      if(e.type==='session.started'&&!speechWake)onEvent({type:e.type});
      else if(e.type==='session.resumed'&&speechWake){onEvent({type:e.type});}
      else if(e.type==='session.closed'){confirmed=true;onEvent({type:e.type,reason:e.reason});cleanup();}
      else if(e.type==='session.input_transcript.delta'||e.type==='session.output_transcript.delta'){
        if(typeof e.delta==='string'){
          const timing=Number.isSafeInteger(e.start_ms)&&Number.isSafeInteger(e.end_ms)&&e.start_ms>=0&&e.end_ms>=e.start_ms?{startMs:e.start_ms,endMs:e.end_ms}:{};
          // A wake-status event is advisory: the provider may deliver
          // the first timed input transcript before it, or omit it on
          // the browser channel. Only actual enabled microphone capture
          // and nonempty timed input after transport readiness can open
          // the initial remote output gate. Never open on wake alone,
          // while a fixed app clip has the microphone disabled, or on
          // an untimed transcript that cannot prove ordered delivery.
          if(speechWake&&ready&&!outputGate?.ready&&e.type==='session.input_transcript.delta'&&e.delta.trim()&&
              Number.isSafeInteger(timing.startMs)&&timing.endMs>timing.startMs&&
              stream.getAudioTracks().some(track=>track.enabled===true&&track.readyState!=='ended'))outputGate?.release();
          if(outputGate&&!outputGate.ready){
            if(e.delta.trim())onEvent({type:e.type==='session.output_transcript.delta'?'session.startup_output':'session.startup_input',...timing});
            return;
          }
          onEvent({type:e.type,delta:e.delta,...timing});
        }
      }else if(e.type==='session.delegation.created'&&e.delegation?.target==='client'&&typeof e.delegation.id==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(e.delegation.id)){
        onEvent({type:e.type,delegationId:e.delegation.id});
      }else if(e.type==='error'){confirmed=true;onEvent({type:'error'});cleanup();}
    });
    channel.addEventListener('close',cleanup);
    peer.addEventListener('connectionstatechange',()=>{if(['failed','closed'].includes(peer.connectionState))cleanup()});
    onStage("local SDP offer");
    await peer.setLocalDescription(await peer.createOffer());
    onStage("ICE gathering");
    if(peer.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
      const onState=()=>{if(peer.iceGatheringState==='complete'){clearTimer(wait);peer.removeEventListener('icegatheringstatechange',onState);resolve()}};
      const wait=setTimer(()=>{peer.removeEventListener('icegatheringstatechange',onState);reject(Error('WebRTC ICE timed out'))},10000);
      peer.addEventListener('icegatheringstatechange',onState);onState();
    });
    if(ended)throw Error('WebRTC connection closed');
    onStage("private session request");
    const answer=await exchange(peer.localDescription?.sdp);
    if(ended||typeof answer?.sdp!=='string')throw Error('WebRTC answer unavailable');
    onStage("remote SDP answer");
    await peer.setRemoteDescription({type:'answer',sdp:answer.sdp});
    answerApplied=true;transportReady();
    // The HTTP API started the Live session; do not send session.start.
    timer=setTimer(close,deadlineMs);
    return {close,get ready(){return ready&&!ended}};
  }catch(error){cleanup();throw error;}
}


// Only fixed diagnostics reach the operator; never display arbitrary exception text.
export function nativeLiveDiagnostic(stage,error){
 const types={NotAllowedError:"microphone permission denied",NotFoundError:"no microphone available",NotReadableError:"microphone unavailable or in use",OverconstrainedError:"microphone constraints unsupported",SecurityError:"browser security restriction",AbortError:"operation aborted",TypeError:"browser or network operation failed",InvalidStateError:"invalid WebRTC state",OperationError:"WebRTC operation failed"};
 const names=Object.hasOwn(types,error?.name)?types[error.name]:null;
 const reasons={disabled:"native route disabled",forbidden:"private origin rejected",authentication_required:"operator authentication required",invalid_offer:"audio SDP offer rejected",source_unavailable:"approved excerpt unavailable",unavailable:"server could not establish Live session"};
 const safeKind=Object.hasOwn(reasons,error?.kind)?reasons[error.kind]:null;
 const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?" (HTTP "+error.status+")":"";
 return stage+": "+(safeKind||names||(stage==="ICE gathering"?"ICE gathering did not complete":"operation failed"))+status+".";
}

// Read numeric WebRTC media counters only. No audio, transcript, IP, or identifiers.
export function nativeLiveMediaCounters(reports){
 const counters={sent:null,received:null,micEnergy:null};
 for(const report of reports.values()){
  if((report.kind??report.mediaType)!=='audio')continue;
  if(report.type==='outbound-rtp'&&Number.isFinite(report.packetsSent))counters.sent=(counters.sent??0)+report.packetsSent;
  if(report.type==='inbound-rtp'&&Number.isFinite(report.packetsReceived))counters.received=(counters.received??0)+report.packetsReceived;
  if(report.type==='media-source'&&Number.isFinite(report.totalAudioEnergy))counters.micEnergy=(counters.micEnergy??0)+report.totalAudioEnergy;
 }
 return counters;
}



// One deterministic follow-up after the approved opening has completed;
// participant speech cancels rather than being treated as assent.
export function createParticipantOpening({now=()=>performance.now()}={}){
 let deadline=null,heard=false,prompted=false;
 return {greetingFinished(){if(deadline===null&&!heard)deadline=now()+5000;},
  participantHeard(){heard=true;},
  check(){if(heard||prompted||deadline===null||now()<deadline)return false;prompted=true;return true;}};
}


// These fixed, reviewed voice assets must exist and decode before opening a
// paid participant session. No browser voice or runtime model can substitute.
export const PARTICIPANT_OPENING_COPY=Object.freeze({
 greeting:"Hi, I'm Sai, your AI formation guide. I'm getting things ready. Let me know when you're ready.",
 followup:"I'm ready. Are you ready?"
});
export async function loadParticipantOpening({fetcher=fetch,decode}){
 if(typeof decode!=='function')throw Error('Opening decoder unavailable');
 const load=async name=>{
  const response=await fetcher('/sai/startup/'+name+'.mp3',{cache:'no-store',credentials:'same-origin'});
  if(!response.ok)throw Error('Approved SAI opening audio unavailable');
  const data=await response.arrayBuffer();
  if(!data.byteLength||data.byteLength>512000)throw Error('Approved SAI opening audio invalid');
  const buffer=await decode(data);
  if(!buffer||!Number.isFinite(buffer.duration)||buffer.duration<0.4||buffer.duration>20)throw Error('Approved SAI opening audio invalid');
  return buffer;
 };
 const [greeting,followup]=await Promise.all([load('greeting'),load('followup')]);
 return {greeting,followup};
}
