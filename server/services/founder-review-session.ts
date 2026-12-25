
import type {PoolClient} from 'pg';
import type {PrivatePilotConfig} from './agent-x-private-config';
import {founderSessionKey,founderSessionMarker,founderGrantHash} from './founder-review-security.mjs';
async function withActor(config:PrivatePilotConfig,actor:string,task:(db:PoolClient)=>Promise<void>){
 const db=await config.database.connect();
 try{await db.query('begin');await db.query("select set_config('rts.founder_actor',$1,true)",[actor]);await task(db);await db.query('commit');}
 catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
}
export async function openFounderSession(config:PrivatePilotConfig,actor:string,sessionId:string,recordingId:string,deadline:number){
 const key=founderSessionKey(config.apiKey,actor,sessionId),marker=founderSessionMarker(key,recordingId);
 if(!marker)throw Error('Invalid founder recording');
 await withActor(config,actor,async db=>{
  await db.query("insert into rts_agent_x.founder_review_access(actor_id,grant_hash,grant_expires_at) values($1,$2,to_timestamp($3/1000.0)) on conflict(actor_id) do update set grant_hash=excluded.grant_hash,grant_expires_at=excluded.grant_expires_at",[actor,marker,deadline]);
 });
 return key;
}
export async function closeFounderSession(config:PrivatePilotConfig,actor:string,sessionId:string){
 const prefix=founderGrantHash(founderSessionKey(config.apiKey,actor,sessionId))+':';
 await withActor(config,actor,async db=>{
  await db.query("update rts_agent_x.founder_review_access set grant_hash=null,grant_expires_at=null where actor_id=$1 and starts_with(grant_hash,$2)",[actor,prefix]);
 });
}
