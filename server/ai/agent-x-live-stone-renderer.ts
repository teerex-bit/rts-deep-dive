import { captureStoneSpeech } from '../services/agent-x-live-stone.mjs';
import { connectLiveProvider } from '../services/agent-x-live-provider.mjs';
import { sameSpokenWords } from './agent-x-private-renderer';
import { requestPrivateTranscription } from './agent-x-transcription-provider';
import type { VoiceDependencies } from '../services/agent-x-voice/private-voice-session.mjs';

// Candidate only. Independent speech verification remains the default.
// A founder-authorized, time-limited private diagnostic may deliver unverified speech;
// provider captions are not independent proof.
// Only fixed diagnostic labels cross the logging boundary. Never log raw
// error strings, provider frames, guide text, or transcripts.
function captureFailureStage(error:unknown):string{
  const detail=error instanceof Error?error.message:'';
  switch(detail){
    case 'Live speech timeout: session not started':return 'live_capture_timeout_start';
    case 'Live speech timeout: no audio':return 'live_capture_timeout_audio';
    case 'Live speech timeout: no transcript':return 'live_capture_timeout_transcript';
    case 'Live speech timeout: transcript mismatch':return 'live_capture_timeout_mismatch';
    case 'Live speech timeout: stream not quiet':return 'live_capture_timeout_quiet';
    case 'Live speech timeout: close acknowledgment':
    case 'Live close not acknowledged':return 'live_capture_close_ack';
    case 'Live provider rejected session':return 'live_capture_provider_error';
    case 'Live socket failed':return 'live_capture_socket_error';
    case 'Live socket closed':
    case 'Live closed early':return 'live_capture_socket_closed';
    case 'Unexpected delegation':return 'live_capture_delegation';
    case 'Live input overflow':return 'live_capture_input_overflow';
    case 'Invalid audio frame':
    case 'Invalid PCM.':
    case 'Audio bound':return 'live_capture_audio_invalid';
    case 'Invalid transcript':return 'live_capture_transcript_invalid';
    case 'Unexpected Live event':return 'live_capture_event_invalid';
    case 'Transcript mismatch':return 'live_capture_transcript_mismatch';
    default:return 'live_capture_other';
  }
}
const failure=(stage:string,status?:number)=>{
  // Fixed stage labels only; never log guide passages, transcripts, or credentials.
  console.warn('SAI Stone voice render failed:',stage,status??'');
  return {kind:'provider_error' as const};
};
export function createLiveStoneRenderer(apiKey:string,fetcher:typeof fetch=fetch):VoiceDependencies['renderer']{
  const diagnosticUntil=Number(process.env.RTS_AGENT_X_STONE_DIAGNOSTIC_UNTIL??0);
  return {diagnosticUntil,async render(text){
    if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||!apiKey||!text.trim()||text.length>300)return {kind:'provider_error'};
    let stage='live_capture';
    try{
      const wav=await captureStoneSpeech(text,{connect:()=>connectLiveProvider(apiKey),match:sameSpokenWords});
      stage='verification_prepare';
      const bytes=new Uint8Array(wav);
      if(Number.isFinite(diagnosticUntil)&&diagnosticUntil>Date.now()&&diagnosticUntil-Date.now()<=3_600_000){
        console.warn('SAI Stone diagnostic: independent audio checker bypassed');
        return {kind:'success',verified:false,diagnostic:true,transcript:text,bytes,usage:{inputCharacters:text.length,outputBytes:bytes.length}};
      }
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
    }catch(error){return failure(stage==='live_capture'?captureFailureStage(error):stage);}
  }};
}
