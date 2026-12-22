// Provider-neutral, opt-in microphone capture. No browser speech recognition,
// network requests, persistent audio, or provider selection. A reviewed
// private runtime must explicitly attach a transcription adapter.
const preferredTypes=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'];
const release=stream=>{try{for(const track of stream?.getTracks()??[]){try{track.stop();}catch{}}}catch{}};
export function createPrivateMicrophone({
  getStream=()=>{if(!globalThis.isSecureContext)throw new Error('Secure context required');return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});},
  Recorder=globalThis.MediaRecorder,
  setTimer=(fn,ms)=>setTimeout(fn,ms),clearTimer=id=>clearTimeout(id),
  maxBytes=512000,maxDurationMs=20000,permissionTimeoutMs=30000,stopTimeoutMs=3000
}={}){
  let current=null,disposed=false;
  const state=()=>current?.phase??'idle';
  function settle(job,result){
    if(current!==job)return;
    current=null;
    for(const timer of [job.permissionTimer,job.recordTimer,job.stopTimer])if(timer!=null)clearTimer(timer);
    const recorder=job.recorder;
    if(recorder){
      recorder.ondataavailable=null;recorder.onstop=null;recorder.onerror=null;
      try{if(recorder.state!=='inactive')recorder.stop();}catch{}
    }
    release(job.stream);job.stream=null;job.chunks=[];job.resolve(result);
  }
  function cancel(kind='cancelled'){if(current)settle(current,{kind});}
  function finish(){
    const job=current;
    if(!job||job.phase!=='recording')return false;
    job.phase='stopping';clearTimer(job.recordTimer);
    job.stopTimer=setTimer(()=>settle(job,{kind:'unavailable'}),stopTimeoutMs);
    try{job.recorder.stop();}catch{settle(job,{kind:'unavailable'});}
    return true;
  }
  function start(){
    if(disposed)return Promise.resolve({kind:'closed'});
    if(current)return Promise.resolve({kind:'busy'});
    if(typeof Recorder!=='function'||typeof Recorder.isTypeSupported!=='function')return Promise.resolve({kind:'unavailable'});
    let mimeType;
    try{mimeType=preferredTypes.find(type=>Recorder.isTypeSupported(type));}catch{return Promise.resolve({kind:'unavailable'});}
    if(!mimeType)return Promise.resolve({kind:'unavailable'});
    let resolve;
    const result=new Promise(r=>{resolve=r;});
    const job={phase:'requesting',resolve,stream:null,recorder:null,chunks:[],bytes:0};
    current=job;
    job.permissionTimer=setTimer(()=>settle(job,{kind:'permission_timeout'}),permissionTimeoutMs);
    void (async()=>{
      let stream;
      try{stream=await getStream();}
      catch(error){settle(job,{kind:error?.name==='NotAllowedError'?'permission_denied':'unavailable'});return;}
      // Cancellation/disposal while the OS permission dialog was pending must
      // never leave a newly authorized microphone active.
      if(current!==job){release(stream);return;}
      job.stream=stream;clearTimer(job.permissionTimer);
      try{
        const recorder=new Recorder(stream,{mimeType,audioBitsPerSecond:24000});job.recorder=recorder;
        recorder.ondataavailable=event=>{
          if(current!==job||!['recording','stopping'].includes(job.phase))return;
          const chunk=event.data;
          if(!(chunk instanceof Blob)){settle(job,{kind:'unavailable'});return;}
          if(!chunk.size)return;
          job.bytes+=chunk.size;
          if(job.bytes>maxBytes){settle(job,{kind:'too_large'});return;}
          job.chunks.push(chunk);
        };
        recorder.onerror=()=>settle(job,{kind:'unavailable'});
        recorder.onstop=()=>{
          if(current!==job)return;
          // A device disappearing is not an intentional utterance completion.
          if(job.phase!=='stopping'){settle(job,{kind:'unavailable'});return;}
          if(!job.bytes){settle(job,{kind:'empty'});return;}
          const audio=new Blob(job.chunks,{type:recorder.mimeType||mimeType});
          settle(job,{kind:'audio',audio});
        };
        job.phase='recording';recorder.start(250);
        if(current===job)job.recordTimer=setTimer(finish,maxDurationMs);
      }catch{settle(job,{kind:'unavailable'});}
    })();
    return result;
  }
  return {start,finish,cancel:()=>cancel(),dispose:()=>{disposed=true;cancel('closed');},state};
}
