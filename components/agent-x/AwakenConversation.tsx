'use client';
import { useEffect,useRef,useState } from 'react';
type Turn={role:'assistant'|'user';content:string};
type Signed={history:Turn[];token:string};
const endpoint='/api/agent-x/private/awaken-conversation';
const storage='/api/agent-x/private/awaken-recordings';
type Recording={id:string;kind:'test'|'awaken';state:'recording'|'partial'|'complete';created_at:string;total_bytes:number;next_seq:number};
// Coordinate renewal within the page, and across tabs where Web Locks is available.
let renewal:Promise<void>|null=null,lastRenewal=-Infinity;
async function ensureSession(force=false){
 if(renewal)return renewal;
 if(!force&&performance.now()-lastRenewal<60000)return;
 const perform=async()=>{
  const r=await fetch(storage+'?action=renew',{method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('Storage: authentication_required');
  lastRenewal=performance.now();
 };
 renewal=Promise.resolve(navigator.locks?navigator.locks.request('rts-awaken-session-renewal',perform):perform()).finally(()=>{renewal=null});
 return renewal;
}
async function storagePost(params:Record<string,string>,audio?:Blob){
 const url=storage+'?'+new URLSearchParams(params);
 for(let attempt=0;attempt<3;attempt++){
  try{
   await ensureSession();
   const response=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',body:audio,signal:AbortSignal.timeout(15000)});
   const result=await response.json();
   if(response.ok)return result;
   if(response.status===401&&attempt===0){await ensureSession(true);continue;}
   if(response.status<500)throw new Error('Storage: '+result.kind);
  }catch(e){if(e instanceof Error&&e.message.startsWith('Storage: '))throw e;if(attempt===2)throw e;}
   await new Promise(r=>setTimeout(r,500*(attempt+1)));
 }
 throw Error('Storage unavailable');
}
async function createCapture(rec:MediaRecorder,onFailure:()=>void,kind:'awaken'|'test'){
 // Begin must not be retried blindly: a lost response could otherwise create duplicate records.
 const p=new URLSearchParams({action:'begin',kind,mime:rec.mimeType});
 await ensureSession(true);
 const r=await fetch(storage+'?'+p,{method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
 const begin=await r.json();if(!r.ok||!begin.id)throw Error('Could not open durable recording: '+begin.kind);
 const id:string=begin.id;
 let count=0,queuedBytes=0,failed:unknown=null,queue=Promise.resolve();
 rec.ondataavailable=e=>{
  if(!e.data.size||failed)return;
  const seq=count++,blob=e.data;queuedBytes+=blob.size;
  if(queuedBytes>8*1024*1024){failed=Error('Recording upload backlog');onFailure();return}
  queue=queue.then(async()=>{if(!failed)await storagePost({action:'append',id,seq:String(seq)},blob)})
    .catch(e=>{failed=e;onFailure()}).finally(()=>{queuedBytes-=blob.size});
 };
 rec.onerror=()=>{failed=Error('MediaRecorder error');onFailure()};
 return {id,async finish(complete:boolean){
  if(rec.state!=='inactive'){await new Promise<void>(resolve=>{rec.onstop=()=>resolve();rec.stop()})}
  await queue;
  if(failed)throw failed;
  return storagePost({action:'finish',id,count:String(count),complete:String(complete)});
 }};
}
export function AwakenConversation({canStart}: {canStart:boolean}){
 const [status,setStatus]=useState('Ready'),[turns,setTurns]=useState<Turn[]>([]),[busy,setBusy]=useState(false),[file,setFile]=useState<string|null>(null),[transcript,setTranscript]=useState<string|null>(null);
 const abort=useRef<AbortController|null>(null),running=useRef(false);
 const [saved,setSaved]=useState<Recording[]>([]),[storageOK,setStorageOK]=useState(false),[storageError,setStorageError]=useState('');
 async function refresh(){
  try{await ensureSession();const r=await fetch(storage,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('Saved recordings unavailable');const d=await r.json();setSaved(d.recordings);setStorageOK(true);setStorageError('')}
  catch{setStorageOK(false);setStorageError('Could not load saved recordings. Do not start a paid test.')}
 }
 useEffect(()=>{void refresh()},[]);
 async function smoke(){
  if(running.current)return;running.current=true;setBusy(true);setStatus('Testing automatic recording storage (no AI calls)');
  let ac:AudioContext|undefined;
  try{
   ac=new AudioContext();await ac.resume();const dest=ac.createMediaStreamDestination();
   const rec=new MediaRecorder(dest.stream,{mimeType:MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm'});
   const osc=ac.createOscillator(),gain=ac.createGain();gain.gain.value=.025;osc.connect(gain);gain.connect(dest);
   const capture=await createCapture(rec,()=>{},'test');rec.start(500);osc.start();await new Promise(r=>setTimeout(r,800));await ensureSession(true);await new Promise(r=>setTimeout(r,800));osc.stop();
   const result=await capture.finish(true);if(result.state!=='complete'||!result.bytes)throw Error('Storage did not confirm audio');
   const check=await fetch(storage+'?id='+capture.id,{cache:'no-store'});const bytes=await check.arrayBuffer();
   if(!check.ok||bytes.byteLength!==result.bytes)throw Error('Retrieved audio length differs');
   await ac.decodeAudioData(bytes.slice(0));setStatus('Automatic save verified across session renewal: saved audio retrieved and decoded. Refresh to confirm it remains.');
  }catch(e){setStatus('Storage test failed: '+(e instanceof Error?e.message:'unknown'))}
  finally{if(ac)await ac.close();await refresh();running.current=false;setBusy(false)}
 }
 async function start(){
 if(running.current||!canStart||!storageOK||!saved.some(r=>r.kind==='test'&&r.state==='complete'&&r.total_bytes>0))return;running.current=true;setBusy(true);setFile(null);setTranscript(null);setTurns([]);
 const ac=new AudioContext();await ac.resume();const dest=ac.createMediaStreamDestination();
 const mixer=ac.createGain();mixer.connect(dest);mixer.connect(ac.destination);
 const rec=new MediaRecorder(dest.stream,{mimeType:MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm'});
 let capture:Awaited<ReturnType<typeof createCapture>>|undefined;let previous:Signed|undefined;let nextTime=ac.currentTime;let began=false;let complete=false;
 const controller=new AbortController();abort.current=controller;
 const post=async(body:unknown)=>{await ensureSession(true);return fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});};
 function play(buffer:AudioBuffer){if(!began){rec.start(3000);began=true}const node=ac.createBufferSource();node.buffer=buffer;node.connect(mixer);nextTime=Math.max(ac.currentTime+.05,nextTime);node.start(nextTime);nextTime+=buffer.duration;}
 function playPCM(delta:string){const b=atob(delta);if(b.length%2)throw Error('bad PCM');const buf=ac.createBuffer(1,b.length/2,24000),d=buf.getChannelData(0);for(let j=0;j<d.length;j++){let n=b.charCodeAt(j*2)|(b.charCodeAt(j*2+1)<<8);if(n>=32768)n-=65536;d[j]=n/32768}play(buf)}
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 try{
  setStatus('Opening automatic recording storage');capture=await createCapture(rec,()=>controller.abort(),'awaken');
  for(let i=0;i<7;i++){
   if(controller.signal.aborted)throw Error('Stopped');
   const role=i%2?'Participant':'Stone';setStatus(role+' is preparing a response');
   const r=await post({action:'turn',...(previous?{previous}:{} )});const result=await r.json();if(!r.ok||result.kind!=='turn')throw Error(result.kind??'turn_failed');
   previous={history:result.history,token:result.token};setTurns(previous.history);setStatus(role+' is speaking');
   const v=await post({action:'speak',turn:previous});if(!v.ok){const error=await v.json();throw Error(error.kind??'speech_failed')}
   if(i%2){play(await ac.decodeAudioData(await v.arrayBuffer()))}
   else{const reader=v.body?.getReader();if(!reader)throw Error('No audio stream');const dec=new TextDecoder();let pending='',ended=false;
    while(true){const p=await reader.read();if(p.done)break;pending+=dec.decode(p.value,{stream:true});let pos;while((pos=pending.indexOf('\n'))>=0){const line=pending.slice(0,pos);pending=pending.slice(pos+1);if(!line)continue;const m=JSON.parse(line);if(m.type==='pcm')playPCM(m.delta);else if(m.type==='end')ended=true;else if(m.type==='error')throw Error(m.kind)}}
    if(!ended)throw Error('Speech stream ended early');
   }
   while(nextTime>ac.currentTime+.03){if(controller.signal.aborted)throw Error('Stopped');await sleep(100)}
  }
  complete=true;setStatus('All spoken turns finished; confirming durable save');
 }catch(e){setStatus('Recording stopped: '+(e instanceof Error?e.message:'unavailable'))}
 finally{
  if(capture){
   try{const result=await capture.finish(complete&&began);if(result.bytes)setFile(storage+'?id='+capture.id);setStatus(result.state==='complete'?'Awaken recording completed and automatically saved':'Partial recording automatically saved')}
   catch(e){setStatus('Recording upload stopped; earlier saved audio remains recoverable. '+(e instanceof Error?e.message:''))}
  }
  await refresh();
  if(previous)setTranscript(URL.createObjectURL(new Blob([JSON.stringify({complete,participant:'Fictional independent participant Daniel; model received conversation history text only',checker:'disabled; speech fidelity unverified',history:previous.history},null,2)],{type:'application/json'})));
  await ac.close();abort.current=null;running.current=false;setBusy(false)
 }
 }
 return <section><p role="status">{status}</p>{storageError&&<p>{storageError}</p>}<button disabled={busy||!canStart||!storageOK} onClick={()=>void smoke()}>Test automatic save (no AI cost)</button> <button disabled={busy||!canStart||!storageOK||!saved.some(r=>r.kind==='test'&&r.state==='complete'&&r.total_bytes>0)} onClick={()=>void start()}>Start full Awaken recording</button> <button disabled={!busy} onClick={()=>abort.current?.abort()}>Stop and preserve recording</button>{file&&<p><audio controls src={file}/><a download="SAI-Stone-Awaken-full-conversation.webm" href={file}>Save recorded conversation</a></p>}{transcript&&<p><a download="SAI-Stone-Awaken-full-transcript.json" href={transcript}>Save conversation text</a></p>}<h2>Automatically saved recordings</h2><button disabled={busy} onClick={()=>void refresh()}>Refresh saved recordings</button>{saved.length===0&&<p>No saved recordings yet.</p>}{saved.map(r=><p key={r.id}>{r.kind==='test'?'Storage test':'Awaken conversation'} — {r.state==='recording'?'In progress or interrupted':r.state} — {new Date(r.created_at).toLocaleString()} — {r.total_bytes.toLocaleString()} bytes {r.total_bytes>0&&<a href={storage+'?id='+r.id} download>Download saved audio</a>}</p>)}<div>{turns.map((t,i)=><p key={i}><strong>{t.role==='assistant'?'Stone':'Daniel'}:</strong> {t.content}</p>)}</div></section>
}

// No private recordings or curriculum are rendered until the server verifies the renewed actor.
export function AwakenSessionRecovery(){
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 async function recover(){
  setBusy(true);setError(false);
  try{await ensureSession(true);window.location.reload()}
  catch{setError(true);setBusy(false)}
 }
 return <main><h1>Restore your private session</h1><p>Your sign-in needs renewal before saved recordings can be opened.</p><button disabled={busy} onClick={()=>void recover()}>{busy?'Renewing session…':'Renew session'}</button>{error&&<p role="alert">Renewal was unavailable. <a href="/sign-in?next=%2Fsai%2Fawaken-conversation">Sign in again</a>.</p>}</main>
}
