// Browser-side, dependency-injected WebRTC transport for the native SAI proof.
// The application session endpoint must be authenticated and reserve its
// maximum paid lifetime before returning a peer answer.
export async function openNativeLive({peer,stream,audio,exchange,onEvent=()=>{},setTimer=setTimeout,clearTimer=clearTimeout,deadlineMs=60000}){
  if(!peer||!stream||!audio||typeof exchange!=='function')throw Error('Missing browser audio transport');
  let ended=false,ready=false,closing=false,confirmed=false,timer,drain,channel;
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
    if(ready&&channel?.readyState==='open'){
      try{channel.send(JSON.stringify({type:'session.close'}));drain=setTimer(cleanup,3000);return;}catch{}
    }
    cleanup();
  };
  try{
    for(const track of stream.getAudioTracks())peer.addTrack(track,stream);
    peer.addEventListener('track',event=>{if(!ended&&event.streams[0])audio.srcObject=event.streams[0]});
    channel=peer.createDataChannel('oai-events');
    channel.addEventListener('message',({data})=>{
      if(ended)return;
      let e;try{e=JSON.parse(data)}catch{return;}
      if(e.type==='session.started')ready=true;
      // Expose only status and transcripts, not echoed startup instructions.
      if(e.type==='session.started')onEvent({type:e.type});
      else if(e.type==='session.closed'){confirmed=true;onEvent({type:e.type,reason:e.reason});cleanup();}
      else if(e.type==='session.input_transcript.delta'||e.type==='session.output_transcript.delta'){
        if(typeof e.delta==='string')onEvent({type:e.type,delta:e.delta});
      }else if(e.type==='error'){confirmed=true;onEvent({type:'error'});cleanup();}
    });
    channel.addEventListener('close',cleanup);
    peer.addEventListener('connectionstatechange',()=>{if(['failed','closed'].includes(peer.connectionState))cleanup()});
    await peer.setLocalDescription(await peer.createOffer());
    if(peer.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
      const onState=()=>{if(peer.iceGatheringState==='complete'){clearTimer(wait);peer.removeEventListener('icegatheringstatechange',onState);resolve()}};
      const wait=setTimer(()=>{peer.removeEventListener('icegatheringstatechange',onState);reject(Error('WebRTC ICE timed out'))},10000);
      peer.addEventListener('icegatheringstatechange',onState);onState();
    });
    if(ended)throw Error('WebRTC connection closed');
    const answer=await exchange(peer.localDescription?.sdp);
    if(ended||typeof answer?.sdp!=='string')throw Error('WebRTC answer unavailable');
    await peer.setRemoteDescription({type:'answer',sdp:answer.sdp});
    // The HTTP API started the Live session; do not send session.start.
    timer=setTimer(close,deadlineMs);
    return {close,get ready(){return ready&&!ended}};
  }catch(error){cleanup();throw error;}
}

