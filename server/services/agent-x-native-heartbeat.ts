import {waitUntil} from '@vercel/functions';
import WebSocket from 'ws';
import {createHmac} from 'node:crypto';
import type {PrivatePilotConfig} from './agent-x-private-config';
import {closeFounderSession} from './founder-review-session';
import {nativeLiveSidebandTransport} from '../ai/agent-x-native-live-sideband.mjs';
import {makeProbeClaim,readProbeClaim,type ProbeClaim} from '../ai/agent-x-native-live-probe-watchdog.mjs';
import {guardCheckDelay} from '../ai/agent-x-native-heartbeat.mjs';
const key=(config:PrivatePilotConfig)=>createHmac('sha256',config.apiKey).update('rts-sai-probe:guard').digest('hex');
export type RecordingGuardClaim=ProbeClaim&{recordingId:string};
export function recordingGuardToken(config:PrivatePilotConfig,claim:RecordingGuardClaim){return makeProbeClaim(claim,key(config));}
export function recordingGuardClaim(config:PrivatePilotConfig,token:unknown):RecordingGuardClaim|null{
 const claim=readProbeClaim(token,key(config));
 return claim?.recordingId?{...claim,recordingId:claim.recordingId}:null;
}
async function actorQuery(config:PrivatePilotConfig,claim:RecordingGuardClaim,query:string,extra:unknown[]=[]){
 const db=await config.database.connect();
 try{
  await db.query('begin');await db.query("select set_config('rts.recording_actor',$1,true)",[claim.actorId]);
  const r=await db.query(query,[claim.recordingId,claim.actorId,claim.sessionId,new Date(claim.deadline),...extra]);
  await db.query('commit');return r;
 }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
}
async function closeProvider(config:PrivatePilotConfig,claim:RecordingGuardClaim){
 await closeFounderSession(config,claim.actorId,claim.sessionId).catch(()=>{});
 await new Promise<void>((resolve,reject)=>{
  const socket=nativeLiveSidebandTransport(claim.sessionId,config.apiKey,WebSocket) as WebSocket;
  let done=false;const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timer);try{socket.terminate()}catch{};ok?resolve():reject(Error('close unconfirmed'))};
  const timer=setTimeout(()=>finish(false),12000);
  socket.on('open',()=>{try{socket.send(JSON.stringify({type:'session.close'}))}catch{finish(false)}});
  socket.on('message',(data,binary)=>{if(binary)return;try{const e=JSON.parse(data.toString());if(e.type==='session.closed')finish(true);else if(e.type==='error')finish(false)}catch{}});
  socket.on('close',()=>finish(false));socket.on('error',()=>finish(false));
 });
}
function schedule(config:PrivatePilotConfig,claim:RecordingGuardClaim){
 // Every independent browser/recording heartbeat schedules its own bounded
 // check. Old checks cannot close a live lease refreshed by newer requests.
 waitUntil((async()=>{
  await new Promise(resolve=>setTimeout(resolve,guardCheckDelay(claim.deadline,Date.now())));
  try{
   const result=await actorQuery(config,claim,`update rts_agent_x.awaken_recordings set guard_closed_at=clock_timestamp()
    where id=$1 and actor_id=$2 and guard_session_id=$3 and guard_deadline=$4 and guard_closed_at is null
    and state<>'complete' and (guard_deadline<=clock_timestamp() or guard_heartbeat_at<=clock_timestamp()-interval '100 seconds')
    returning guard_deadline<=clock_timestamp() as deadline`);
   if(result.rowCount!==1)return;
   try{await closeProvider(config,claim);console.info('SAI_HEARTBEAT_GUARD',result.rows[0].deadline?'deadline_close_confirmed':'abandoned_close_confirmed');}
   catch{await actorQuery(config,claim,'update rts_agent_x.awaken_recordings set guard_closed_at=null where id=$1 and actor_id=$2 and guard_session_id=$3 and guard_deadline=$4');console.warn('SAI_HEARTBEAT_GUARD close_unconfirmed');}
  }catch(e){console.warn('SAI_HEARTBEAT_GUARD check_error',safeCode(e));}
 })());
}
const safeCode=(e:unknown)=>{const code=(e as {code?:unknown})?.code;return typeof code==='string'&&/^[A-Z0-9_]{2,32}$/.test(code)?code:'unknown';};
export async function startRecordingGuard(config:PrivatePilotConfig,claim:RecordingGuardClaim){
 const r=await actorQuery(config,claim,`update rts_agent_x.awaken_recordings set guard_session_id=$3,guard_deadline=$4,guard_heartbeat_at=clock_timestamp(),guard_closed_at=null
  where id=$1 and actor_id=$2 and kind='awaken' and state='recording' and guard_session_id is null returning id`);
 if(r.rowCount!==1)return false;
 schedule(config,claim);return true;
}
export async function pulseRecordingGuard(config:PrivatePilotConfig,claim:RecordingGuardClaim){
 if(Date.now()>=claim.deadline)return false;
 const r=await actorQuery(config,claim,`update rts_agent_x.awaken_recordings set guard_heartbeat_at=clock_timestamp()
  where id=$1 and actor_id=$2 and guard_session_id=$3 and guard_deadline=$4 and guard_closed_at is null and state='recording' and guard_deadline>clock_timestamp() returning id`);
 if(r.rowCount!==1)return false;
 schedule(config,claim);return true;
}
