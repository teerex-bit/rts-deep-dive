'use client';
import {useEffect,useRef,useState} from 'react';
import {openNativeLive} from '../../../server/services/agent-x-native-live-client.mjs';
type Handle={close:()=>void;readonly ready:boolean};
export function NativeLiveProof(){
 const audio=useRef<HTMLAudioElement>(null);
 const handle=useRef<Handle|null>(null);
 const disposed=useRef(false);
 const [status,setStatus]=useState('Ready');
 const [busy,setBusy]=useState(false);
 const [you,setYou]=useState('');
 const [sai,setSai]=useState('');
 const [timing,setTiming]=useState<number|null>(null);
 useEffect(()=>{disposed.current=false;return()=>{disposed.current=true;handle.current?.close()}},[]);
 async function start(){
  if(busy||!audio.current)return;
  setBusy(true);setStatus('Requesting microphone…');setYou('');setSai('');setTiming(null);
  let stream:MediaStream|undefined;let terminal=false;
  try{
   const started=performance.now();
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   if(disposed.current){stream.getTracks().forEach(t=>t.stop());return;}
   setStatus('Connecting directly to Live…');
   const peer=new RTCPeerConnection();
   const proof=await openNativeLive({peer,stream,audio:audio.current,
    exchange:async sdp=>{
     const r=await fetch('/api/agent-x/private/native-live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sdp}),cache:'no-store'});
     if(!r.ok)throw Error('Private Live connection unavailable');
     return r.json();
    },
    onEvent:e=>{
     if(disposed.current)return;
     if(e.type==='session.started'){setTiming(Math.round(performance.now()-started));setStatus('Connected · Speak to SAI');}
     else if(e.type==='session.input_transcript.delta')setYou(v=>(v+e.delta).slice(-16000));
     else if(e.type==='session.output_transcript.delta')setSai(v=>(v+e.delta).slice(-16000));
     else if(e.type==='session.closed'||e.type==='error'||e.type==='session.unconfirmed'){terminal=true;setStatus(e.type==='session.closed'?'Session closed':e.type==='session.unconfirmed'?'Disconnected; finalization unconfirmed':'Connection failed');setBusy(false);handle.current=null;}
    }
   });
   if(disposed.current||terminal){proof.close();return;}
   handle.current=proof;setStatus(proof.ready?'Connected · Speak to SAI':'Waiting for Live session…');
  }catch{
   stream?.getTracks().forEach(t=>t.stop());
   if(!disposed.current){setStatus('Unable to connect. No transcript saved.');setBusy(false);}
  }
 }
 function end(){handle.current?.close();setStatus('Closing session…')}
 return <section><p role="status">{status}</p>{timing!==null&&<p>Connection ready: {(timing/1000).toFixed(2)} s (not time to first speech).</p>}
 <button type="button" disabled={busy} onClick={start}>Start direct connection</button>{' '}
 <button type="button" disabled={!busy||!handle.current} onClick={end}>End conversation</button>
 <p>Ask Sai to read the approved passage, then interrupt with a question.</p>
 <audio ref={audio} autoPlay controls/>
 <h2>You</h2><p>{you}</p><h2>SAI</h2><p>{sai}</p></section>;
}
