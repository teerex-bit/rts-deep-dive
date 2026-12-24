import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgentXTextSession } from '../../server/services/agent-x-text-session';
import { createAgentXVoiceConnection } from '../../server/services/agent-x-voice-connection';
import { openAgentXSession } from '../../server/services/agent-x-session-service';
import { agentXCheckpointRepository, hasAgentXPriorCheckpoint } from '../../server/data/agent-x-checkpoint-repository';
import { sourceDigest, resolveApprovedAgentXSession } from '../../server/ai/agent-x-approved-source';
import { createTestPool } from '../helpers/db';

const pool = createTestPool();
const repository = agentXCheckpointRepository(pool);
const a = randomUUID(), b = randomUUID();
const keys = ['introduction','awaken','see-yourself','see-god','become','join'];
const sources = JSON.stringify(Object.fromEntries(keys.map(key => {
  const paragraphs = key === 'become' ? ['first', 'BECOME5 / 8', 'second'] : [key, 'synthetic teaching'];
  return [key, { documentId: 'fixture-' + key, revision: 'fixture-1', sha256: sourceDigest(paragraphs), paragraphs }];
})));
const auth = (id: string) => ({ auth: { getUser: async () => ({ data: { user: { id, email: null } }, error: null }) } });

beforeAll(async () => {
  for (const id of [a,b]) await pool.query(
    `insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
      raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,'',now(),'{}','{}',now(),now())`, [id,id+'@rts.test']);
});
afterAll(async () => {
  await pool.query('delete from auth.users where id=any($1::uuid[])', [[a,b]]);
  await pool.end();
});

describe('Agent X authenticated session service with database checkpoints', () => {
  it('isolates two participants and restarts only the unfinished authored session', async () => {
    expect(await hasAgentXPriorCheckpoint(pool,a)).toBe(false);
    expect(await hasAgentXPriorCheckpoint(pool,b)).toBe(false);
    const beginA = await openAgentXSession({ repository, sources, actorClient: auth(a) });
    expect(beginA).toMatchObject({ kind: 'ready', mode: 'begin', source: { sessionKey: 'introduction' } });
    const key = resolveApprovedAgentXSession('introduction', sources);
    expect(await repository.get(b, key)).toBeNull();
    expect(await hasAgentXPriorCheckpoint(pool,a)).toBe(true);
    expect(await hasAgentXPriorCheckpoint(pool,b)).toBe(false);
    expect(await repository.save(a, { ...key, expectedRevision: 1, state: 'paused' })).toMatchObject({ state: 'paused' });
    const returnA = await openAgentXSession({ repository, sources, actorClient: auth(a) });
    expect(returnA).toMatchObject({ kind: 'ready', mode: 'welcome-back-and-restart', checkpoint: { state: 'active', revision: 3 } });
    const beginB = await openAgentXSession({ repository, sources, actorClient: auth(b) });
    expect(beginB).toMatchObject({ kind: 'ready', mode: 'begin', checkpoint: { revision: 1 } });
    const governance=JSON.stringify(Object.fromEntries(['standard','knowledge','alignment'].map(k=>{
      const paragraphs=['fixture '+k];
      return [k,{documentId:'fixture-'+k,revision:'fixture-1',sha256:sourceDigest(paragraphs),paragraphs}];
    })));
    const connection=createAgentXVoiceConnection({enabled:true,deployment:'preview',authorizeActor:async()=>a,
      start:()=>createAgentXTextSession({repository,sources,governance,actorClient:auth(a),model:'fixture',maxOutputTokens:100,
        provider:{respond:async()=>({kind:'success',text:'synthetic teaching',usage:null})},
        budget:{reserve:async()=>({settle:async()=>{}})}}),
      renderer:{render:async text=>({kind:'success',verified:true,transcript:text,bytes:new Uint8Array([1,2,3])})},
      budget:{reserve:async()=>({settle:async()=>{}})}});
    const send=(id:string,action:string,extra:Record<string,unknown>={})=>connection.receive(JSON.stringify({id,action,...extra}));
    expect(await send('open','open',{consent:true})).toMatchObject({kind:'ready',mode:'welcome-back-and-restart'});
    expect(await send('early','complete')).toMatchObject({kind:'not_ready'});
    const turn=await send('begin','begin');
    expect(turn.kind).toBe('ready');
    expect(await send('render','render',{turnId:turn.turnId,index:0})).toMatchObject({kind:'audio',text:'Welcome back.\n\n',hasNext:true});
    expect(await send('ack','acknowledge',{turnId:turn.turnId,index:0})).toMatchObject({kind:'acknowledged'});
    expect(await send('greeting-only','complete')).toMatchObject({kind:'not_ready'});
    expect(await send('render-teaching','render',{turnId:turn.turnId,index:1})).toMatchObject({kind:'audio',text:'synthetic teaching',hasNext:false});
    expect(await send('ack-teaching','acknowledge',{turnId:turn.turnId,index:1})).toMatchObject({kind:'delivered',completionReady:true});
    expect(await repository.get(a,key)).toMatchObject({state:'active',revision:3});
    expect(await send('complete','complete')).toMatchObject({kind:'session_completed'});
    expect(await repository.get(a,key)).toMatchObject({state:'completed',revision:4,completedAt:expect.any(Date)});
    expect(await openAgentXSession({ repository, sources, actorClient: auth(a) })).toMatchObject({
      kind: 'ready', mode: 'begin', source: { sessionKey: 'awaken' },
    });
    expect(await openAgentXSession({ repository, sources, actorClient: auth(b) })).toMatchObject({
      kind: 'ready', mode: 'welcome-back-and-restart', source: { sessionKey: 'introduction' },
    });
  });
});
