import { captureStoneSpeech } from '../services/agent-x-live-stone.mjs';
import { connectLiveProvider } from '../services/agent-x-live-provider.mjs';
import { sameSpokenWords } from './agent-x-private-renderer';
import { requestPrivateTranscription } from './agent-x-transcription-provider';
import type { VoiceDependencies } from '../services/agent-x-voice/private-voice-session.mjs';

// Candidate only. Keep independent speech verification and the guide's
// playback acknowledgements; don't substitute provider captions for proof.
const failure=(stage:string,status?:number)=>{
  // Fixed stage labels only; never log guide passages, transcripts, or credentials.
  console.warn('SAI Stone voice render failed:',stage,status??'');
  return {kind:'provider_error' as const};
};
export function createLiveStoneRenderer(apiKey:string,fetcher:typeof fetch=fetch):VoiceDependencies['renderer']{
  return {async render(text){
    if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||!apiKey||!text.trim()||text.length>300)return {kind:'provider_error'};
    let stage='live_capture';
    try{
      const wav=await captureStoneSpeech(text,{connect:()=>connectLiveProvider(apiKey),match:sameSpokenWords});
      stage='verification_prepare';
      const bytes=new Uint8Array(wav);
      const form=new FormData();
      form.append('model','gpt-transcribe');form.append('response_format','json');
      form.append('prompt','Vocabulary includes SAI (the guide name, pronounced sigh), RTS, Reforming the Soul, and AI. Transcribe every spoken word faithfully.');
      form.append('file',new Blob([bytes.buffer],{type:'audio/wav'}),'guide.wav');
      stage='verification_request';
      const check=await requestPrivateTranscription(fetcher,apiKey,form,AbortSignal.timeout(20000));
      if(!check.ok)return failure('verification_http',check.status);
      stage='verification_decode';
      const result=await check.json() as {text?:unknown};
      if(typeof result.text!=='string')return failure('verification_format');
      if(!sameSpokenWords(text,result.text))return failure('verification_word_mismatch');
      return {kind:'success',verified:true,transcript:text,bytes,usage:{inputCharacters:text.length,outputBytes:bytes.length}};
    }catch{return failure(stage);}
  }};
}
