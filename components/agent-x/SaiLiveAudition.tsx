'use client';
import {useEffect,useRef,useState} from 'react';
import styles from './AgentXVoiceScreen.module.css';

type Run={socket?:WebSocket;context?:AudioContext;stream?:MediaStream;worklet?:AudioWorkletNode;input?:MediaStreamAudioSourceNode;silent?:GainNode;timer?:ReturnType<typeof setTimeout>;nodes:Set<AudioBufferSourceNode>;cursor:number;ready:boolean;stopped:boolean;caption:string;lastCaptionEnd:number;callerEnd:number};
type Status='idle'|'opening'|'live'|'ended';
const reasons:Record<string,string>={budget_blocked:'The private test allowance is exhausted.',authentication_required:'Sign in again to use the private test.',provider_error:'GPT-Live could not start or encountered a provider error.',provider_closed:'The live provider disconnected.',audio_overflow:'The audio connection could not keep up.',time_limit:'The two-minute voice test has ended.',test_limit:'The private voice test reached its limit.',ended:'Voice test ended.',connection_lost:'The connection ended.'};
export function SaiLiveAudition(){
  const current=useRef<Run|null>(null);
  const [status,setStatus]=useState<Status>('idle');
  const [speaking,setSpeaking]=useState(false);
  const [paragraph,setParagraph]=useState('');
  const [notice,setNotice]=useState('');
  const [sample,setSample]=useState<'none'|'requested'|'matched'>('none');

  function release(r:Run){
    r.stopped=true;r.ready=false;
    if(r.timer)clearTimeout(r.timer);
    try{r.worklet?.port.close();r.worklet?.disconnect();r.input?.disconnect();r.silent?.disconnect();}catch{}
    r.stream?.getTracks().forEach(t=>t.stop());
    for(const node of r.nodes){try{node.stop();node.disconnect();}catch{}}
    r.nodes.clear();
    if(r.socket?.readyState===WebSocket.OPEN){try{r.socket.send('end');}catch{}}
    try{r.socket?.close();}catch{}
    void r.context?.close().catch(()=>{});
  }
  function finish(r:Run,reason:string){
    if(current.current!==r)return;
    current.current=null;release(r);setSpeaking(false);setStatus('ended');setNotice(reasons[reason]??reason);
  }
  useEffect(()=>()=>{
    const r=current.current;current.current=null;if(r)release(r);
  },[]);
  function audio(r:Run,bytes:ArrayBuffer){
    const ctx=r.context;
    if(!ctx||!r.ready||r.stopped||bytes.byteLength<2||bytes.byteLength%2)return;
    const samples=new DataView(bytes),buff=ctx.createBuffer(1,bytes.byteLength/2,24000);
    const output=buff.getChannelData(0);
    for(let i=0;i<output.length;i++)output[i]=samples.getInt16(i*2,true)/32768;
    // Primary Live audio arrives continuously; keep a small jitter allowance
    // and stop rather than allowing a long stale speech queue.
    const at=Math.max(ctx.currentTime+.045,r.cursor);
    if(at-ctx.currentTime>2){finish(r,'audio_overflow');return;}
    const node=ctx.createBufferSource();node.buffer=buff;node.connect(ctx.destination);
    r.nodes.add(node);r.cursor=at+buff.duration;
    node.onended=()=>{r.nodes.delete(node);try{node.disconnect();}catch{}if(current.current===r&&r.nodes.size===0)setSpeaking(false);};
    node.start(at);setSpeaking(true);
  }
  async function begin(){
    if(current.current)return;
    const r:Run={nodes:new Set(),cursor:0,ready:false,stopped:false,caption:'',lastCaptionEnd:0,callerEnd:0};
    current.current=r;setStatus('opening');setNotice('');setParagraph('');setSample('none');
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext)throw Error('Open this private test in Chrome with microphone access.');
      try{r.context=new AudioContext({sampleRate:24000});}catch{r.context=new AudioContext();}
      await r.context.resume();
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      if(current.current!==r){stream.getTracks().forEach(t=>t.stop());return;}
      r.stream=stream;
      if(!r.context.audioWorklet)throw Error('This browser does not support live audio capture. Open in Chrome.');
      await r.context.audioWorklet.addModule('/sai-live-mic.js');
      if(current.current!==r)return;
      const worklet=new AudioWorkletNode(r.context,'sai-live-mic',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      r.worklet=worklet;r.input=r.context.createMediaStreamSource(stream);r.silent=r.context.createGain();r.silent.gain.value=0;
      r.input.connect(worklet);worklet.connect(r.silent);r.silent.connect(r.context.destination);
      const url=new URL('/api/agent-x/private/live',window.location.origin);url.protocol='wss:';
      const socket=new WebSocket(url);r.socket=socket;socket.binaryType='arraybuffer';
      const isCurrent=()=>current.current===r&&!r.stopped;
      worklet.port.onmessage=e=>{
        if(!isCurrent()||!r.ready||socket.readyState!==WebSocket.OPEN)return;
        if(socket.bufferedAmount>96000){finish(r,'audio_overflow');return;}
        if(e.data instanceof ArrayBuffer)socket.send(e.data);
      };
      socket.onopen=()=>{if(isCurrent())socket.send('begin');};
      socket.onerror=()=>{if(isCurrent())finish(r,'connection_lost');};
      socket.onclose=()=>{if(isCurrent())finish(r,'connection_lost');};
      socket.onmessage=e=>{
        if(!isCurrent())return;
        if(e.data instanceof ArrayBuffer){audio(r,e.data);return;}
        let message;try{message=JSON.parse(e.data);}catch{return;}
        if(message.type==='ready'){
          r.ready=true;setStatus('live');clearTimeout(r.timer);
          r.timer=setTimeout(()=>finish(r,'time_limit'),Math.min(125000,Number(message.durationMs)+5000));
        }else if(message.type==='ended'){finish(r,String(message.reason));}
        else if(message.type==='caller'){r.callerEnd=Number(message.endMs)||0;}
        else if(message.type==='caption'&&typeof message.text==='string'){
          const start=Number(message.startMs)||0,end=Number(message.endMs)||0;
          // Keep one readable current passage instead of a scrolling log.
          if((r.callerEnd>r.lastCaptionEnd&&start-r.lastCaptionEnd>700)||r.caption.length>620)r.caption='';
          r.caption+=message.text;r.lastCaptionEnd=end;
          setParagraph(r.caption.trim());
        }else if(message.type==='sample_requested'){setSample('requested');}
        else if(message.type==='sample_match'){setSample('matched');}
      };
      r.timer=setTimeout(()=>finish(r,'The live voice did not connect. Please try once more.'),30000);
    }catch(error){
      if(current.current!==r)return;
      finish(r,error instanceof Error&&error.name==='NotAllowedError'?'Microphone permission was denied. Open in Chrome and allow microphone access.':error instanceof Error?error.message:'Live audio is unavailable.');
    }
  }
  const active=status==='opening'||status==='live';
  return <section className={styles.screen}>
    <header><h1>SAI – RTS Formation Guide</h1><p>Private GPT-Live voice test</p></header>
    {!active&&<p>Listen to SAI's British voice and speak naturally, including while SAI is talking. This two-minute audition is for voice and interruptions only; it does not teach or advance the fixed curriculum. The microphone is sent to the live AI only while the test is active.</p>}
    {status==='live'&&<div className={styles.stage}><div className={styles.indicator} data-speaking={speaking?'true':'false'} aria-hidden="true"/><p role="status" className={styles.status}>{speaking?'SAI speaking':'SAI listening'}</p><p className={styles.paragraph} aria-label="Current spoken passage">{paragraph}</p></div>}
    {status==='opening'&&<p role="status">Connecting live voice…</p>}
    {notice&&<p role="status">{notice}</p>}
    {status==='live'&&<><p className={styles.fallback}>Say “hold on” at any time. Ask “read the fixed test passage” to test a backend-supplied passage.</p>
      {sample==='requested'&&<p role="status">Checking the live transcript for the fixed test passage…</p>}
      {sample==='matched'&&<p role="status">The fixed passage appears in the live transcript. This is not independent audio verification.</p>}</>}
    <div className={styles.actions}>
      {!active?<button className="button" onClick={()=>void begin()}>{status==='ended'?'Start another voice test':'Begin live voice test'}</button>:<button type="button" onClick={()=>{if(current.current)finish(current.current,'ended');}}>End voice test</button>}
    </div>
  </section>;
}
