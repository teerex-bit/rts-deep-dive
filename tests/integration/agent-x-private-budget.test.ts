import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrivatePilotBudgets } from '../../server/services/agent-x-private-budget';
import { createTestPool, withAuthenticatedActor } from '../helpers/db';
import { randomUUID } from 'node:crypto';

const pool=createTestPool();
const binding={actorId:randomUUID(),revision:1,handle:'synthetic'};
const cfg={enabled:true,deployment:'preview',voiceProfile:'fixture-voice'};
const guide={actorId:binding.actorId,model:'fixture-model',inputBytes:500,maxOutputTokens:100};
const voice={turnId:'fixture-turn',index:0,inputCharacters:80};
const create=()=>createPrivatePilotBudgets(pool,cfg);
const clear=async()=>{
  await pool.query('delete from rts_agent_x.pilot_budget_reservations');
  await pool.query('delete from rts_agent_x.pilot_budget');
};
beforeEach(async()=>{
  await clear();
  await pool.query(`insert into rts_agent_x.pilot_budget
    (budget_key,enabled,expires_at,cap_microusd,guide_model,guide_max_input_bytes,guide_max_output_tokens,
      guide_call_microusd,voice_profile,voice_max_characters,voice_call_microusd)
    values ('private-pilot',true,now()+interval '1 hour',100,'fixture-model',1000,200,30,'fixture-voice',100,20)`);
});
afterAll(async()=>{await clear();await pool.end();});
describe('private Agent X durable reservation ceiling',()=>{
  it('serializes independent guide and voice workers against one cap',async()=>{
    const allocations=await Promise.all(Array.from({length:12},(_,i)=>i%2?
      create().guideBudget.reserve(guide):create().voiceBudget.reserve(binding,voice)));
    const accepted=allocations.filter(x=>x!==null);
    const row=(await pool.query('select reserved_microusd::int as total from rts_agent_x.pilot_budget')).rows[0];
    const ledger=(await pool.query('select sum(reserved_microusd)::int as total,count(*)::int as count from rts_agent_x.pilot_budget_reservations')).rows[0];
    expect(row.total).toBeGreaterThanOrEqual(80);
    expect(row.total).toBeLessThanOrEqual(100);
    expect(ledger).toEqual({total:row.total,count:accepted.length});
    expect(await create().guideBudget.reserve(guide)).toBeNull();
  });
  it('retains unknown and abandoned charges across adapter recreation',async()=>{
    const a=await create().guideBudget.reserve(guide);
    if(!a)throw new Error('Expected guide reservation');
    await a.settle({kind:'timeout',usage:null});
    await expect(a.settle({kind:'timeout',usage:null})).rejects.toThrow('settlement');
    const b=await create().guideBudget.reserve(guide);
    expect(b).not.toBeNull(); // intentionally abandon
    const c=await create().voiceBudget.reserve(binding,voice);
    if(!c)throw new Error('Expected voice reservation');
    await c.settle({kind:'not_dispatched',usage:null});
    const d=await create().voiceBudget.reserve(binding,voice);
    expect(d).not.toBeNull();
    expect(await create().voiceBudget.reserve(binding,voice)).toBeNull();
    expect((await pool.query('select reserved_microusd::int as total from rts_agent_x.pilot_budget')).rows[0].total).toBe(100);
    expect((await pool.query('select count(*)::int as n from rts_agent_x.pilot_budget_reservations where settled_at is null')).rows[0].n).toBe(2);
  });
  it('fails closed for absent, expired, disabled, invalid and unapproved configurations',async()=>{
    expect(await create().guideBudget.reserve({...guide,model:'other'})).toBeNull();
    expect(await create().guideBudget.reserve({...guide,inputBytes:1001})).toBeNull();
    expect(await create().guideBudget.reserve({...guide,maxOutputTokens:201})).toBeNull();
    expect(await create().voiceBudget.reserve(binding,{...voice,inputCharacters:101})).toBeNull();
    expect(await createPrivatePilotBudgets(pool,{...cfg,voiceProfile:'other'}).voiceBudget.reserve(binding,voice)).toBeNull();
    expect(await createPrivatePilotBudgets(pool,{...cfg,deployment:'production'}).guideBudget.reserve(guide)).toBeNull();
    await pool.query('update rts_agent_x.pilot_budget set expires_at=now()');
    expect(await create().guideBudget.reserve(guide)).toBeNull();
    await pool.query("update rts_agent_x.pilot_budget set expires_at=now()+interval '1 hour',enabled=false");
    expect(await create().voiceBudget.reserve(binding,voice)).toBeNull();
    await clear();
    expect(await create().guideBudget.reserve(guide)).toBeNull();
    expect(await createPrivatePilotBudgets({query:async()=>{throw new Error('offline');}} as unknown as typeof pool,cfg).guideBudget.reserve(guide)).toBeNull();
  });
  it('does not expose or allow participants to mutate the budget',async()=>{
    await expect(withAuthenticatedActor(pool,binding.actorId,client=>client.query('select * from rts_agent_x.pilot_budget'))).rejects.toMatchObject({code:'42501'});
    await expect(withAuthenticatedActor(pool,binding.actorId,client=>client.query('update rts_agent_x.pilot_budget set enabled=true'))).rejects.toMatchObject({code:'42501'});
  });
});

describe('speech recognition shares the private ceiling',()=>{
  const speech={model:'fixture-transcriber',inputBytes:1000,durationMs:1000};
  const enable=()=>pool.query(`update rts_agent_x.pilot_budget set
    transcription_model='fixture-transcriber', transcription_max_bytes=2000,
    transcription_max_duration_ms=2000,transcription_call_microusd=40`);
  it('requires reviewed speech limits and rejects invalid duration, bytes and model',async()=>{
    expect(await create().transcriptionBudget.reserve(speech)).toBeNull();
    await enable();
    for(const input of [{...speech,model:'other'},{...speech,inputBytes:2001},{...speech,durationMs:2001},{...speech,durationMs:0},{...speech,durationMs:NaN}]){
      expect(await create().transcriptionBudget.reserve(input)).toBeNull();
    }
    expect(await createPrivatePilotBudgets(pool,{...cfg,deployment:'production'}).transcriptionBudget.reserve(speech)).toBeNull();
    expect(await create().transcriptionBudget.reserve(speech)).not.toBeNull();
  });
  it('serializes speech, guide and render reservations without restoring uncertain charges',async()=>{
    await enable();
    const claims=await Promise.all([create().transcriptionBudget.reserve(speech),
      create().guideBudget.reserve(guide),create().voiceBudget.reserve(binding,voice)]);
    expect(claims.every(Boolean)).toBe(true);
    await claims[0]!.settle({kind:'timeout',usage:null});
    expect(await create().transcriptionBudget.reserve(speech)).toBeNull();
    const ledger=(await pool.query('select lane,reserved_microusd::int as cost from rts_agent_x.pilot_budget_reservations order by lane')).rows;
    expect(ledger).toEqual([{lane:'guide',cost:30},{lane:'transcription',cost:40},{lane:'voice',cost:20}]);
    expect((await pool.query('select reserved_microusd::int as total from rts_agent_x.pilot_budget')).rows[0].total).toBe(90);
  });
  it('rejects a partially provisioned policy',async()=>{
    await expect(pool.query("update rts_agent_x.pilot_budget set transcription_model='fixture-transcriber'")).rejects.toMatchObject({code:'23514'});
  });
});
