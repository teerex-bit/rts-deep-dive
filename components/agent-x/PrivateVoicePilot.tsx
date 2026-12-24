'use client';
import { useCallback,useEffect,useRef,useState } from 'react';
import { AgentXVoiceScreen } from './AgentXVoiceScreen';
import { createPrivateVoiceSocket } from './private-voice-socket.mjs';
import { createPrivateMicrophone } from './private-microphone.mjs';
import { makeDemoBrowserTrace,type DemoDetails } from './demo-browser-trace.mjs';
import { encodePrivatePcm } from './private-pcm.mjs';

async function transcribe(audio:Blob,signal:AbortSignal){
  let wav:Blob;
  if(audio.type==='audio/wav'){wav=audio;}else{
    const context=new AudioContext();
    let data:AudioBuffer;
    try{data=await context.decodeAudioData(await audio.arrayBuffer());}
    finally{await context.close().catch(()=>{});}
    wav=new Blob([encodePrivatePcm(data)],{type:'audio/wav'});
  }
  if(signal.aborted)throw new Error('Cancelled');
  const response=await fetch('/api/agent-x/private/transcribe',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'audio/wav'},body:wav,signal});
  if(!response.ok)throw new Error('Speech input unavailable');
  const body=await response.json() as {text?:unknown};
  if(typeof body.text!=='string')throw new Error('Speech input unavailable');
  return body.text;
}
export function PrivateVoicePilot({stone=false,diagnosticUntil=0,returning=false,demoOwner}:{stone?:boolean;diagnosticUntil?:number;returning?:boolean;demoOwner?:string}={}){
  const [pending,setPending]=useState(false);
  const [error,setError]=useState(false);
  const traceRef=useRef<ReturnType<typeof makeDemoBrowserTrace>|null>(null);
  const [demo,setDemo]=useState(false);
  const [traceError,setTraceError]=useState(false);
  useEffect(()=>{
    if(!demoOwner||diagnosticUntil>Date.now())return;
    try{
      traceRef.current=makeDemoBrowserTrace(window.sessionStorage,demoOwner);
      if(traceRef.current.active()){
        setDemo(true);
        if(!traceRef.current.add('authenticated_entry',{returning}))setTraceError(true);
      }
    }catch{setTraceError(true);}
  },[demoOwner,diagnosticUntil,returning]);
  const trace=useCallback((event:string,details:DemoDetails={})=>{
    const log=traceRef.current;
    if(log?.active()&&!log.add(event,details))setTraceError(true);
  },[]);
  function enableDemo(){
    if(!traceRef.current?.start()){setTraceError(true);return;}
    setDemo(true);trace('demo_started',{returning});
  }
  function downloadDemo(){
    const evidence=traceRef.current?.read();if(!evidence)return;
    const link=document.createElement('a');
    const url=URL.createObjectURL(new Blob([JSON.stringify(evidence,null,2)],{type:'application/json'}));
    link.href=url;link.download='SAI-live-demo-trace.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function signOut(){
    setPending(true);setError(false);trace('sign_out_requested');
    try{
      const response=await fetch('/auth/callback?action=sign-out',{method:'POST',credentials:'same-origin',headers:{Accept:'application/json'},cache:'no-store'});
      if(!response.ok)throw new Error('Sign out failed');
      trace('sign_out_success');window.location.replace('/sign-in');
    }catch{trace('sign_out_failed');setError(true);setPending(false);}
  }
  return <><div><button type="button" disabled={pending} onClick={signOut}>{pending?'Signing out…':'Sign out'}</button>{error&&<p role="alert">Unable to sign out. Please try again.</p>}</div>{demoOwner&&diagnosticUntil<=Date.now()&&<aside>{demo?<><p>Demo logging is on. Your transcript and interaction events remain in this tab across sign-out and sign-in. Download the trace after the test; share it only if you wish.</p><button type="button" onClick={downloadDemo}>Download demo trace</button><button type="button" onClick={()=>{traceRef.current?.clear();setDemo(false);setTraceError(false);}}>Stop and clear demo log</button></>:<button type="button" onClick={enableDemo}>Enable demo logging</button>}{traceError&&<p role="alert">The demo trace could not be saved completely. Download any available trace before leaving this tab.</p>}</aside>}<AgentXVoiceScreen onTrace={demo?trace:undefined} returning={returning} diagnosticUntil={stone?diagnosticUntil:0} makeSocket={stone?options=>createPrivateVoiceSocket({...options,candidate:'stone',demoTrace:demo}):undefined} makeMicrophone={()=>createPrivateMicrophone({maxDurationMs:15000})} transcribe={transcribe} handsFree={stone}/></>;}




