'use client';
import {useEffect,useRef,useState} from 'react';
import {openNativeLive,nativeLiveMediaCounters} from '../../../server/services/agent-x-native-live-client.mjs';
type Handle={close:()=>void;readonly ready:boolean};
const endpoint='/api/agent-x/private/native-live-buffer-probe';
const checkpoints=[60,120,180,240,300,350];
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
  if(!r.ok)throw Error('Request '+r.status);return r.json();
 }
 function end(){if(closing.current||closed.current)return;closing.current=true;handle.current?.close();setStatus('Closing live session…');}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stopTimer();handle.current?.close();if(rec.current?.state==='recording')rec.current.stop();mic.current?.getTracks().forEach(t=>t.stop());void ctx.current?.close().catch(()=>{});}},[]);
 async function start(automated=false){
  if(busy||!audio.current||window.location.origin!==trustedOrigin)return;
  setBusy(true);setStatus(automated?'Preparing silent test input':'Requesting microphone');setLogs([]);setElapsed(0);setRecording('');setTranscript('');setReady(false);
  parts.current=[];entries.current=[];remote.current=false;closed.current=false;closing.current=false;startTime.current=0;token.current='';
  let sent=0;let target:MediaStreamAudioDestinationNode|undefined;let stage='audio context';
  try{
   ctx.current=new AudioContext();await ctx.current.resume();target=ctx.current.createMediaStreamDestination();
   stage=automated?'silent test input':'microphone access';
   mic.current=automated?ctx.current.createMediaStreamDestination().stream:await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   ctx.current.createMediaStreamSource(mic.current).connect(target);
   log('input',automated?'Silent operator input — no human microphone':'Microphone');stage='recording setup';
   const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm';
   rec.current=new MediaRecorder(target.stream,{mimeType:mime});rec.current.ondataavailable=e=>{if(e.data.size)parts.current.push(e.data)};
   rec.current.onstop=()=>{if(mounted.current&&parts.current.length)setRecording(URL.createObjectURL(new Blob(parts.current,{type:mime})))};
   rec.current.start(1000);
   stage='peer connection';peer.current=new RTCPeerConnection();
   const h=await openNativeLive({peer:peer.current,stream:mic.current,audio:audio.current,deadlineMs:380000,
    exchange:async sdp=>{const response=await request('start',{sdp,automated});token.current=response.token;return response},
    onStage:s=>{stage=s;setStatus(s+'…')},
    onMedia:s=>{log('media',s);if(!remote.current&&audio.current?.srcObject instanceof MediaStream&&ctx.current&&target){ctx.current.createMediaStreamSource(audio.current.srcObject).connect(target);remote.current=true;log('recording','remote and microphone tracks connected')}},
    onEvent:e=>{
     if(e.type==='session.started'){
      startTime.current=performance.now();setReady(true);setStatus('Connected — technical test in progress');log('session','provider confirmed started');
      timer.current=window.setInterval(()=>{
       if(closed.current||closing.current)return;
       const seconds=at();setElapsed(seconds);
       if(seconds>=360){log('checkpoint','six minutes reached; closing');end();return}
       if(sent<checkpoints.length&&seconds>=checkpoints[sent]){
        const index=++sent;
        void (async()=>{try{const stats=peer.current?nativeLiveMediaCounters(await peer.current.getStats()):null;log('checkpoint',{seconds,connection:peer.current?.connectionState,stats});await request('checkin',{token:token.current,index,automated});log('buffer','acknowledged '+index)}catch{log('buffer','check-in failed '+index);end()}})();
       }
      },1000);
     }else if(e.type==='session.input_transcript.delta'||e.type==='session.output_transcript.delta')entries.current.push({seconds:at(),kind:e.type,detail:e.delta});
     else if(e.type==='session.closed'||e.type==='session.unconfirmed'||e.type==='error')finish(e.type==='session.closed'?'Provider confirmed closed':e.type==='error'?'Provider error':'Finalization unconfirmed');
    }
   });
   if(closed.current){h.close();return}handle.current=h;
  }catch(e){const name=e instanceof Error?e.name:'Error';const safe=/^[A-Za-z]+Error$/.test(name)?name:'Error';finish('Test could not start: '+stage+' ('+safe+'); no live success claimed')}
 }
 return <section><p role="status">{status} · {Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')}</p><button onClick={()=>void start(true)} disabled={busy}>Start automated six-minute test (no microphone)</button>{' '}<button onClick={()=>void start(false)} disabled={busy}>Start spoken six-minute live test and recording</button>{' '}<button onClick={end} disabled={!ready}>End test</button><audio ref={audio} autoPlay controls/><p>Ask SAI to begin Awaken. The test will request approved source passages during the same voice session.</p><ul>{logs.map((l,i)=><li key={i}>{l}</li>)}</ul>{recording&&<p><a href={recording} download="SAI-buffer-probe.webm">Save test audio</a></p>}{transcript&&<p><a href={transcript} download="SAI-buffer-probe.json">Save transcript and checkpoints</a></p>}</section>
}
