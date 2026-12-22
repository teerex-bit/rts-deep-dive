import { requestPrivateTranscription } from './agent-x-transcription-provider';
import type { VoiceDependencies } from '../services/agent-x-voice/private-voice-session.mjs';

// Keep the Dec 21 synthesis model; the founder selected Onyx for this live pilot.
// Independent speech recognition must agree before playback is released.
// A recognizer is an imperfect fidelity check; it is not proof of human hearing.
function words(s:string){
  return s.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
    .replace(/\br t s\b/g,'rts').replace(/\ba i\b/g,'ai').replace(/\bs a i\b/g,'sai').split(/\s+/).filter(Boolean);
}
// Speech recognizers can spell acronyms as individual letters or transcribe
// SAI's name phonetically. Accept only those explicit sound equivalents;
// never accept an omitted or substituted ordinary word.
export function sameSpokenWords(expected:string,heard:string){
  const a=words(expected),b=words(heard);
  return a.length>0&&a.length===b.length&&a.every((w,i)=>w===b[i]||(w==='sai'&&b[i]==='sigh'));
}
const failure=(stage:string,status?:number)=>{
  console.warn('SAI voice render failed:',stage,status??'');
  return {kind:'provider_error' as const};
};
export function createPrivateRenderer(apiKey:string,fetcher:typeof fetch=fetch):VoiceDependencies['renderer']{
  return {async render(text){
    if(process.env.VERCEL_ENV!=='preview'||!apiKey||!text.trim()||text.length>300)return {kind:'provider_error'};
    // Preserve the existing reviewed 300-character provider envelope.
    const phonetic=text.replace(/\bSAI\b/gi,'Sigh');
    const speechInput=phonetic.length<=300?phonetic:text;
    try{
      const response=await fetcher('https://api.openai.com/v1/audio/speech',{
        method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000),
        body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'onyx',input:speechInput,response_format:'mp3',instructions:'Speak as a warm, engaged human guide in a smooth, low male voice with a gentle, natural English accent. Use lively, varied pitch, subtle emotional warmth, natural rising and falling intonation, and clear emphasis on important words. Maintain a fluid everyday conversational pace: connect sentences naturally, use only brief punctuation pauses, and do not leave silence at the beginning or end. Avoid monotonous, slow, solemn, robotic or exaggerated delivery. The name SAI (or Sigh) is pronounced exactly like sigh, rhyming with high, never like say. Speak all supplied words without adding, deleting or paraphrasing any.'})
      });
      if(!response.ok)return failure('synthesis_http',response.status);
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes.length<32||bytes.length>2000000)return failure('synthesis_audio_size');
      const form=new FormData();form.append('model','gpt-transcribe');form.append('response_format','json');form.append('prompt','Vocabulary includes SAI (the guide name, pronounced sigh), RTS, Reforming the Soul, and AI. Transcribe the audio faithfully, including every spoken word.');form.append('file',new Blob([bytes],{type:'audio/mpeg'}),'guide.mp3');
      const verification=await requestPrivateTranscription(fetcher,apiKey,form,AbortSignal.timeout(45000));
      if(!verification.ok)return failure('transcription_http',verification.status);
      const result=await verification.json() as {text?:unknown};
      if(typeof result.text!=='string')return failure('transcription_format');
      if(!sameSpokenWords(text,result.text))return failure('transcription_word_mismatch');
      // The verified spoken words match; retain the original display punctuation.
      return {kind:'success',verified:true,transcript:text,bytes,usage:{inputCharacters:text.length,outputBytes:bytes.length}};
    }catch(error){return failure(error instanceof Error&&['AbortError','TimeoutError'].includes(error.name)?'timeout':'transport_or_decode');}
  }};
}
