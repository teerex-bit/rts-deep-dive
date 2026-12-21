import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { agentXCheckpointRepository } from '../../server/data/agent-x-checkpoint-repository';
import { createTestPool, withAuthenticatedActor } from '../helpers/db';
const pool=createTestPool();
const repo=agentXCheckpointRepository(pool);
const a=randomUUID(),b=randomUUID(),c=randomUUID();
const key={sessionKey:'awaken',scriptVersion:'fixture-v1'};
const table='rts_agent_x.session_checkpoints';
beforeAll(async()=>{
  for(const id of [a,b,c]) await pool.query(
    `insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
     values($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,'',now(),'{}','{}',now(),now())`,[id,id+'@rts.test']);
});
afterAll(async()=>{await pool.query('delete from auth.users where id=any($1::uuid[])',[[a,b,c]]);await pool.end();});
describe('Agent X session checkpoint',()=>{
  it('restarts the unfinished session independently, with no paragraph or transcript state',async()=>{
    expect(await repo.get(a,key)).toBeNull();
    expect(await repo.save(a,{...key,expectedRevision:0,state:'active'})).toEqual({state:'active',revision:1,completedAt:null});
    expect(await repo.save(a,{...key,expectedRevision:1,state:'paused'})).toEqual({state:'paused',revision:2,completedAt:null});
    expect(await repo.get(b,key)).toBeNull();
    await repo.save(b,{...key,expectedRevision:0,state:'active'});
    expect(await repo.get(b,key)).toEqual({state:'active',revision:1,completedAt:null});
    expect(await agentXCheckpointRepository(pool).get(a,key)).toEqual({state:'paused',revision:2,completedAt:null});
    expect(await repo.get(a,{...key,scriptVersion:'fixture-v2'})).toBeNull();
    expect(await repo.save(a,{...key,expectedRevision:2,state:'completed'})).toBeNull();
    expect(await repo.save(a,{...key,expectedRevision:2,state:'active'})).toEqual({state:'active',revision:3,completedAt:null});
    const completed=await repo.save(a,{...key,expectedRevision:3,state:'completed'});
    expect(completed).toMatchObject({state:'completed',revision:4,completedAt:expect.any(Date)});
    expect(await repo.save(a,{...key,expectedRevision:4,state:'active'})).toBeNull();
  });
  it('rejects stale and concurrent writes',async()=>{
    const k={...key,sessionKey:'synthetic.race'};
    const start={...k,expectedRevision:0,state:'active'} as const;
    expect((await Promise.all([repo.save(a,start),repo.save(a,start)])).filter(Boolean)).toHaveLength(1);
    const pause={...k,expectedRevision:1,state:'paused'} as const;
    expect((await Promise.all([repo.save(a,pause),repo.save(a,pause)])).filter(Boolean)).toHaveLength(1);
    expect(await repo.save(a,pause)).toBeNull();
    await expect(repo.get('',k)).rejects.toThrow('Authenticated actor required');
  });
  it('denies cross-owner, anonymous and identity writes',async()=>{
    const k={...key,sessionKey:'synthetic.privacy'};
    await repo.save(a,{...k,expectedRevision:0,state:'active'});
    await withAuthenticatedActor(pool,b,async client=>{
      expect((await client.query(`select * from ${table} where user_id=$1`,[a])).rowCount).toBe(0);
      expect((await client.query(`update ${table} set state='paused' where user_id=$1`,[a])).rowCount).toBe(0);
    });
    await expect(withAuthenticatedActor(pool,b,client=>client.query(`insert into ${table}(user_id,session_key,script_version) values($1,'attack','v1')`,[a]))).rejects.toMatchObject({code:'42501'});
    await expect(withAuthenticatedActor(pool,a,client=>client.query(`update ${table} set user_id=$1 where user_id=$2`,[b,a]))).rejects.toMatchObject({code:'42501'});
    const client=await pool.connect();
    try {await client.query('begin');await client.query('set local role anon');await expect(client.query(`select * from ${table}`)).rejects.toMatchObject({code:'42501'});}
    finally {await client.query('rollback');client.release();}
  });
  it('cascades account deletion',async()=>{
    const k={...key,sessionKey:'synthetic.delete'};
    await repo.save(c,{...k,expectedRevision:0,state:'active'});
    await repo.save(a,{...k,expectedRevision:0,state:'active'});
    await pool.query('delete from auth.users where id=$1',[c]);
    expect(await repo.get(c,k)).toBeNull();
    expect(await repo.get(a,k)).toMatchObject({revision:1});
  });
});
