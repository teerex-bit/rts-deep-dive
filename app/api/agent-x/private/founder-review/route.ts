import {randomBytes,randomUUID} from 'node:crypto';
import {privatePilotConfig,verifiedPrivateActor} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {founderIdentity,validFounderIntent,validFounderHash,verifyFounderPasscode,founderGrantHash,createFounderHash,verifyFounderEnrollment,founderSessionMarker,founderSessionMatches,founderSessionGrantMatches} from '../../../../../server/services/founder-review-security.mjs';
import {agentXSessions} from '../../../../../domain/agent-x-sessions';
export const runtime='nodejs';
const response=(x:object,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req:Request){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-buffer-probe-20261224')return response({kind:'disabled'},404);
 const config=await privatePilotConfig();if(!config)return response({kind:'disabled'},404);
 if(req.headers.get('origin')!==config.trustedOrigin)return response({kind:'forbidden'},403);
 const actor=await verifiedPrivateActor(config);let user;try{user=await requireActor()}catch{return response({kind:'forbidden'},403)}
 if(!actor||!founderIdentity(actor,user,config.email))return response({kind:'forbidden'},403);
 // The verified founder is checked before input or passcode is examined.
 let b;try{const raw=await req.text();if(raw.length>12000)return response({kind:'invalid_input'},400);b=JSON.parse(raw)}catch{return response({kind:'invalid_input'},400)}
 if(!b||!validFounderIntent(b.intent))return response({kind:'forbidden'},403);
 if(!['unlock','lock','save','list','enroll','end'].includes(b.action))return response({kind:'invalid_input'},400);
 const client=await config.database.connect();
 try{
  await client.query('begin');await client.query("select set_config('rts.founder_actor',$1,true)",[actor]);
  await client.query('insert into rts_agent_x.founder_review_access(actor_id) values($1) on conflict do nothing',[actor]);
  const state=(await client.query("select *,window_started_at>clock_timestamp()-interval '15 minutes' as in_window,grant_expires_at>clock_timestamp() as active from rts_agent_x.founder_review_access where actor_id=$1 for update",[actor])).rows[0];
  if(!state)throw Error('access unavailable');
  const done=async(x:object,status=200)=>{await client.query('commit');return response(x,status)};
  const hash=state.passcode_hash??process.env.RTS_FOUNDER_PASSCODE_HASH;
  if(b.action==='enroll'){
   if(validFounderHash(hash))return await done({kind:'already_enrolled'},409);
   const failures=state.in_window?state.failure_count:0;
   if(failures>=5)return await done({kind:'locked'},429);
   if(!verifyFounderEnrollment(b.enrollment,process.env.RTS_FOUNDER_ENROLLMENT_HASH)){
    await client.query("update rts_agent_x.founder_review_access set failure_count=$2,window_started_at=case when $3 then window_started_at else clock_timestamp() end where actor_id=$1",[actor,failures+1,state.in_window]);
    return await done({kind:'invalid_enrollment'},403);
   }
   if(typeof b.passcode!=='string'||b.passcode.length<8||b.passcode.length>128)return await done({kind:'invalid_input'},400);
   const verifier=createFounderHash(b.passcode);
   await client.query("update rts_agent_x.founder_review_access set passcode_hash=$2,enrolled_at=clock_timestamp(),failure_count=0,grant_hash=null,grant_expires_at=null where actor_id=$1 and passcode_hash is null",[actor,verifier]);
   return await done({kind:'enrolled'});
  }
  const marker=founderSessionMarker(b.session,b.recordingId);
  // End can revoke only its own session, even if the recording has already finalized.
  if(b.action==='end'){
   if(marker&&typeof state.grant_hash==='string'&&state.grant_hash.startsWith(marker))await client.query("update rts_agent_x.founder_review_access set grant_hash=null,grant_expires_at=null where actor_id=$1",[actor]);
   return await done({kind:'locked'});
  }
  if(!marker||!state.active||typeof state.grant_hash!=='string'||!state.grant_hash.startsWith(marker))return await done({kind:'locked'},403);
  await client.query("select set_config('rts.recording_actor',$1,true)",[actor]);
  const recording=(await client.query("select 1 from rts_agent_x.awaken_recordings where id=$1 and actor_id=$2 and kind='awaken' and state='recording' and saved_at>clock_timestamp()-interval '30 seconds' and not (coalesce(live_trace,'[]'::jsonb) @> '[{\"kind\":\"terminal\"}]'::jsonb)",[b.recordingId,actor])).rowCount===1;
  if(!founderSessionMatches(marker,state,recording))return await done({kind:'locked'},403);
  if(!validFounderHash(hash))return await done({kind:'passcode_not_configured'},503);
  if(b.action==='unlock'){
   const failures=state.in_window?state.failure_count:0;
   if(failures>=5)return await done({kind:'locked'},429);
   if(!verifyFounderPasscode(b.passcode,hash)){
    await client.query("update rts_agent_x.founder_review_access set failure_count=$2,window_started_at=case when $3 then window_started_at else clock_timestamp() end,grant_hash=$4 where actor_id=$1",[actor,failures+1,state.in_window,marker]);
    return await done({kind:'incorrect_passcode'},403);
   }
   const token=randomBytes(32).toString('hex');
   await client.query("update rts_agent_x.founder_review_access set failure_count=0,window_started_at=clock_timestamp(),grant_hash=$2 where actor_id=$1",[actor,marker+founderGrantHash(token)]);
   return await done({kind:'unlocked',token});
  }
  if(!founderSessionGrantMatches(marker,state,recording,b.token))return await done({kind:'locked'},403);
  if(b.action==='lock'){await client.query('update rts_agent_x.founder_review_access set grant_hash=$2 where actor_id=$1',[actor,marker]);return await done({kind:'locked'});}
  if(b.action==='save'){
   if(!agentXSessions.some(s=>s.key===b.lesson)||typeof b.correction!=='string'||b.correction.trim().length<1||b.correction.trim().length>4000)return await done({kind:'invalid_input'},400);
   const id=randomUUID();
   await client.query('insert into rts_agent_x.founder_corrections(id,actor_id,lesson,correction) values($1,$2,$3,$4)',[id,actor,b.lesson,b.correction.trim()]);
   return await done({kind:'queued',id},201);
  }
  const q=await client.query('select id,lesson,correction,created_at,disposition from rts_agent_x.founder_corrections where actor_id=$1 order by created_at desc limit 30',[actor]);
  return await done({kind:'queue',items:q.rows});
 }catch{try{await client.query('rollback')}catch{}return response({kind:'unavailable'},503)}finally{client.release()}
}
