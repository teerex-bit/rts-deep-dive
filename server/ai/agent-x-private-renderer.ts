import { requestPrivateTranscription } from './agent-x-transcription-provider';
import type { VoiceDependencies } from '../services/agent-x-voice/private-voice-session.mjs';

// The Dec 21 recordings used this exact synthesis model and voice.
// Independent speech recognition must agree before playback is released.
// A recognizer is an imperfect fidelity check; it is not proof of human hearing.
const words=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function createPrivateRenderer(apiKey:string,fetcher:typeof fetch=fetch):VoiceDependencies['renderer']{
  return {async render(text){
    if(process.env.VERCEL_ENV!=='preview'||!apiKey||!text.trim()||text.length>300)return {kind:'provider_error'};
    try{
      const response=await fetcher('https://api.openai.com/v1/audio/speech',{
        method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000),
        body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'coral',input:text,response_format:'mp3',instructions:'Speak naturally, warmly, and conversationally, with meaningful pauses and restrained emphasis. Speak all supplied words without adding, deleting or paraphrasing any.'})
      });
      if(!response.ok)return {kind:'provider_error'};
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes.length<32||bytes.length>2000000)return {kind:'provider_error'};
      const form=new FormData();form.append('model','gpt-transcribe');form.append('file',new Blob([bytes],{type:'audio/mpeg'}),'guide.mp3');
      const verification=await requestPrivateTranscription(fetcher,apiKey,form,AbortSignal.timeout(45000));
      if(!verification.ok)return {kind:'provider_error'};
      const result=await verification.json() as {text?:unknown};
      if(typeof result.text!=='string'||!words(text)||words(text)!==words(result.text))return {kind:'provider_error'};
      // The verified spoken words match; retain the original display punctuation.
      return {kind:'success',verified:true,transcript:text,bytes,usage:{inputCharacters:text.length,outputBytes:bytes.length}};
    }catch{return {kind:'provider_error'};}
  }};
}
