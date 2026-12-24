import {createHmac,randomUUID} from 'node:crypto';
import {waitUntil} from '@vercel/functions';
import WebSocket from 'ws';
import {privatePilotConfig,verifiedPrivateActor,type PrivatePilotConfig} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {loadAgentXPilotSources} from '../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../server/ai/agent-x-approved-source';
import {blocks} from '../../../../../server/services/awaken-conversation.mjs';
import {splitVoiceChunks} from '../../../../../server/services/agent-x-voice-chunks';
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
async function readChunks(config:PrivatePilotConfig){
 const snapshots=await loadAgentXPilotSources(config.database);
 const source=resolveApprovedAgentXSession('awaken',snapshots.sources);
 const authored=blocks(source.paragraphs);
 const chunks=authored.flatMap((block:string[])=>splitVoiceChunks(block.join('\n\n'))).map((x:string)=>x.trim()).filter(Boolean);
 if(chunks.length<7||chunks.some((x:string)=>x.length>1000))throw Error('Approved probe chunks unavailable');
 return chunks;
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
 if(user.id!==actor||user.email?.trim().toLowerCase()!==config.email)return respond({kind:'authentication_required'},401);
 if(b?.action==='checkin'){
  const claim=readProbeClaim(b.token,secret(config,'client'));
  if(!claim||claim.actorId!==actor||Date.now()>claim.startedAt+PROBE_DURATION_MS||!Number.isInteger(b.index)||b.index<1||b.index>6)return respond({kind:'forbidden'},403);
  try{
   const chunks=await readChunks(config);
   await appendNativeLiveBuffer(claim.sessionId,{connect:id=>nativeLiveSidebandTransport(id,config.apiKey,WebSocket),commands:[{type:b.automated===true?'session.instructions.append':'session.thinking.append',delegation_id:null,content:b.automated===true?'Technical operator test: read this exact approved Awaken passage aloud now, then pause. Do not add words, omit words, or invent a participant response: '+chunks[b.index]:'Approved Awaken source buffer passage '+(b.index+1)+' (use in order, only when appropriate; do not advance if interrupted): '+chunks[b.index]}]});
   console.info('SAI_BUFFER_PROBE_CHECKIN',b.index,Math.round((Date.now()-claim.startedAt)/1000));
   return respond({kind:'acknowledged',index:b.index});
  }catch{return respond({kind:'lookup_unconfirmed'},503)}
 }
 if(b?.action==='close'){
  const claim=readProbeClaim(b.token,secret(config,'client'));
  if(!claim||claim.actorId!==actor)return respond({kind:'forbidden'},403);
  try{await closeSession(config,claim.sessionId);return respond({kind:'closed'})}catch{return respond({kind:'close_unconfirmed'},503)}
 }
 if(b?.action!=='start')return respond({kind:'invalid_input'},400);
 let sdp:string,chunks:string[];
 try{sdp=nativeLiveOffer(b.sdp);chunks=await readChunks(config)}catch{return respond({kind:'source_unavailable'},503)}
 const reservation=randomUUID();
 const q=await config.database.query("with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+500000 where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd>=500000 returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',500000 from claimed returning id",[reservation]);
 if(q.rowCount!==1)return respond({kind:'budget_blocked'},403);
 let dispatch=false;
 try{
  if(await verifiedPrivateActor(config)!==actor)return respond({kind:'authentication_required'},401);
  const payload=nativeLiveConfig({sdp,approvedExcerpt:chunks[0].slice(0,500)});
  payload.session.instructions='You are SAI, pronounced sigh, the live RTS formation guide. This is a private technical continuity test of Awaken. Speak warmly and naturally. Use only supplied approved passages. You may answer a question using the supplied text; never invent missing RTS material, advance a checkpoint or claim completion. Other approved passages may arrive as quiet context. Read only in order and when requested, do not skip or repeat teaching. First approved Awaken passage: '+JSON.stringify(chunks[0]);
  payload.session.input=[{type:'message',role:'developer',content:[{type:'input_text',text:b.automated===true?'This is an automated technical connection test with silent input. Greet briefly, read the first approved Awaken passage aloud once, then wait for the next passage. Do not invent a participant response.':'Greet the participant and ask whether they would like to begin Awaken. Wait for their answer.'}]}];
  dispatch=true;
  const r=await fetch('https://api.openai.com/v1/live/sessions',{method:'POST',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  if(r.status!==201)throw Error('provider start failed');
  const a=nativeLiveAnswer(await r.json());const startedAt=Date.now();
  const claim={sessionId:a.sessionId,actorId:actor,startedAt,deadline:startedAt+PROBE_GUARD_MS};
  arm(config,claim,req);
  console.info('SAI_BUFFER_PROBE_STARTED');
  return respond({sdp:a.sdp,token:makeProbeClaim(claim,secret(config,'client')),durationMs:PROBE_DURATION_MS},201)
 }catch{return respond({kind:'unavailable'},503)}
 finally{
  await config.database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null",[reservation,dispatch?'unknown':'not_dispatched']);
 }
}
