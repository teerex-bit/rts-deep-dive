import {createHmac,randomUUID} from 'node:crypto';
import {waitUntil} from '@vercel/functions';
import WebSocket from 'ws';
import {privatePilotConfig,verifiedPrivateActor,type PrivatePilotConfig} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {loadAgentXPilotSources} from '../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../server/ai/agent-x-approved-source';
import {blocks} from '../../../../../server/services/awaken-conversation.mjs';
import {awakenPrefill} from '../../../../../server/ai/agent-x-awaken-prefill.mjs';
import {formationPrefill} from '../../../../../server/ai/agent-x-formation-prefill.mjs';
import {agentXSessions,type AgentXSessionKey} from '../../../../../domain/agent-x-sessions';
import {walkthroughEmailAllowed} from '../../../../../server/services/agent-x-walkthrough-auth';
import {nativeLiveConfig,nativeLiveAnswer,nativeLiveOffer} from '../../../../../server/services/agent-x-native-live.mjs';
import {nativeLiveSidebandTransport} from '../../../../../server/ai/agent-x-native-live-sideband.mjs';
import {appendNativeLiveBuffer} from '../../../../../server/ai/agent-x-native-live-buffer.mjs';
import {PROBE_DURATION_MS,PROBE_GUARD_MS,makeProbeClaim,readProbeClaim,runProbeGuard,type ProbeClaim} from '../../../../../server/ai/agent-x-native-live-probe-watchdog.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=180;
const BRANCH='work/sai-buffer-probe-20261224';
const route='/api/agent-x/private/native-live-buffer-probe';
const respond=(body:object,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const secret=(config:PrivatePilotConfig,lane:string)=>createHmac('sha256',config.apiKey).update('rts-sai-probe:'+lane).digest('hex');
async function readSession(config:PrivatePilotConfig,key:AgentXSessionKey){
 const snapshots=await loadAgentXPilotSources(config.database);
 const source=resolveApprovedAgentXSession(key,snapshots.sources);
 const first=key==='awaken'?blocks(source.paragraphs)[0][0]:source.paragraphs.find(p=>p.trim());
 if(!first)throw Error('Approved Awaken unavailable');
 const commands=key==='awaken'?awakenPrefill(source.paragraphs):formationPrefill(key,source.paragraphs,source.practiceAfter);
 if(key==='awaken')commands[commands.length-1].content+=' Before a reflection, gently introduce it and give the participant room to answer.';
 return {first,commands};
}
async function closeSession(config:PrivatePilotConfig,id:string){
 await new Promise<void>((resolve,reject)=>{
  const socket=nativeLiveSidebandTransport(id,config.apiKey,WebSocket) as WebSocket;
  let ended=false;
  const finish=(ok:boolean)=>{if(ended)return;ended=true;clearTimeout(timer);try{socket.terminate()}catch{};ok?resolve():reject(Error('close unconfirmed'))};
  const timer=setTimeout(()=>finish(false),12000);
  socket.on('open',()=>{try{socket.send(JSON.stringify({type:'session.close'}))}catch{finish(false)}});
  socket.on('message',(data,binary)=>{if(binary)return;try{const e=JSON.parse(data.toString());if(e.type==='session.closed')finish(true);else if(e.type==='error')finish(false)}catch{}});
  socket.on('close',()=>finish(false));socket.on('error',()=>finish(false));
 });
}
async function verifySourceVoice(config:PrivatePilotConfig,source:Awaited<ReturnType<typeof readSession>>){
 const sentence=(source.first.match(/^[^.!?]+[.!?]/)?.[0]||source.first).slice(0,160).trim();
 const norm=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const sample=norm(sentence);
 return await new Promise<{ok:boolean;acknowledged:number;audioBytes:number;closed:boolean;phase:string;seconds:number|null}>(resolve=>{
  const socket=new WebSocket('wss://api.openai.com/v1/live/sessions',{headers:{Authorization:'Bearer '+config.apiKey},handshakeTimeout:10000,maxPayload:1024*1024,perMessageDeflate:false});
  let started=false,finished=false,closing=false,failed=false,greeting=false,phase='connect',index=0,pending='',spoken='',rawSpoken='',audioBytes=0,verificationSent=false,verificationAck=false,drain:ReturnType<typeof setTimeout>|undefined,silenceTimer:ReturnType<typeof setInterval>|undefined;
  const finish=(closed:boolean,seconds:number|null=null)=>{
   if(finished)return;finished=true;clearTimeout(deadline);clearTimeout(drain);clearInterval(silenceTimer);try{socket.terminate()}catch{}
   resolve({ok:closed&&!failed&&index===source.commands.length&&verificationAck&&audioBytes>=2400&&spoken.includes(sample),acknowledged:index,audioBytes,closed,phase,seconds});
  };
  const close=()=>{
   if(finished||closing)return;closing=true;clearInterval(silenceTimer);
   if(!started){finish(false);return}
   try{socket.send(JSON.stringify({type:'session.close'}));drain=setTimeout(()=>finish(false),10000)}catch{finish(false)}
  };
  const deadline=setTimeout(()=>{failed=true;close()},45000);
  const silence=Buffer.alloc(4800).toString('base64');
  const sendSilence=()=>{if(!finished&&!closing&&started)try{socket.send(JSON.stringify({type:'session.input_audio.append',audio:silence}))}catch{failed=true;close()}};

  const sendNext=()=>{
   if(closing||finished)return;
   const c=source.commands[index];
   pending=randomUUID();
   if(c){phase='prefill';socket.send(JSON.stringify({...c,event_id:pending}));return}
   phase='voice';verificationSent=true;
   socket.send(JSON.stringify({type:'session.instructions.append',event_id:pending,delegation_id:null,content:'This is a technical verification, without a participant. Read exactly the following approved Awaken opening sentence aloud now, then stay silent: <say>'+sentence+'</say>'}));
  };
  const check=()=>{if(verificationAck&&audioBytes>=2400&&spoken.includes(sample))close()};
  socket.on('open',()=>{
   phase='start';
   try{socket.send(JSON.stringify({type:'session.start',event_id:randomUUID(),session:{model:'gpt-live-1.1',store:false,instructions:'You are SAI, the RTS live formation guide, using approved Awaken source only. This is an operator verification with no participant. Greet briefly as instructed, then wait for the technical verification instruction.',audio:{format:{type:'audio/pcm',rate:24000},output:{voice:'gleam'}},delegation:{type:'client'},input:[{type:'message',role:'developer',content:[{type:'input_text',text:'Begin now in English. Say: Hello, I am SAI. I am preparing Awaken. Then pause and listen.'}]}]}}))}catch{failed=true;close()}
  });
  socket.on('message',(raw,binary)=>{
   if(finished||binary)return;
   try{
    const e=JSON.parse(raw.toString());
    if(e.type==='session.closed'){const seconds=e.usage?.seconds;finish(true,typeof seconds==='number'&&Number.isFinite(seconds)?seconds:null);return}
    if(e.type==='error'){
     failed=true;
     const code=typeof e.error?.code==='string'&&/^[a-z0-9_.-]{1,80}$/i.test(e.error.code)?e.error.code:'unknown';
     const message=typeof e.error?.message==='string'?e.error.message:'';
     const classifications=[['token limit',/token|500/i],['unsupported command',/unsupported|not supported|not allow|unknown event/i],['session state',/session.*(?:not|closed|inactive|ready|running)|not.*session/i],['invalid input',/invalid|malformed|missing|required/i],['rate limit',/rate|quota|budget/i]];
     const classification=classifications.find(([,pattern])=>(pattern as RegExp).test(message))?.[0]||'unclassified';
     phase='provider error during '+phase+' ('+code+'; '+classification+')';
     close();return
    }
    if(closing)return;
    if(e.type==='session.started'&&!started){started=true;phase='greeting';sendSilence();silenceTimer=setInterval(sendSilence,100);return}
    if(started&&!greeting&&e.type==='session.output_audio.delta'&&typeof e.delta==='string'&&e.delta.length){greeting=true;sendNext();return}
    if(e.client_event_id===pending&&(e.type==='session.thinking.appended'||e.type==='session.instructions.appended')){
     if(!verificationSent){index++;sendNext()}else{verificationAck=true;check()}return
    }
    if(verificationSent&&e.type==='session.output_audio.delta'&&typeof e.delta==='string'){audioBytes+=Buffer.from(e.delta,'base64').length;check()}
    if(verificationSent&&e.type==='session.output_transcript.delta'&&typeof e.delta==='string'){rawSpoken=(rawSpoken+e.delta).slice(-4000);spoken=norm(rawSpoken);check()}
   }catch{failed=true;close()}
  });
  socket.on('close',()=>finish(false));socket.on('error',()=>{failed=true;finish(false)});
 });
}

function arm(config:PrivatePilotConfig,claim:ProbeClaim,req:Request){
 const token=makeProbeClaim(claim,secret(config,'guard'));
 const cookie=req.headers.get('cookie');
 waitUntil(runProbeGuard(claim,{
  wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  continueGuard:async()=>{
   const headers:Record<string,string>={'content-type':'application/json','origin':config.trustedOrigin};
   if(cookie)headers.cookie=cookie;
   const r=await fetch(config.trustedOrigin+route,{method:'POST',headers,body:JSON.stringify({action:'guard',token}),signal:AbortSignal.timeout(12000),cache:'no-store'});
   return r.status===202
  },
  close:id=>closeSession(config,id),
  report:status=>console.info('SAI_BUFFER_PROBE_GUARD',status)
 }));
}
export async function POST(req:Request){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!==BRANCH||process.env.RTS_AGENT_X_NATIVE_LIVE_ENABLED!=='1')return respond({kind:'disabled'},404);
 const config=await privatePilotConfig();
 if(!config||new URL(req.url).origin!==config.trustedOrigin||req.headers.get('origin')!==config.trustedOrigin)return respond({kind:'forbidden'},403);
 let b;try{const raw=await req.text();if(raw.length>131072)throw Error();b=JSON.parse(raw)}catch{return respond({kind:'invalid_input'},400)}
 if(b?.action==='guard'){
  const claim=readProbeClaim(b.token,secret(config,'guard'));
  if(!claim)return respond({kind:'forbidden'},403);
  arm(config,claim,req);return respond({kind:'armed'},202);
 }
 const actor=await verifiedPrivateActor(config);
 if(!actor)return respond({kind:'authentication_required'},401);
 const user=await requireActor();
 if(user.id!==actor||!walkthroughEmailAllowed(config,user.email))return respond({kind:'authentication_required'},401);
 if(b?.action==='verify_source'){
  if(user.email?.trim().toLowerCase()!==config.email)return respond({kind:'forbidden'},403);
  let source:Awaited<ReturnType<typeof readSession>>;
  try{source=await readSession(config,'awaken')}catch{return respond({kind:'source_unavailable'},503)}
  const reservation=randomUUID();
  const q=await config.database.query("with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+250000 where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd>=250000 returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',250000 from claimed returning id",[reservation]);
  if(q.rowCount!==1)return respond({kind:'budget_blocked'},403);
  let dispatch=false,confirmed=false;
  try{
   if(await verifiedPrivateActor(config)!==actor)return respond({kind:'authentication_required'},401);
   dispatch=true;
   const result=await verifySourceVoice(config,source);confirmed=result.closed;
   console.info('SAI_AWAKEN_SOURCE_VOICE_VERIFICATION',JSON.stringify(result));
   return respond({kind:'source_voice_verification',...result});
  }catch{return respond({kind:'unavailable'},503)}
  finally{await config.database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null",[reservation,!dispatch?'not_dispatched':confirmed?'success':'unknown']);}
 }
 const selected=agentXSessions.find(s=>s.key===b?.lesson);
 if(!selected)return respond({kind:'invalid_input'},400);
 const key=selected.key;
 if(b?.action==='prefill'){
  const claim=readProbeClaim(b.token,secret(config,'client:'+key));
  if(!claim||claim.actorId!==actor||Date.now()>claim.startedAt+PROBE_DURATION_MS)return respond({kind:'forbidden'},403);
  try{
   const source=await readSession(config,key);
   const result=await appendNativeLiveBuffer(claim.sessionId,{connect:id=>nativeLiveSidebandTransport(id,config.apiKey,WebSocket),commands:source.commands,timeoutMs:20000,maxCommands:32});
   console.info('SAI_AWAKEN_PREFILL',result.acknowledged,Math.round((Date.now()-claim.startedAt)/1000));
   return respond({kind:'acknowledged',count:result.acknowledged});
  }catch{return respond({kind:'lookup_unconfirmed'},503)}
 }
 if(b?.action==='close'){
  const claim=readProbeClaim(b.token,secret(config,'client:'+key));
  if(!claim||claim.actorId!==actor)return respond({kind:'forbidden'},403);
  try{await closeSession(config,claim.sessionId);return respond({kind:'closed'})}catch{return respond({kind:'close_unconfirmed'},503)}
 }
 if(b?.action!=='start')return respond({kind:'invalid_input'},400);
 let sdp:string,source:Awaited<ReturnType<typeof readSession>>;
 try{sdp=nativeLiveOffer(b.sdp);source=await readSession(config,key)}catch{return respond({kind:'source_unavailable'},503)}
 const verification=b.verification===true;
 const reservation=randomUUID();
 const amount=verification?250000:1750000;
 const q=await config.database.query("with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+$2::bigint where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd>=$2::bigint returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',$2::bigint from claimed returning id",[reservation,amount]);
 if(q.rowCount!==1)return respond({kind:'budget_blocked'},403);
 let dispatch=false;
 try{
  if(await verifiedPrivateActor(config)!==actor)return respond({kind:'authentication_required'},401);
  const payload=nativeLiveConfig({sdp,voice:'gleam',approvedExcerpt:source.first.slice(0,500)});
  payload.session.instructions='You are SAI, pronounced sigh, the live RTS formation guide. This is a private spoken test of the selected RTS session with a real participant. Speak warmly and naturally. Wait for the complete approved session source to be supplied by the authenticated server. Until the server confirms readiness, do not begin teaching. Once ready, wait for the participant to ask to begin. Follow the approved source and its check-ins and practice boundary. Do not invent participant responses or claim participant progress has been saved.';
  payload.session.input=[{type:'message',role:'developer',content:[{type:'input_text',text:'Greet the participant briefly and say you are preparing the selected session, then listen. Do not start teaching before the protected source is ready.'}]}];
  dispatch=true;
  const r=await fetch('https://api.openai.com/v1/live/sessions',{method:'POST',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  if(r.status!==201)throw Error('provider start failed');
  const a=nativeLiveAnswer(await r.json());const startedAt=Date.now();
  const claim={sessionId:a.sessionId,actorId:actor,startedAt,deadline:startedAt+PROBE_GUARD_MS};
  if(verification)waitUntil(new Promise(resolve=>setTimeout(resolve,90000)).then(async()=>{try{await closeSession(config,a.sessionId);console.info('SAI_SHORT_VERIFICATION_CLOSE_CONFIRMED')}catch{console.info('SAI_SHORT_VERIFICATION_CLOSE_UNCONFIRMED')}}));
  else arm(config,claim,req);
  console.info('SAI_BUFFER_PROBE_STARTED',verification?'short':'full');
  return respond({sdp:a.sdp,token:makeProbeClaim(claim,secret(config,'client:'+key)),durationMs:verification?75000:PROBE_DURATION_MS},201)
 }catch{return respond({kind:'unavailable'},503)}
 finally{
  await config.database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null",[reservation,dispatch?'unknown':'not_dispatched']);
 }
}



