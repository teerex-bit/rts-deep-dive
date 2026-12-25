'use client';
import {useEffect,useRef,useState} from 'react';
import {RecordingBackup,recoverLatest,recoverServer,syncRows,backupRequest,type BackupRow} from './backup';
import {openNativeLive,nativeLiveMediaCounters,nativeLiveDiagnostic} from '../../../server/services/agent-x-native-live-client.mjs';
type Handle={close:()=>void;readonly ready:boolean};
const endpoint='/api/agent-x/private/native-live-buffer-probe';
const MAX_SECONDS=1800;
export function BufferProbe({trustedOrigin,ownerKey,lesson,label,operator}:{trustedOrigin:string;ownerKey:string;lesson:string;label:string;operator:boolean}){
 const audio=useRef<HTMLAudioElement>(null),handle=useRef<Handle|null>(null),peer=useRef<RTCPeerConnection|null>(null),mic=useRef<MediaStream|null>(null),ctx=useRef<AudioContext|null>(null),rec=useRef<MediaRecorder|null>(null);
 const token=useRef(''),startTime=useRef(0),timer=useRef<number|null>(null),parts=useRef<Blob[]>([]),entries=useRef<{seconds:number;kind:string;detail:unknown}[]>([]),remote=useRef(false),closed=useRef(false),closing=useRef(false),mounted=useRef(true);
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('Not started'),[logs,setLogs]=useState<string[]>([]),[elapsed,setElapsed]=useState(0),[recording,setRecording]=useState(''),[transcript,setTranscript]=useState(''),[ready,setReady]=useState(false);
 const backup=useRef<RecordingBackup|null>(null);
 const [backupStatus,setBackupStatus]=useState(''),[recovered,setRecovered]=useState<{audio:string;transcript:string}|null>(null);
 async function restore(remote=false){try{const result=await recoverLatest(ownerKey);if(!result){if(remote){const saved=await recoverServer(ownerKey);setRecovered({audio:URL.createObjectURL(saved.audio),transcript:URL.createObjectURL(new Blob([saved.trace],{type:'application/json'}))});setBackupStatus(saved.state==='complete'?'Recovered confirmed server recording':'Recovered partial server recording')}return;}if(result.audio.size)setRecovered({audio:URL.createObjectURL(result.audio),transcript:URL.createObjectURL(new Blob([result.trace],{type:'application/json'}))});const n=await syncRows(result.rows);if(mounted.current)setBackupStatus(n.finished?'Recovered recording — server backup confirmed':'Recovered partial recording — '+n.count+' audio chunks backed up');}catch{if(mounted.current)setBackupStatus('Recovery sync pending — local copy retained. Sign in again and retry.')}}
 async function verifyBackup(){if(busy)return;setBusy(true);try{const b=new RecordingBackup(ownerKey,'audio/webm',setBackupStatus,true);await b.begin();const trace=[{seconds:0,kind:'storage verification',detail:'synthetic bytes; not participant audio'}];b.chunk(new Blob([new Uint8Array([1,2,3,4])]),trace);await b.settled();const local=await recoverLatest(ownerKey,true);if(!local||local.id!==b.id||new Uint8Array(await local.audio.arrayBuffer()).join(',')!=='1,2,3,4')throw Error('local readback mismatch');const row:BackupRow={key:'test',owner:ownerKey,id:b.id,at:b.at,seq:0,mime:'audio/webm',test:true};const read=await backupRequest('read',row);const bytes=new Uint8Array(await read.arrayBuffer());if(bytes.join(',')!=='1,2,3,4')throw Error('server readback mismatch');b.finish(trace,true);await b.settled();const state=await (await backupRequest('status',row)).json();if(state.state!=='complete'||state.nextSeq!==1||state.trace[0].kind!=='storage verification')throw Error('metadata mismatch');setBackupStatus('Automatic backup verification passed — device and server bytes and transcript read back');}catch{setBackupStatus('Automatic backup verification failed');}finally{setBusy(false)}}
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
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,lesson,...fields}),cache:'no-store'});
  if(!r.ok){
   const body=await r.json().catch(()=>({}));
   throw Object.assign(Error('Private request failed'),{status:r.status,kind:body?.kind});
  }return r.json();
 }
 async function verifyServer(){
  if(busy||window.location.origin!==trustedOrigin)return;
  setBusy(true);setStatus('Verifying protected Awaken source and Gleam on server…');setLogs([]);
  try{
   const r=await request('verify_source');
   setStatus(r.ok?'Server source and Gleam voice verified':'Server verification incomplete: '+r.phase);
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
 useEffect(()=>{mounted.current=true;void restore();const checkpoint=()=>{if(rec.current?.state==='recording')try{rec.current.requestData()}catch{}};window.addEventListener('pagehide',checkpoint);document.addEventListener('visibilitychange',checkpoint);return()=>{window.removeEventListener('pagehide',checkpoint);document.removeEventListener('visibilitychange',checkpoint);mounted.current=false;stopTimer();handle.current?.close();if(rec.current?.state==='recording')rec.current.stop();mic.current?.getTracks().forEach(t=>t.stop());void ctx.current?.close().catch(()=>{});}},[]);
 async function start(automated=false){
  if(busy||!audio.current||window.location.origin!==trustedOrigin)return;
  setBusy(true);setStatus(automated?'Preparing silent verification':'Requesting microphone');setLogs([]);setElapsed(0);setRecording('');setTranscript('');setReady(false);
  parts.current=[];entries.current=[];backup.current=null;remote.current=false;closed.current=false;closing.current=false;startTime.current=0;token.current='';
  let sent=0,opening=true,heard=false,prefillStarted=false,earlyUnconfirmed=false;let target:MediaStreamAudioDestinationNode|undefined;let stage='audio context';
  try{
   ctx.current=new AudioContext();await ctx.current.resume();target=ctx.current.createMediaStreamDestination();
   stage=automated?'silent verification input':'microphone access';
   mic.current=automated?ctx.current.createMediaStreamDestination().stream:await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   ctx.current.createMediaStreamSource(mic.current).connect(target);
   log('walkthrough_session',{lesson,voice:'gleam'});
   log('input',automated?'Silent verification — no microphone':'Microphone');stage='recording setup';
   const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm';
   rec.current=new MediaRecorder(target.stream,{mimeType:mime});
   if(!automated){backup.current=new RecordingBackup(ownerKey,mime,s=>{if(mounted.current)setBackupStatus(s)});await backup.current.begin()}
   rec.current.ondataavailable=e=>{if(e.data.size){parts.current.push(e.data);backup.current?.chunk(e.data,entries.current)}};
   rec.current.onstop=()=>{backup.current?.finish(entries.current,closed.current&&entries.current.some(e=>e.kind==='terminal'&&e.detail==='Provider confirmed closed'));if(mounted.current&&parts.current.length)setRecording(URL.createObjectURL(new Blob(parts.current,{type:mime})))};
   rec.current.start(4000);
   stage='peer connection';peer.current=new RTCPeerConnection();
   const pc=peer.current;
   pc.addEventListener('iceconnectionstatechange',()=>{if(!closed.current)log('ice',pc.iceConnectionState)});
   pc.addEventListener('connectionstatechange',()=>{if(!closed.current)log('peer',pc.connectionState)});
   pc.addEventListener('icegatheringstatechange',()=>{if(!closed.current)log('gathering',pc.iceGatheringState)});
   function beginPrefill(){
    if(!startTime.current||!heard||prefillStarted||closed.current||closing.current)return;
    prefillStarted=true;setStatus('Connected — loading approved '+label);
    void (async()=>{try{
     const response=await request('prefill',{token:token.current});
     if(closed.current||closing.current)return;
     log('buffer',{kind:'complete session preloaded',lesson,acknowledged:response.count});
     setStatus(automated?'Ready — verification will close shortly':'Ready — ask SAI to begin '+label);
     if(automated)window.setTimeout(end,15000);
    }catch{if(!closed.current&&!closing.current){log('buffer','Prefill failed; no complete source claim');end()}}})();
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
 return <section><p aria-live="polite">{backupStatus}</p><button onClick={()=>void verifyBackup()} disabled={busy}>Verify automatic backup (no microphone or AI)</button>{' '}<button onClick={()=>void restore(true)} disabled={busy}>Recover last recording</button>{recovered&&<p><a href={recovered.audio} download="SAI-recovered-last.webm">Recovered audio</a>{' · '}<a href={recovered.transcript} download="SAI-recovered-last.json">Recovered transcript</a></p>}<p role="status">{status} · {Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')}</p>{operator&&<button onClick={()=>void verifyServer()} disabled={busy||!!recording||!!transcript}>Verify Awaken source and Gleam (server)</button>}{' '}<button onClick={()=>void start(true)} disabled={busy||!!recording||!!transcript}>Verify connection (no microphone)</button>{' '}<button onClick={()=>void start()} disabled={busy||!!recording||!!transcript}>Start {label} live test and recording</button>{' '}<button onClick={end} disabled={!ready}>End test</button><audio ref={audio} autoPlay controls/><p>Wait until Ready appears, then ask SAI to begin {label}. You may interrupt naturally. Audio and transcript checkpoints save automatically during this test. Use End test for final confirmation; downloads are also available. The 30-minute protective limit remains for this private test.</p><ul>{logs.map((l,i)=><li key={i}>{l}</li>)}</ul>{recording&&<p><a href={recording} download={'SAI-full-'+lesson+'.webm'}>Save test audio</a></p>}{transcript&&<p><a href={transcript} download={'SAI-full-'+lesson+'.json'}>Save transcript and checkpoints</a></p>}</section>
}




