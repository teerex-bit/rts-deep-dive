'use client';
import { AgentXVoiceScreen } from './AgentXVoiceScreen';
import { createPrivateVoiceSocket } from './private-voice-socket.mjs';
import { createPrivateMicrophone } from './private-microphone.mjs';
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
export function PrivateVoicePilot({stone=false,diagnosticUntil=0}:{stone?:boolean;diagnosticUntil?:number}={}){return <AgentXVoiceScreen diagnosticUntil={stone?diagnosticUntil:0} makeSocket={stone?options=>createPrivateVoiceSocket({...options,candidate:'stone'}):undefined} makeMicrophone={()=>createPrivateMicrophone({maxDurationMs:15000})} transcribe={transcribe} handsFree={stone}/>;}

