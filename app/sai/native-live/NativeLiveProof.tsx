'use client';
import {useEffect,useRef,useState} from 'react';
import {openNativeLive,nativeLiveDiagnostic,nativeLiveMediaCounters} from '../../../server/services/agent-x-native-live-client.mjs';
type Handle={close:()=>void;readonly ready:boolean};
export function NativeLiveProof({trustedOrigin}:{trustedOrigin:string}){
 const audio=useRef<HTMLAudioElement>(null);
 const handle=useRef<Handle|null>(null);
 const disposed=useRef(false);
 const [status,setStatus]=useState('Ready');
 const [busy,setBusy]=useState(false);
 const [you,setYou]=useState('');
 const [sai,setSai]=useState('');
 const [timing,setTiming]=useState<number|null>(null);
 const [playback,setPlayback]=useState('Waiting for remote audio');
 const [media,setMedia]=useState<{sent:number|null;received:number|null;micEnergy:number|null}|null>(null);
 const peerRef=useRef<RTCPeerConnection|null>(null);
 useEffect(()=>{
  if(!busy)return;
  let active=true;
  const timer=window.setInterval(()=>{
   const peer=peerRef.current;
   if(peer)void peer.getStats().then(stats=>{
    if(active&&!disposed.current&&peerRef.current===peer)setMedia(nativeLiveMediaCounters(stats));
   }).catch(()=>{});
  },1500);
  return()=>{active=false;window.clearInterval(timer)};
 },[busy]);
 useEffect(()=>{disposed.current=false;return()=>{disposed.current=true;handle.current?.close()}},[]);
 async function start(){
  if(busy||!audio.current)return;
  if(window.location.origin!==trustedOrigin){setStatus('Wrong private pilot address. Open the permanent pilot address below; no session was started.');return;}
  setBusy(true);setStatus('Requesting microphone…');setYou('');setSai('');setTiming(null);setPlayback('Waiting for remote audio');setMedia(null);
  let stream:MediaStream|undefined;let terminal=false;let stage='Microphone access';
  try{
   const started=performance.now();
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   if(disposed.current){stream.getTracks().forEach(t=>t.stop());return;}
   stage='WebRTC peer creation';setStatus('Connecting directly to Live…');
   const peer=new RTCPeerConnection();peerRef.current=peer;
   const proof=await openNativeLive({peer,stream,audio:audio.current,
    onStage:s=>{stage=s;setStatus(s+"…")},
    onMedia:s=>{if(!disposed.current)setPlayback(s)},
    exchange:async sdp=>{
     const r=await fetch('/api/agent-x/private/native-live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sdp}),cache:'no-store'});
     if(!r.ok){const body=await r.json().catch(()=>null);throw Object.assign(new Error('Private Live connection unavailable'),{kind:body?.kind,status:r.status});}
     return r.json();
    },
    onEvent:e=>{
     if(disposed.current)return;
     if(e.type==='session.started'){setTiming(Math.round(performance.now()-started));setStatus('Connected · Speak to SAI');}
     else if(e.type==='session.input_transcript.delta')setYou(v=>(v+e.delta).slice(-16000));
     else if(e.type==='session.output_transcript.delta')setSai(v=>(v+e.delta).slice(-16000));
     else if(e.type==='session.closed'||e.type==='error'||e.type==='session.unconfirmed'){terminal=true;setStatus(e.type==='session.closed'?'Session closed':e.type==='session.unconfirmed'?'Disconnected; finalization unconfirmed':'Connection failed');setBusy(false);handle.current=null;peerRef.current=null;}
    }
   });
   if(disposed.current||terminal){proof.close();return;}
   handle.current=proof;setStatus(proof.ready?'Connected · Speak to SAI':'Waiting for Live session…');
  }catch(error){
   peerRef.current=null;stream?.getTracks().forEach(t=>t.stop());
   if(!disposed.current){setStatus(nativeLiveDiagnostic(stage,error)+' No transcript saved.');setBusy(false);}
  }
 }
 function end(){handle.current?.close();setStatus('Closing session…')}
 return <section><p role="status">{status}</p>{timing!==null&&<p>Connection ready: {(timing/1000).toFixed(2)} s (not time to first speech).</p>}
 <button type="button" disabled={busy} onClick={start}>Start direct connection</button>{' '}
 <button type="button" disabled={!busy||!handle.current} onClick={end}>End conversation</button>
 <p><a href={trustedOrigin+'/sai/native-live'}>Open permanent private pilot address</a></p>
 <p>Wait for Sai to greet you. Then ask Sai to read the approved passage, and interrupt with a question.</p>
 <p>{playback}</p>
 {media&&<p>Audio packets sent: {media.sent??'not reported'}; received: {media.received??'not reported'}; microphone energy: {media.micEnergy===null?'not reported':media.micEnergy.toFixed(5)}.</p>}
 <audio ref={audio} autoPlay controls/>
 <h2>You</h2><p>{you}</p><h2>SAI</h2><p>{sai}</p></section>;
}
