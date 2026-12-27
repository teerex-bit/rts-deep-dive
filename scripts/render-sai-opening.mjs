// Isolated, one-shot operator asset render; never run during participant use.
// The existing private pilot ledger is reserved by the operator before this
// exact preview commit is armed. This has no access to participant data.
import WebSocket from 'ws';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {PARTICIPANT_OPENING_COPY} from '../server/services/agent-x-native-live-client.mjs';

if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-opening-render-20261227'||!process.env.VERCEL_GIT_COMMIT_SHA||process.env.RTS_SAI_OPENING_RENDER_SHA!==process.env.VERCEL_GIT_COMMIT_SHA){
 console.log('SAI_OPENING_RENDER_NOT_ARMED');
 process.exit(0);
}
if(!process.env.OPENAI_API_KEY)throw Error('Provider configuration missing');
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const RATE=24000,MAX_BYTES=RATE*2*24;
const silence=Buffer.alloc(4800).toString('base64');
function voiceActivity(chunk){
 let energy=0;for(let i=0;i+1<chunk.length;i+=2){const v=chunk.readInt16LE(i);energy+=v*v;}
 return chunk.length>0&&Math.sqrt(energy/(chunk.length/2))>90;
}
function wav(pcm){
 // Preserve natural phrase endings, trimming only long quiet tails.
 let lastVoiced=0;const frameBytes=RATE*2/50;
 for(let i=0;i<pcm.length;i+=frameBytes){const frame=pcm.subarray(i,i+frameBytes);if(voiceActivity(frame))lastVoiced=i+frame.length;}
 if(lastVoiced===0)throw Error('No voiced audio');
 pcm=pcm.subarray(0,Math.min(pcm.length,lastVoiced+RATE*2*0.3));
 const h=Buffer.alloc(44);
 h.write('RIFF',0);h.writeUInt32LE(pcm.length+36,4);h.write('WAVEfmt ',8);
 h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(RATE,24);
 h.writeUInt32LE(RATE*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);
 return Buffer.concat([h,pcm]);
}
function renderClip(which,words){
 return new Promise((resolve,reject)=>{
  const socket=new WebSocket('wss://api.openai.com/v1/live/sessions',{headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY},handshakeTimeout:10000,maxPayload:1024*1024,perMessageDeflate:false});
  let started=false,closing=false,done=false,failed=null,raw='',bytes=0,lastVoiced=0,lastText=0,voiceFrames=0;
  const chunks=[];let ticker,drain;
  const deadline=setTimeout(()=>close('render deadline'),24000);
  const finish=(closed)=>{
   if(done)return;done=true;clearTimeout(deadline);clearTimeout(drain);clearInterval(ticker);
   try{socket.terminate()}catch{}
   if(!closed||failed||normalize(raw)!==normalize(words)||!voiceFrames||bytes<4800||bytes>MAX_BYTES){
    // Only generic generated text from this isolated voice test is safe to print.
    console.error('SAI_OPENING_RENDER_FAILED',JSON.stringify({clip:which,closed,reason:failed??'transcript or audio mismatch',transcript:raw.slice(0,200),bytes}));
    reject(Error('Fixed opening render not confirmed: '+which));return;
   }
   try{resolve({audio:wav(Buffer.concat(chunks)),transcript:raw.trim()});}catch(e){reject(e);}
  };
  function close(reason=null){
   if(reason)failed=reason;
   if(done||closing)return;closing=true;clearInterval(ticker);
   if(!started){finish(false);return;}
   try{socket.send(JSON.stringify({type:'session.close',event_id:randomUUID()}));drain=setTimeout(()=>finish(false),8000);}catch{finish(false);}
  }
  socket.on('open',()=>{
   const script='Read exactly this single line once, naturally and warmly, with Sai pronounced like sigh. Say no other words before or after it. Then be silent. Line: '+JSON.stringify(words);
   socket.send(JSON.stringify({type:'session.start',event_id:randomUUID(),session:{model:'gpt-live-1.1',store:false,instructions:'You are rendering a fixed RTS guide welcome clip for an operator, not conversing with a participant. '+script,audio:{format:{type:'audio/pcm',rate:RATE},output:{voice:'gleam'}},delegation:{type:'client'},input:[{type:'message',role:'developer',content:[{type:'input_text',text:'Speak this exact line now, one time: '+words}]}]}}));
  });
  socket.on('message',(payload,binary)=>{
   if(done||binary)return;
   try{
    const e=JSON.parse(payload.toString());
    if(e.type==='session.closed'){finish(true);return;}
    if(e.type==='error'){close('provider error');return;}
    if(e.type==='session.started'&&!started){
     started=true;
     ticker=setInterval(()=>{
      if(done||closing)return;
      const now=Date.now();
      if(normalize(raw)===normalize(words)&&lastVoiced&&now-lastVoiced>=1400&&now-lastText>=1400){close();return;}
      try{socket.send(JSON.stringify({type:'session.input_audio.append',audio:silence}));}catch{close('silence transport failed');}
     },100);
    }else if(e.type==='session.output_audio.delta'&&typeof e.delta==='string'){
     const chunk=Buffer.from(e.delta,'base64');
     if(chunk.length%2||bytes+chunk.length>MAX_BYTES){close('audio bound exceeded');return;}
     bytes+=chunk.length;chunks.push(chunk);if(voiceActivity(chunk)){lastVoiced=Date.now();voiceFrames++;}
    }else if(e.type==='session.output_transcript.delta'&&typeof e.delta==='string'){
     raw+=e.delta;lastText=Date.now();
     if(raw.length>300){close('transcript bound exceeded');return;}
     const partial=normalize(raw);
     if(partial&&!normalize(words).startsWith(partial)){close('unexpected spoken words');}
    }else if(e.type==='session.input_transcript.delta'&&e.delta?.trim()){close('unexpected input');}
   }catch{close('invalid provider event');}
  });
  socket.on('error',()=>{failed='transport error';finish(false);});
  socket.on('close',()=>finish(false));
 });
}
const output='public/sai/opening-export';
await mkdir(output,{recursive:true});
const manifest={model:'gpt-live-1.1',voice:'gleam',clips:{}};
for(const [name,words] of Object.entries(PARTICIPANT_OPENING_COPY)){
 const result=await renderClip(name,words);
 const sha256=createHash('sha256').update(result.audio).digest('hex');
 const data=result.audio.toString('base64'),count=Math.ceil(data.length/8192);
 for(let part=0;part<count;part++)await writeFile(output+'/'+name+'-'+part+'.txt',data.slice(part*8192,(part+1)*8192));
 manifest.clips[name]={transcript:result.transcript,bytes:result.audio.length,sha256,parts:count,duration:(result.audio.length-44)/(RATE*2)};
 console.log('SAI_OPENING_RENDER_CONFIRMED',JSON.stringify({name,...manifest.clips[name]}));
}
await writeFile(output+'/manifest.json',JSON.stringify(manifest));
console.log('SAI_OPENING_EXPORT_READY');
