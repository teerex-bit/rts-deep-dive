import {randomUUID} from 'node:crypto';
import {cookies} from 'next/headers';
import {AUTH_SESSION_COOKIE,SESSION_COOKIE_MAX_AGE,createServerClient,serializeSession} from '../../../../../server/auth/server-client';
import type {PoolClient} from 'pg';
import {privatePilotConfig,verifiedPrivateActor,type PrivatePilotConfig} from '../../../../../server/services/agent-x-private-config';
import {eligible} from '../../../../../server/services/awaken-conversation.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
async function authorized(req:Request,write:boolean){
 const config=await privatePilotConfig();if(!config||new URL(req.url).origin!==config.trustedOrigin)return null;
 if(write&&(req.headers.get('origin')!==config.trustedOrigin||req.headers.get('sec-fetch-site')==='cross-site'))return null;
 const actor=await verifiedPrivateActor(config);return actor?{config,actor}:null;
}
async function transaction<T>(config:PrivatePilotConfig,actor:string,fn:(c:PoolClient)=>Promise<T>){
 const c=await config.database.connect();
 try{await c.query('begin');await c.query("select set_config('rts.recording_actor',$1,true)",[actor]);const result=await fn(c);await c.query('commit');return result;}
 catch(e){await c.query('rollback');throw e}finally{c.release()}
}
export async function GET(req:Request){
 const a=await authorized(req,false);if(!a)return reply({kind:'authentication_required'},401);
 const {config,actor}=a,params=new URL(req.url).searchParams,id=params.get('id');
 try{
 if(!id){const saved=await transaction(config,actor,c=>c.query('select id,created_at,saved_at,kind,state,mime,next_seq,total_bytes from rts_agent_x.awaken_recordings where actor_id=$1 order by created_at desc limit 12',[actor]));return reply({recordings:saved.rows})}
 if(!uuid(id))return reply({kind:'invalid_id'},400);
 const meta=await transaction(config,actor,c=>c.query('select id,kind,state,mime,next_seq,total_bytes from rts_agent_x.awaken_recordings where id=$1 and actor_id=$2',[id,actor]));
 const m=meta.rows[0];if(!m||!m.total_bytes)return reply({kind:'not_found'},404);
 // Read the immutable prefix in sequence. These are native transport fragments of one recording, not edited speech.
 let seq=0;
 const body=new ReadableStream<Uint8Array>({async pull(controller){
  try{if(seq>=m.next_seq){controller.close();return}
   const result=await transaction(config,actor,c=>c.query('select seq,audio from rts_agent_x.awaken_recording_chunks where recording_id=$1 and seq >= $2 and seq < $3 order by seq limit 20',[id,seq,m.next_seq]));
   if(!result.rowCount)throw Error('missing recording data');
   for(const row of result.rows){if(row.seq!==seq)throw Error('missing recording fragment');controller.enqueue(new Uint8Array(row.audio));seq++}
  }catch(e){controller.error(e)}
 }});
 return new Response(body,{headers:{'Content-Type':m.mime,'Content-Length':String(m.total_bytes),'Cache-Control':'private, no-store','Content-Disposition':`attachment; filename="SAI-${m.kind==='test'?'storage-test':'Stone-Awaken'}-${m.state}-${id}.webm"`,'X-Content-Type-Options':'nosniff'}});
 }catch{console.warn('Private recording retrieval failed');return reply({kind:'storage_unavailable'},503)}
}
// Only this same-origin endpoint rotates the session for the recording client.
async function renew(req:Request){
 const config=await privatePilotConfig();
 if(!config||new URL(req.url).origin!==config.trustedOrigin||req.headers.get('origin')!==config.trustedOrigin||req.headers.get('sec-fetch-site')==='cross-site')return reply({kind:'authentication_required'},401);
 try{
  const jar=await cookies(),client=createServerClient(jar);
  const session=await client.auth.refreshSession();
  if(!session)return reply({kind:'authentication_required'},401);
  const value=serializeSession(session);
  const verified=await createServerClient({get:name=>name===AUTH_SESSION_COOKIE?{value}:undefined}).auth.getUser();
  const actor=verified.data.user;
  if(verified.error||!actor||actor.email?.toLowerCase()!==config.email)return reply({kind:'authentication_required'},401);
  const confirmed=await config.database.query('select id from rts_agent_x.pilot_confirmed_accounts where id=$1 and lower(email)=$2',[actor.id,config.email]);
  if(confirmed.rowCount!==1)return reply({kind:'authentication_required'},401);
  jar.set(AUTH_SESSION_COOKIE,value,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:SESSION_COOKIE_MAX_AGE});
  return reply({kind:'renewed'});
 }catch{return reply({kind:'authentication_required'},401)}
}
export async function POST(req:Request){
 if(new URL(req.url).searchParams.get('action')==='renew')return renew(req);
 const a=await authorized(req,true);if(!a)return reply({kind:'authentication_required'},401);
 const {config,actor}=a,params=new URL(req.url).searchParams,action=params.get('action'),id=params.get('id');
 try{
 if(action==='begin'){
  if(!eligible())return reply({kind:'test_expired'},403);
  const kind=params.get('kind'),mime=params.get('mime');
  if(!['test','awaken'].includes(kind??'')||!['audio/webm','audio/webm;codecs=opus'].includes(mime??''))return reply({kind:'invalid_input'},400);
  return await transaction(config,actor,async c=>{
   await c.query("select pg_advisory_xact_lock(hashtext('awaken-recording:' || $1))",[actor]);
   const n=await c.query('select count(*)::int as n from rts_agent_x.awaken_recordings where actor_id=$1 and kind=$2',[actor,kind]);
   if(n.rows[0].n>=5)return reply({kind:'recording_limit'},429);
   const id=randomUUID();await c.query('insert into rts_agent_x.awaken_recordings(id,actor_id,kind,mime) values($1,$2,$3,$4)',[id,actor,kind,mime]);return reply({id});
  });
 }
 if(!uuid(id))return reply({kind:'invalid_id'},400);
 if(action==='append'){
  const s=params.get('seq');if(!s||!/^\d{1,4}$/.test(s)||Number(s)>1999)return reply({kind:'invalid_sequence'},400);
  const seq=Number(s),declared=Number(req.headers.get('content-length')??'0');
  if(declared>2097152)return reply({kind:'chunk_limit'},413);
  const audio=Buffer.from(await req.arrayBuffer());if(!audio.length||audio.length>2097152)return reply({kind:'chunk_limit'},413);
  return await transaction(config,actor,async c=>{
   const r=await c.query('select state,next_seq,total_bytes from rts_agent_x.awaken_recordings where id=$1 and actor_id=$2 for update',[id,actor]),m=r.rows[0];
   if(!m)return reply({kind:'not_found'},404);
   if(seq<m.next_seq){const old=await c.query('select audio=$3 as same from rts_agent_x.awaken_recording_chunks where recording_id=$1 and seq=$2',[id,seq,audio]);return old.rows[0]?.same?reply({saved:true,nextSeq:m.next_seq}):reply({kind:'sequence_conflict'},409)}
   if(m.state!=='recording'||seq!==m.next_seq||m.total_bytes+audio.length>31457280)return reply({kind:'recording_limit_or_order'},409);
   await c.query('insert into rts_agent_x.awaken_recording_chunks(recording_id,seq,audio) values($1,$2,$3)',[id,seq,audio]);
   await c.query('update rts_agent_x.awaken_recordings set next_seq=next_seq+1,total_bytes=total_bytes+$2,saved_at=clock_timestamp() where id=$1',[id,audio.length]);return reply({saved:true,nextSeq:seq+1});
  });
 }
 if(action==='finish'){
  const count=Number(params.get('count')),complete=params.get('complete')==='true';
  if(!params.has('count')||!Number.isInteger(count)||count<0||count>2000)return reply({kind:'invalid_count'},400);
  return await transaction(config,actor,async c=>{
   const r=await c.query('select state,next_seq,total_bytes from rts_agent_x.awaken_recordings where id=$1 and actor_id=$2 for update',[id,actor]),m=r.rows[0];
   if(!m)return reply({kind:'not_found'},404);
   if(m.next_seq!==count)return reply({kind:'unsaved_fragments'},409);
   const state=complete&&m.total_bytes>0?'complete':'partial';
   if(m.state!=='recording'&&m.state!==state)return reply({kind:'already_finalized'},409);
   await c.query('update rts_agent_x.awaken_recordings set state=$2,saved_at=clock_timestamp() where id=$1',[id,state]);return reply({saved:true,state,bytes:m.total_bytes});
  });
 }
 return reply({kind:'invalid_action'},400);
 }catch{console.warn('Private recording storage failed');return reply({kind:'storage_unavailable'},503)}
}
