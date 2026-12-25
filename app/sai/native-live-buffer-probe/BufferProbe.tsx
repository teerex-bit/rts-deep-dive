'use client';
import {useEffect,useRef,useState} from 'react';
import {openNativeLive,nativeLiveMediaCounters,nativeLiveDiagnostic} from '../../../server/services/agent-x-native-live-client.mjs';
type Handle={close:()=>void;readonly ready:boolean};
const endpoint='/api/agent-x/private/native-live-buffer-probe';
const MAX_SECONDS=1800;
export function BufferProbe({trustedOrigin}:{trustedOrigin:string}){
 const audio=useRef<HTMLAudioElement>(null),handle=useRef<Handle|null>(null),peer=useRef<RTCPeerConnection|null>(null),mic=useRef<MediaStream|null>(null),ctx=useRef<AudioContext|null>(null),rec=useRef<MediaRecorder|null>(null);
 const token=useRef(''),startTime=useRef(0),timer=useRef<number|null>(null),parts=useRef<Blob[]>([]),entries=useRef<{seconds:number;kind:string;detail:unknown}[]>([]),remote=useRef(false),closed=useRef(false),closing=useRef(false),mounted=useRef(true);
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('Ready'),[logs,setLogs]=useState<string[]>([]),[elapsed,setElapsed]=useState(0),[recording,setRecording]=useState(''),[transcript,setTranscript]=useState(''),[ready,setReady]=useState(false);
 const at=()=>startTime.current?Math.max(0,Math.floor((performance.now()-startTime.current)/1000)):0;
 function log(kind:string,detail:unknown){entries.current.push({seconds:at(),kind,detail});if(mounted.current)setLogs(x=>[...x,at()+'s — '+kind+': '+(typeof detail==='string'?detail:JSON.stringify(detail))]);}
 function stopTimer(){if(timer.current!==null){window.clearInterval(timer.current);timer.current=null}}
 function finish(reason:string){
  if(closed.current)return;closed.current=true;stopTimer();log('terminal',reason);
  if(rec.current?.state==='recording')rec.current.stop();
  if(mounted.current){setStatus(reason);setBusy(false);setReady(false);setTranscript(URL.createObjectURL(new Blob([JSON.stringify(entries.current,null,2)],{type:'application/json'})));}
  mic.current?.getTracks().forEach(t=>t.stop());void ctx.current?.close().catch(()=>{});
 }
 async function request(action:string,fields:object={}){
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...fields}),cache:'no-store'});
  if(!r.ok){
   const body=await r.json().catch(()=>({}));
   throw Object.assign(Error('Private request failed'),{status:r.status,kind:body?.kind});
  }return r.json();
 }
 async function verifyServer(){
  if(busy||window.location.origin!==trustedOrigin)return;
  setBusy(true);setStatus('Verifying protected Awaken source and Vesper on server…');setLogs([]);
  try{
   const r=await request('verify_source');
   setStatus(r.ok?'Server source and Vesper voice verified':'Server verification incomplete: '+r.phase);
   setLogs(['Approved source packets acknowledged: '+r.acknowledged,'Voice audio bytes: '+r.audioBytes,'Provider closure: '+(r.closed?'confirmed':'unconfirmed')]);
  }catch(e){setStatus('Server verification failed: '+nativeLiveDiagnostic('verification',e))}
  finally{setBusy(false)}
 }
 async function recover(reason:string){
  if(closed.current)return;
  closing.current=true;
  if(!token.current){finish(reason);return}
  setStatus('Closing interrupted session…');log('transport',reason);
  try{await request('close',{token:token.current});log('closure','provider confirmed via server');finish(reason+' — provider confirmed closed')}
  catch{finish(reason+' — provider closure unconfirmed')}
 }
 function end(){if(closing.current||closed.current)return;closing.current=true;handle.current?.close();setStatus('Closing live session…');}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stopTimer();handle.current?.close();if(rec.current?.state==='recording')rec.current.stop();mic.current?.getTracks().forEach(t=>t.stop());void ctx.current?.close().catch(()=>{});}},[]);
 async function start(automated=false){
  if(busy||!audio.current||window.location.origin!==trustedOrigin)return;
  setBusy(true);setStatus(automated?'Preparing silent verification':'Requesting microphone');setLogs([]);setElapsed(0);setRecording('');setTranscript('');setReady(false);
  parts.current=[];entries.current=[];remote.current=false;closed.current=false;closing.current=false;startTime.current=0;token.current='';
  let sent=0,opening=true,heard=false,prefillStarted=false,earlyUnconfirmed=false;let target:MediaStreamAudioDestinationNode|undefined;let stage='audio context';
  try{
   ctx.current=new AudioContext();await ctx.current.resume();target=ctx.current.createMediaStreamDestination();
   stage=automated?'silent verification input':'microphone access';
   mic.current=automated?ctx.current.createMediaStreamDestination().stream:await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   ctx.current.createMediaStreamSource(mic.current).connect(target);
   log('input',automated?'Silent verification — no microphone':'Microphone');stage='recording setup';
   const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm';
   rec.current=new MediaRecorder(target.stream,{mimeType:mime});rec.current.ondataavailable=e=>{if(e.data.size)parts.current.push(e.data)};
   rec.current.onstop=()=>{if(mounted.current&&parts.current.length)setRecording(URL.createObjectURL(new Blob(parts.current,{type:mime})))};
   rec.current.start(1000);
   stage='peer connection';peer.current=new RTCPeerConnection();
   const pc=peer.current;
   pc.addEventListener('iceconnectionstatechange',()=>{if(!closed.current)log('ice',pc.iceConnectionState)});
   pc.addEventListener('connectionstatechange',()=>{if(!closed.current)log('peer',pc.connectionState)});
   pc.addEventListener('icegatheringstatechange',()=>{if(!closed.current)log('gathering',pc.iceGatheringState)});
   function beginPrefill(){
    if(!startTime.current||!heard||prefillStarted||closed.current||closing.current)return;
    prefillStarted=true;setStatus('Connected — loading approved Awaken');
    void (async()=>{try{
     const response=await request('prefill',{token:token.current});
     if(closed.current||closing.current)return;
     log('buffer',{kind:'complete Awaken preloaded',acknowledged:response.count});
     setStatus(automated?'Ready — verification will close shortly':'Ready — ask SAI to begin Awaken');
     if(automated)window.setTimeout(end,15000);
    }catch{if(!closed.current&&!closing.current){log('buffer','Prefill failed; no full Awaken claim');end()}}})();
   }
   const h=await openNativeLive({peer:peer.current,stream:mic.current,audio:audio.current,deadlineMs:automated?75000:1820000,
    exchange:async sdp=>{const response=await request('start',{sdp,verification:automated});token.current=response.token;return response},
    onStage:s=>{stage=s;log('stage',s);setStatus(s+'…')},
    onMedia:s=>{log('media',s);if(!remote.current&&audio.current?.srcObject instanceof MediaStream&&ctx.current&&target){ctx.current.createMediaStreamSource(audio.current.srcObject).connect(target);remote.current=true;log('recording','remote and microphone tracks connected')}},
    onEvent:e=>{
     if(e.type==='session.started'){
      if(startTime.current)return;
      startTime.current=performance.now();setReady(true);setStatus('Connected — waiting for SAI greeting');log('session','provider confirmed started');
      beginPrefill();
      window.setTimeout(()=>{if(!heard&&!closed.current&&!closing.current){log('speech','No provider greeting received; closing without claiming readiness');end()}},45000);
      timer.current=window.setInterval(()=>{
       if(closed.current||closing.current)return;
       const seconds=at();setElapsed(seconds);
       if(seconds>=MAX_SECONDS){log('checkpoint','30-minute protective limit reached; closing');end();return}
       if(seconds>= (sent+1)*60){
        sent++;
        void (async()=>{try{const stats=peer.current?nativeLiveMediaCounters(await peer.current.getStats()):null;log('checkpoint',{seconds,connection:peer.current?.connectionState,stats})}catch{log('checkpoint','media counters unavailable')}})();
       }
      },1000);
     }else if(e.type==='session.input_transcript.delta'||e.type==='session.output_transcript.delta'){
      entries.current.push({seconds:at(),kind:e.type,detail:e.delta});
      if(e.type==='session.output_transcript.delta'&&!heard){heard=true;log('speech','SAI output transcript received');beginPrefill()}
     }
     else if(e.type==='session.unconfirmed'&&opening&&!startTime.current){earlyUnconfirmed=true;log('transport','closed before provider confirmed start')}
     else if(e.type==='session.unconfirmed')void recover(startTime.current?'Live connection interrupted':'Connection ended before provider readiness');
     else if(e.type==='session.closed'||e.type==='error')finish(e.type==='session.closed'?'Provider confirmed closed':'Provider error');
    }
   });
   opening=false;
   if(closed.current){h.close();return}handle.current=h;
   if(earlyUnconfirmed){void recover('Connection ended before provider readiness');return}
   if(closing.current)h.close();
  }catch(e){
   opening=false;
   const err=e as {kind?:string;status?:number};
   const detail=err?.kind==='budget_blocked'?'Private test budget reservation unavailable (HTTP 403).':nativeLiveDiagnostic(stage,e);
   await recover('Test could not start: '+detail+' No live success claimed.');
  }
 }
 return <section><p role="status">{status} · {Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')}</p><button onClick={()=>void verifyServer()} disabled={busy||!!recording||!!transcript}>Verify protected source and voice (server)</button>{' '}<button onClick={()=>void start(true)} disabled={busy||!!recording||!!transcript}>Verify connection (no microphone)</button>{' '}<button onClick={()=>void start()} disabled={busy||!!recording||!!transcript}>Start full Awaken live test and recording</button>{' '}<button onClick={end} disabled={!ready}>End test</button><audio ref={audio} autoPlay controls/><p>Wait until Ready appears, then ask SAI to begin Awaken. You may interrupt naturally. At the end, press End test; save both files before closing this page. The 30-minute protective limit remains for this private test.</p><ul>{logs.map((l,i)=><li key={i}>{l}</li>)}</ul>{recording&&<p><a href={recording} download="SAI-full-awaken.webm">Save test audio</a></p>}{transcript&&<p><a href={transcript} download="SAI-full-awaken.json">Save transcript and checkpoints</a></p>}</section>
}


