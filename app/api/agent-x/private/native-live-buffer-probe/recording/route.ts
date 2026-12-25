import {currentCurriculumCursor,type CurriculumCursor} from '../../../../../../server/ai/agent-x-native-resume.mjs';
import {loadAgentXPilotSources} from '../../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../../server/ai/agent-x-approved-source';
import {agentXSessions} from '../../../../../../domain/agent-x-sessions';
import {recordingGuardClaim,pulseRecordingGuard} from '../../../../../../server/services/agent-x-native-heartbeat';
import {privatePilotConfig,verifiedPrivateActor} from '../../../../../../server/services/agent-x-private-config';
import {walkthroughEmailAllowed} from '../../../../../../server/services/agent-x-walkthrough-auth';
import {requireActor} from '../../../../../../server/auth/require-actor';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=180;
const reply=(body:object,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_TRACE=500000;
export async function POST(req:Request){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-buffer-probe-20261224')return reply({kind:'disabled'},404);
 const config=await privatePilotConfig();
 if(!config||new URL(req.url).origin!==config.trustedOrigin||req.headers.get('origin')!==config.trustedOrigin)return reply({kind:'forbidden'},403);
 const actor=await verifiedPrivateActor(config);if(!actor)return reply({kind:'authentication_required'},401);
 const user=await requireActor();if(user.id!==actor||!walkthroughEmailAllowed(config,user.email))return reply({kind:'authentication_required'},401);
 let f:FormData;try{f=await req.formData()}catch{return reply({kind:'invalid_input'},400)}
 const action=f.get('action'), id=f.get('id');
 if(action!=='latest'&&(typeof id!=='string'||!uuid.test(id)))return reply({kind:'invalid_input'},400);
 // Calculate a conservative source-versioned position from uploaded speech
 // at periodic recording checkpoints and pause. No extra provider request.
 let cursor:CurriculumCursor|null=null;
 const rawTrace=f.get('trace'),rawSeq=f.get('seq');
 if((action==='finish'||action==='chunk'&&typeof rawSeq==='string'&&/^\d{1,4}$/.test(rawSeq)&&Number(rawSeq)%10===0)&&typeof rawTrace==='string'&&rawTrace.length<=MAX_TRACE){
  try{
   const trace=JSON.parse(rawTrace);
   if(Array.isArray(trace)&&trace.length<=20000){
    const lesson=trace.find(e=>e?.kind==='walkthrough_session')?.detail?.lesson;
    const selected=agentXSessions.find(s=>s.key===lesson);
    if(selected){
     const vault=await loadAgentXPilotSources(config.database);
     const source=resolveApprovedAgentXSession(selected.key,vault.sources);
     cursor=currentCurriculumCursor(source.paragraphs,selected.key,source.scriptVersion,trace);
    }
   }
  }catch{console.warn('SAI_CURRICULUM_CURSOR_UNAVAILABLE');}
 }
 let pulse=false,released=false;
 const client=await config.database.connect();
 try{
  await client.query('begin');await client.query("select set_config('rts.recording_actor',$1,true)",[actor]);
  if(action==='latest'){const recent=await client.query("select id,mime,next_seq,total_bytes,live_trace,state from rts_agent_x.awaken_recordings where actor_id=$1 and live_trace is not null and kind='awaken' and next_seq>0 order by created_at desc limit 1",[actor]);await client.query('commit');return recent.rowCount===1?reply({kind:'saved',recording:{...recent.rows[0],live_trace:Array.isArray(recent.rows[0].live_trace)?recent.rows[0].live_trace.filter((e:{kind?:string})=>e?.kind!=='curriculum_cursor'):recent.rows[0].live_trace}}):reply({kind:'not_found'},404)}
  if(action==='begin'){
   const mime=f.get('mime');if(mime!=='audio/webm'&&mime!=='audio/webm;codecs=opus')throw Error('invalid');
   await client.query("insert into rts_agent_x.awaken_recordings(id,actor_id,kind,mime,live_trace) values($1,$2,$3,$4,'[]'::jsonb) on conflict(id) do nothing",[id,actor,f.get('test')==='true'?'test':'awaken',mime]);
  }
  const q=await client.query('select state,next_seq,total_bytes,mime,live_trace from rts_agent_x.awaken_recordings where id=$1 and actor_id=$2 and live_trace is not null for update',[id,actor]);
  if(q.rowCount!==1){await client.query('rollback');return reply({kind:'not_found'},404)}
  const row=q.rows[0];
  if(action==='begin'&&row.mime!==f.get('mime'))throw Error('conflict');
  if(action==='chunk'||action==='finish'){
   const trace=f.get('trace'), raw=f.get('seq');
   if(typeof trace!=='string'||trace.length>MAX_TRACE||typeof raw!=='string'||!/^\d{1,4}$/.test(raw))throw Error('invalid');
   const entries=JSON.parse(trace);if(!Array.isArray(entries)||entries.length>20000)throw Error('invalid');
   // Only the server writes cursor markers. Preserve the last confirmed one if this upload has no new evidence.
   const clean=entries.filter(e=>e?.kind!=='curriculum_cursor');
   const prior=Array.isArray(row.live_trace)?row.live_trace.findLast((e:{kind?:string})=>e?.kind==='curriculum_cursor'):null;
   const marker=cursor??prior;
   const savedTrace=JSON.stringify(marker?[...clean,marker]:clean);
   const seq=Number(raw);if(seq>2000)throw Error('invalid');
   if(action==='chunk'){
    const audio=f.get('audio');if(!(audio instanceof Blob)||!audio.size||audio.size>2097152||seq>=2000)throw Error('invalid');
    const bytes=Buffer.from(await audio.arrayBuffer());
    if(seq<row.next_seq){const prior=await client.query('select 1 from rts_agent_x.awaken_recording_chunks where recording_id=$1 and seq=$2 and audio=$3',[id,seq,bytes]);if(prior.rowCount!==1)throw Error('conflict')}
    else {
     if(seq!==row.next_seq||row.state!=='recording'||row.total_bytes+bytes.length>31457280)throw Error('conflict');
     await client.query('insert into rts_agent_x.awaken_recording_chunks(recording_id,seq,audio) values($1,$2,$3)',[id,seq,bytes]);
     await client.query('update rts_agent_x.awaken_recordings set next_seq=next_seq+1,total_bytes=total_bytes+$2,live_trace=$3::jsonb,saved_at=clock_timestamp() where id=$1',[id,bytes.length,savedTrace]);
     row.next_seq++;row.total_bytes+=bytes.length;pulse=seq%10===0;
    }
   }else{
    if(seq!==row.next_seq)throw Error('conflict');
    if(row.state==='recording')await client.query("update rts_agent_x.awaken_recordings set state=$2,live_trace=$3::jsonb,saved_at=clock_timestamp() where id=$1",[id,f.get('complete')==='true'?'complete':'partial',savedTrace]);
   }
  }else if(action==='read'){
   const raw=f.get('seq');if(typeof raw!=='string'||!/^\d{1,4}$/.test(raw))throw Error('invalid');
   const seq=Number(raw);const chunk=await client.query('select seq,audio from rts_agent_x.awaken_recording_chunks where recording_id=$1 and seq>=$2 order by seq limit 12',[id,seq]);
   if(!chunk.rowCount||chunk.rows[0].seq!==seq){await client.query('rollback');return reply({kind:'not_found'},404)}
   const buffers:Buffer[]=[];let size=0,next=seq;for(const part of chunk.rows){if(part.seq!==next||size+part.audio.length>2097152)break;buffers.push(part.audio);size+=part.audio.length;next++;if(f.get('batch')!=='true')break}
   await client.query('commit');return new Response(new Uint8Array(Buffer.concat(buffers)),{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Next-Sequence':String(next)}});
  }else if(action!=='begin'&&action!=='status')throw Error('invalid');
  await client.query('commit');client.release();released=true;
  if(pulse){const claim=recordingGuardClaim(config,f.get('guardToken'));if(claim&&claim.actorId===actor&&claim.recordingId===id)try{await pulseRecordingGuard(config,claim);}catch{console.warn('SAI_HEARTBEAT_GUARD recording_pulse_failed');}}
  return reply({kind:'saved',nextSeq:row.next_seq,totalBytes:row.total_bytes,...(action==='status'?{trace:Array.isArray(row.live_trace)?row.live_trace.filter((e:{kind?:string})=>e?.kind!=='curriculum_cursor'):row.live_trace,state:row.state}: {})});
 }catch(e){await client.query('rollback').catch(()=>{});const message=e instanceof Error?e.message:'';return reply({kind:message==='invalid'||e instanceof SyntaxError?'invalid_input':message==='conflict'?'conflict':'storage_unavailable'},message==='invalid'||e instanceof SyntaxError?400:message==='conflict'?409:503)}finally{if(!released)client.release()}
}

