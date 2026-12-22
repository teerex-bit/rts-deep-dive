// Isolated founder-only, no curriculum or guide progress. Server owns both
// the paid connection and its deadline; the browser can send audio, not API commands.
export const LIVE_MODEL='gpt-live-1.2';
export const LIVE_VOICE='vesper';
export const LIVE_DURATION_MS=120000;
export const LIVE_RESERVATION_MICROUSD=200000;
export const LIVE_SAMPLE="Welcome to RTS. I'm SAI, your AI chat guide. The curriculum is already fixed. You can speak up at any time. Just say hold on, pause, or ask your question.";
const spoken=LIVE_SAMPLE.replace(/\bSAI\b/g,'Sigh');
const instructions="You are SAI (pronounced sigh, rhymes with high), the live AI voice being evaluated by the founder of Reforming the Soul. Speak with a warm, low, natural English male voice: everyday conversation, fluid pacing and varied inflection, never a solemn reading voice. Listen while talking. When the caller says hold on, pause, stop or asks a question, stop promptly and listen; distinguish a brief mm-hmm from a question. This is only a private voice audition, not the Formation curriculum. Do not teach, claim to be delivering the curriculum, change progress, give spiritual advice, or invent RTS material. Discuss delivery and testing only. When the caller asks to hear the fixed test passage, delegate to the application, then read the returned passage exactly without additions or paraphrase.";
export function liveStartMessage(){
  return {type:'session.start',session:{model:LIVE_MODEL,store:false,speech_eagerness:'low',instructions,audio:{format:{type:'audio/pcm',rate:24000},output:{voice:LIVE_VOICE}},delegation:{type:'client'},input:[{type:'message',role:'developer',content:[{type:'input_text',text:"Greet the caller now in English: Welcome. I'm Sigh, the new live AI voice for RTS. This is a short voice test, not a formation session. Please interrupt me at any time and tell me how I sound. You can also ask me to read the fixed test passage. Then listen."}]}]}};
}
function normalized(text){return text.normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\bs a i\b/g,'sigh').replace(/\bsai\b/g,'sigh').replace(/\br t s\b/g,'rts');}
export function containsSample(text){const expected=normalized(LIVE_SAMPLE);return (' '+normalized(text)+' ').includes(' '+expected+' ');}
export function attachLiveAudition(client,{apiKey,authorize,reserve,connectProvider,durationMs=LIVE_DURATION_MS,setTimer=setTimeout,clearTimer=clearTimeout}){
  let state='consent',provider=null,reservation=null,deadline=null,drain=null,authTimer=null,consentTimer=null,closed=false,settled=false,providerDispatched=false;
  let sampleRequested=false,sampleTranscript='',sampleMatched=false,delegations=new Set();
  let inBytes=0,byteWindow=Date.now(),lastUserEnd=0;
  function send(value){if(client.readyState!==1||closed)return;try{client.send(JSON.stringify(value));}catch{void close('connection_lost');}}
  function providerSend(message){if(provider?.readyState===1){try{provider.send(JSON.stringify(message));return true;}catch{}}return false;}
  async function settle(outcome,usage=null){if(settled||!reservation)return;settled=true;try{await reservation.settle({kind:outcome,usage});}catch{console.warn('SAI Live: budget settlement unavailable');}}
  function finish(reason,outcome='provider_error',usage=null){
    if(closed)return;closed=true;state='closed';
    clearTimer(deadline);clearTimer(drain);clearTimer(authTimer);clearTimer(consentTimer);
    if(client.readyState===1){try{client.send(JSON.stringify({type:'ended',reason}));}catch{}try{client.close(1000);}catch{}}
    try{provider?.terminate();}catch{}
    void settle(outcome,usage);
    sampleTranscript='';delegations.clear();
  }
  async function close(reason){
    if(closed||state==='closing')return;
    state='closing';clearTimer(deadline);clearTimer(authTimer);clearTimer(consentTimer);
    if(!providerDispatched){finish(reason,'not_dispatched');return;}
    if(providerSend({type:'session.close'})){
      // No new audio or backend work while final usage drains.
      drain=setTimer(()=>finish(reason),5000);
    }else finish(reason);
  }
  function runAuth(){
    if(closed||state==='closing')return;
    authTimer=setTimer(async()=>{let allowed=false;try{allowed=await authorize();}catch{}if(!allowed){void close('authentication_required');return;}runAuth();},15000);
  }
  function handleProvider(raw,isBinary){
    if(closed||isBinary){void close('provider_error');return;}
    let e;try{e=JSON.parse(Buffer.from(raw).toString('utf8'));}catch{void close('provider_error');return;}
    if(e.type==='session.closed'){
      const seconds=e.usage?.seconds;
      finish('ended',typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0?'success':'provider_error',typeof seconds==='number'?{seconds}:null);return;
    }
    if(state==='closing')return;
    if(e.type==='error'){console.warn('SAI Live provider rejected event:',String(e.error?.code??'unknown').replace(/[^A-Za-z0-9_-]/g,'').slice(0,80));void close('provider_error');return;}
    if(e.type==='session.started'&&state==='connecting'){state='ready';send({type:'ready',durationMs});return;}
    if(state!=='ready')return;
    if(e.type==='session.output_audio.delta'&&typeof e.delta==='string'){
      const audio=Buffer.from(e.delta,'base64');
      if(!audio.length||audio.length%2||audio.length>96000||client.bufferedAmount>192000){void close('audio_overflow');return;}
      try{if(client.readyState===1)client.send(audio,{binary:true});}catch{void close('connection_lost');}
    }else if(e.type==='session.output_transcript.delta'&&typeof e.delta==='string'&&e.delta.length<=4000){
      send({type:'caption',text:e.delta,startMs:Number(e.start_ms)||0,endMs:Number(e.end_ms)||0});
      if(sampleRequested&&!sampleMatched){sampleTranscript=(sampleTranscript+e.delta).slice(-12000);if(containsSample(sampleTranscript)){sampleMatched=true;send({type:'sample_match'});}}
    }else if(e.type==='session.input_transcript.delta'&&typeof e.delta==='string'){
      // Transmission has no VAD event. Native Live handles turn-taking;
      // captions locally reset after substantial caller speech, not each word.
      if(Number(e.end_ms)>lastUserEnd){lastUserEnd=Number(e.end_ms);send({type:'caller',endMs:lastUserEnd});}
    }else if(e.type==='session.delegation.created'&&e.delegation?.target==='client'&&typeof e.delegation.id==='string'&&e.delegation.id.length<=256){
      if(delegations.has(e.delegation.id))return;
      if(delegations.size>=8){void close('test_limit');return;}
      delegations.add(e.delegation.id);
      sampleRequested=true;sampleMatched=false;sampleTranscript='';send({type:'sample_requested'});
      // The backend result is fixed, held outside the voice model and never
      // a generated curriculum reply. This is the discriminating fidelity trial.
      providerSend({type:'session.instructions.append',event_id:'sample-'+delegations.size,delegation_id:e.delegation.id,content:'Say the following test passage exactly, no additional words: '+spoken+' Then stop and await the caller.'});
    }else if(e.type==='session.usage.updated'&&Number(e.usage?.seconds)>durationMs/1000+15){void close('test_limit');}
  }
  async function start(){
    if(state!=='consent')return;state='reserving';clearTimer(consentTimer);
    let allowed=false;try{allowed=await authorize();}catch{}
    if(closed)return;
    if(!allowed){finish('authentication_required','not_dispatched');return;}
    try{reservation=await reserve();}catch{}
    if(!reservation){finish('budget_blocked','not_dispatched');return;}
    if(closed){void settle('not_dispatched');return;}
    state='connecting';
    deadline=setTimer(()=>void close('time_limit'),durationMs);
    try{
      // The primary WebSocket is server-owned; losing this function/browser
      // cannot leave an independent browser-to-provider session running.
      provider=connectProvider(apiKey);providerDispatched=true;
      provider.on('open',()=>{if(state!=='connecting'){void close('connection_lost');return;}if(!providerSend(liveStartMessage()))void close('provider_error');});
      provider.on('message',handleProvider);
      provider.on('error',()=>{finish('provider_error');});
      provider.on('close',()=>{finish('provider_closed');});
      runAuth();
    }catch{finish('provider_error');}
  }
  consentTimer=setTimer(()=>finish('consent_timeout','not_dispatched'),15000);
  client.on('message',(raw,isBinary)=>{
    if(closed)return;
    if(isBinary){
      if(state!=='ready')return;
      const bytes=Buffer.from(raw);
      if(Date.now()-byteWindow>=1000){byteWindow=Date.now();inBytes=0;}
      inBytes+=bytes.length;
      if(!bytes.length||bytes.length%2||bytes.length>9600||inBytes>96000||provider?.bufferedAmount>192000){void close('audio_overflow');return;}
      if(!providerSend({type:'session.input_audio.append',audio:bytes.toString('base64')}))void close('connection_lost');
      return;
    }
    let text;try{if(Buffer.byteLength(raw)>128)throw Error();text=Buffer.from(raw).toString('utf8');}catch{void close('invalid_message');return;}
    if(text==='begin'&&state==='consent'){void start();return;}
    if(text==='end'){void close('ended');return;}
    void close('invalid_message');
  });
  client.on('close',()=>void close('connection_lost'));
  client.on('error',()=>void close('connection_lost'));
  return ()=>void close('ended');
}
