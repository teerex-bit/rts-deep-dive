import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { agentXCheckpointRepository } from '../../server/data/agent-x-checkpoint-repository';
import { createTestPool, withAuthenticatedActor } from '../helpers/db';

const pool = createTestPool();
const repo = agentXCheckpointRepository(pool);
const a = randomUUID();
const b = randomUUID();
const key = { scriptKey: 'synthetic.lesson', scriptVersion: 'fixture-v1' };
const table = 'rts_private.agent_x_checkpoints';

beforeAll(async () => {
  for (const id of [a, b]) {
    await pool.query(
      `insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
                            raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
       values($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,'',now(),'{}','{}',now(),now())`,
      [id, id + '@rts.test'],
    );
  }
});
afterAll(async () => {
  await pool.query('delete from auth.users where id=any($1::uuid[])', [[a,b]]);
  await pool.end();
});

describe('Agent X isolated checkpoint', () => {
  it('resumes separate participants and immutable script versions without storing text', async () => {
    expect(await repo.get(a,key)).toBeNull();
    expect(await repo.save(a,{...key, expectedRevision:0,nextParagraph:0,state:'active'})).toEqual({nextParagraph:0,state:'active',revision:1});
    expect(await repo.save(a,{...key, expectedRevision:1,nextParagraph:1,state:'active'})).toEqual({nextParagraph:1,state:'active',revision:2});
    expect(await repo.save(a,{...key, expectedRevision:2,nextParagraph:1,state:'paused'})).toEqual({nextParagraph:1,state:'paused',revision:3});
    expect(await repo.get(b,key)).toBeNull();
    await repo.save(b,{...key, expectedRevision:0,nextParagraph:0,state:'active'});
    expect(await repo.get(b,key)).toEqual({nextParagraph:0,state:'active',revision:1});
    expect(await agentXCheckpointRepository(pool).get(a,key)).toEqual({nextParagraph:1,state:'paused',revision:3});
    expect(await repo.get(a,{...key,scriptVersion:'fixture-v2'})).toBeNull();
    expect(await repo.save(a,{...key,expectedRevision:3,nextParagraph:2,state:'active'})).toBeNull();
    expect(await repo.save(a,{...key,expectedRevision:3,nextParagraph:1,state:'active'})).toEqual({nextParagraph:1,state:'active',revision:4});
  });

  it('rejects stale, backward, skipped and concurrent updates', async () => {
    const k = {...key,scriptKey:'synthetic.race'};
    expect(await repo.save(a,{...k,expectedRevision:0,nextParagraph:2,state:'active'})).toBeNull();
    const start = {...k,expectedRevision:0,nextParagraph:0,state:'active'} as const;
    const creates = await Promise.all([repo.save(a,start),repo.save(a,start)]);
    expect(creates.filter(Boolean)).toHaveLength(1);
    const advance = {...k,expectedRevision:1,nextParagraph:1,state:'active'} as const;
    const updates = await Promise.all([repo.save(a,advance),repo.save(a,advance)]);
    expect(updates.filter(Boolean)).toHaveLength(1);
    expect(await repo.save(a,{...advance,nextParagraph:0,expectedRevision:2})).toBeNull();
    expect(await repo.save(a,{...advance,nextParagraph:3,expectedRevision:2})).toBeNull();
    expect(await repo.get(a,k)).toEqual({nextParagraph:1,state:'active',revision:2});
    await expect(repo.save(a,{...advance,expectedRevision:2,nextParagraph:-1})).rejects.toThrow('Invalid checkpoint');
    await expect(repo.get('',k)).rejects.toThrow('Authenticated actor required');
  });

  it('blocks cross-owner visibility, writes and identity mutation at the database', async () => {
    await withAuthenticatedActor(pool,b,async client => {
      expect((await client.query(`select * from ${table} where user_id=$1`,[a])).rowCount).toBe(0);
      expect((await client.query(`update ${table} set state='paused' where user_id=$1`,[a])).rowCount).toBe(0);
    });
    await expect(withAuthenticatedActor(pool,b,client => client.query(
      `insert into ${table}(user_id,script_key,script_version) values($1,'synthetic.attack','v1')`,[a]
    ))).rejects.toMatchObject({code:'42501'});
    await expect(withAuthenticatedActor(pool,a,client => client.query(
      `update ${table} set user_id=$1 where user_id=$2`,[b,a]
    ))).rejects.toMatchObject({code:'42501'});
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('set local role anon');
      await expect(client.query(`select * from ${table}`)).rejects.toMatchObject({code:'42501'});
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('removes only the deleted account checkpoint through cascade', async () => {
    const k = {...key,scriptKey:'synthetic.delete'};
    const c = randomUUID();
    await pool.query(
      `insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
       values($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,'',now(),'{}','{}',now(),now())`,
      [c,c+'@rts.test'],
    );
    try {
      await repo.save(c,{...k,expectedRevision:0,nextParagraph:0,state:'active'});
      await repo.save(a,{...k,expectedRevision:0,nextParagraph:0,state:'active'});
      await pool.query('delete from auth.users where id=$1',[c]);
      expect((await pool.query(`select * from ${table} where user_id=$1`,[c])).rowCount).toBe(0);
      expect(await repo.get(a,k)).toMatchObject({revision:1});
    } finally {
      await pool.query('delete from auth.users where id=$1',[c]);
    }
  });
});
