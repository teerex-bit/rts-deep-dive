// Private Stone pilot only. Participant microphone audio stays in this browser
// until a bounded utterance goes to the existing authenticated transcription
// route. No microphone frames, participant text, or delegation go to Stone.
const RATE=24000, FRAME=960, MAX=350, PRE=6, ONSET=3, TAIL=18;
function wav(frames){
  const samples=frames.length*FRAME;
  const count=Math.floor(samples*16000/RATE);
  const buffer=new ArrayBuffer(44+count*2),v=new DataView(buffer);
  const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);str(8,'WAVE');
  str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  str(36,'data');v.setUint32(40,count*2,true);
  const sample=i=>frames[Math.floor(i/FRAME)][i%FRAME];
  for(let n=0;n<count;n++){
    const at=n*RATE/16000,lo=Math.floor(at),hi=Math.min(lo+1,samples-1);
    v.setInt16(44+2*n,Math.round(sample(lo)+(sample(hi)-sample(lo))*(at-lo)),true);
  }
  return new Blob([buffer],{type:'audio/wav'});
}
// A deliberately simple private device-test candidate: energy detection is
// not semantic VAD. Test echo, background speech, and brief backchannels on
// real devices before calling this natural hands-free behavior.
export function createUtteranceSegmenter({onStart,onAudio,minRms=500}){
  let pre=[],frames=null,onset=0,tail=0,enabled=false;
  function clear(){pre=[];frames=null;onset=0;tail=0;}
  function setEnabled(value){enabled=value===true;clear();}
  function push(buffer){
    if(!enabled||!(buffer instanceof ArrayBuffer)||buffer.byteLength!==FRAME*2)return;
    const frame=new Int16Array(buffer);
    let power=0;for(const x of frame)power+=x*x;
    const voiced=Math.sqrt(power/FRAME)>=minRms;
    if(!frames){
      pre.push(frame);if(pre.length>PRE)pre.shift();
      onset=voiced?onset+1:0;
      if(onset<ONSET)return;
      frames=pre;pre=[];tail=0;
      if(onStart()!==true){clear();return;}
      return;
    }
    frames.push(frame);tail=voiced?0:tail+1;
    if(tail<TAIL&&frames.length<MAX)return;
    const audio=wav(frames);enabled=false;clear();onAudio(audio);
  }
  return {push,setEnabled};
}
export function createPrivateHandsFree({onStart,onAudio,onUnavailable,
  getStream=()=>navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}),
  contextFactory=()=>new AudioContext(), nodeFactory=ctx=>new AudioWorkletNode(ctx,'sai-live-mic',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]})
}){
  const segmenter=createUtteranceSegmenter({onStart,onAudio});
  let ctx,stream,node,input,silent,disposed=false,started=false;
  const stopStream=s=>{try{s?.getTracks().forEach(t=>t.stop());}catch{}};
  function dispose(){
    if(disposed)return;disposed=true;segmenter.setEnabled(false);
    try{node?.port.close();node?.disconnect();input?.disconnect();silent?.disconnect();}catch{}
    stopStream(stream);if(ctx)void ctx.close().catch(()=>{});
  }
  async function start(){
    if(disposed||started)return false;started=true;
    try{
      ctx=contextFactory();await ctx.resume();if(disposed)return false;
      const acquired=await getStream();if(disposed){stopStream(acquired);return false;}stream=acquired;
      if(!ctx.audioWorklet)throw Error('Audio worklet unavailable');
      await ctx.audioWorklet.addModule('/sai-live-mic.js');if(disposed)return false;
      node=nodeFactory(ctx);input=ctx.createMediaStreamSource(stream);silent=ctx.createGain();silent.gain.value=0;
      node.port.onmessage=e=>{if(!disposed)segmenter.push(e.data);};
      stream.getTracks().forEach(t=>t.addEventListener('ended',()=>{if(!disposed){dispose();onUnavailable();}},{once:true}));
      input.connect(node);node.connect(silent);silent.connect(ctx.destination);
      segmenter.setEnabled(true);return true;
    }catch{if(!disposed){dispose();onUnavailable();}return false;}
  }
  return {start,enable:()=>{if(!disposed)segmenter.setEnabled(true);},dispose};
}
