import { captureStoneSpeech, configuredLiveGuideVoice, STONE_VOICE } from '../services/agent-x-live-stone.mjs';
import { diagnosticDeadline, diagnosticSpeechStarted } from '../services/stone-awaken-recording.mjs';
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
  // Only wording failures can merit a separately reserved replay. Network,
  // provider rejection, safety and accounting failures are not retried here.
  return {kind:'provider_error' as const,retryable:['live_capture_timeout_mismatch','live_capture_transcript_mismatch','verification_word_mismatch'].includes(stage),...(stage==='verification_word_mismatch'?{splitWavRetry:true}:{})};
};
export function createLiveStoneRenderer(apiKey:string,fetcher:typeof fetch=fetch,observeVerification?: (sample:Readonly<{transcript:string;bytes:Uint8Array;matches:boolean}>)=>void):VoiceDependencies['renderer']{
  const diagnosticUntil=diagnosticDeadline();
  return {diagnosticUntil,async render(text){
    if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||!apiKey||!text.trim()||text.length>300)return {kind:'provider_error'};
    let stage='live_capture';
    const diagnostic=diagnosticUntil>0&&diagnosticDeadline()===diagnosticUntil;
    try{
      // Preserve the already-tested exact-caption fast path. If the captions
      // disagree after actual speech has finished, a longer quiet tail may
      // return a candidate to the independent WAV transcription gate below.
      // The separate historical diagnostic keeps its original capture behavior.
      const wav=await captureStoneSpeech(text,{voice:diagnostic?STONE_VOICE:configuredLiveGuideVoice(),connect:()=>connectLiveProvider(apiKey),match:diagnostic?diagnosticSpeechStarted:sameSpokenWords,...(diagnostic?{tailMs:3000,timeoutMs:50000}:{mismatchTailMs:4000})});
      stage='verification_prepare';
      const bytes=new Uint8Array(wav);
      if(diagnostic){
        if(diagnosticDeadline()!==diagnosticUntil)return failure('diagnostic_expired');
        console.warn('SAI Stone diagnostic: both word comparisons bypassed');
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
      const matches=sameSpokenWords(text,result.text);
      // Only the authenticated fixed-source operator diagnostic supplies an observer.
      // Never log or persist this evidence in participant conversations.
      observeVerification?.({transcript:result.text,bytes:bytes.slice(),matches});
      if(!matches)return failure('verification_word_mismatch');
      return {kind:'success',verified:true,transcript:text,bytes,usage:{inputCharacters:text.length,outputBytes:bytes.length}};
    }catch(error){const failed=failure(stage==='live_capture'?captureFailureStage(error):stage);return diagnostic?{kind:'provider_error'}:failed;}
  }};
}
