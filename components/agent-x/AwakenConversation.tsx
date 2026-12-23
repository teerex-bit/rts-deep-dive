'use client';
import { useRef,useState } from 'react';
type Turn={role:'assistant'|'user';content:string};
type Signed={history:Turn[];token:string};
const endpoint='/api/agent-x/private/awaken-conversation';
export function AwakenConversation(){
 const [status,setStatus]=useState('Ready'),[turns,setTurns]=useState<Turn[]>([]),[busy,setBusy]=useState(false),[file,setFile]=useState<string|null>(null),[transcript,setTranscript]=useState<string|null>(null);
 const abort=useRef<AbortController|null>(null),running=useRef(false);
 async function start(){
 if(running.current)return;running.current=true;setBusy(true);setFile(null);setTranscript(null);setTurns([]);
 const ac=new AudioContext();await ac.resume();const dest=ac.createMediaStreamDestination();
 const mixer=ac.createGain();mixer.connect(dest);mixer.connect(ac.destination);
 const rec=new MediaRecorder(dest.stream,{mimeType:MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm'});
 const data:Blob[]=[];let previous:Signed|undefined;let nextTime=ac.currentTime;let began=false;let complete=false;
 const controller=new AbortController();abort.current=controller;rec.ondataavailable=e=>{if(e.data.size)data.push(e.data)};
 const post=(body:unknown)=>fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
 function play(buffer:AudioBuffer){if(!began){rec.start(1000);began=true}const node=ac.createBufferSource();node.buffer=buffer;node.connect(mixer);nextTime=Math.max(ac.currentTime+.05,nextTime);node.start(nextTime);nextTime+=buffer.duration;}
 function playPCM(delta:string){const b=atob(delta);if(b.length%2)throw Error('bad PCM');const buf=ac.createBuffer(1,b.length/2,24000),d=buf.getChannelData(0);for(let j=0;j<d.length;j++){let n=b.charCodeAt(j*2)|(b.charCodeAt(j*2+1)<<8);if(n>=32768)n-=65536;d[j]=n/32768}play(buf)}
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 try{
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
  complete=true;setStatus('Awaken recording completed');
 }catch(e){setStatus('Recording stopped: '+(e instanceof Error?e.message:'unavailable'))}
 finally{
  if(began){const finished=new Promise<void>(r=>{rec.onstop=()=>r()});rec.stop();await finished;setFile(URL.createObjectURL(new Blob(data,{type:'audio/webm'})))}
  if(previous)setTranscript(URL.createObjectURL(new Blob([JSON.stringify({complete,participant:'Fictional independent participant Daniel; model received conversation history text only',checker:'disabled; speech fidelity unverified',history:previous.history},null,2)],{type:'application/json'})));
  await ac.close();abort.current=null;running.current=false;setBusy(false)
 }
 }
 return <section><p role="status">{status}</p><button disabled={busy} onClick={()=>void start()}>Start full Awaken recording</button> <button disabled={!busy} onClick={()=>abort.current?.abort()}>Stop and preserve recording</button>{file&&<p><audio controls src={file}/><a download="SAI-Stone-Awaken-full-conversation.webm" href={file}>Save recorded conversation</a></p>}{transcript&&<p><a download="SAI-Stone-Awaken-full-transcript.json" href={transcript}>Save conversation text</a></p>}<div>{turns.map((t,i)=><p key={i}><strong>{t.role==='assistant'?'Stone':'Daniel'}:</strong> {t.content}</p>)}</div></section>
}
