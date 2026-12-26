import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPrivatePilotBudgets} from './agent-x-private-budget.ts';

const config={enabled:true,deployment:'preview',voiceProfile:'voice-profile'};
function setup(allowed=true){
  const queries=[];
  const database={async query(sql,params){
    queries.push({sql,params});
    // Simulates a fully exhausted historical reservation counter: only a policy
    // read can succeed; cumulative-counter SQL or any write fails.
    assert.match(sql,/^select 1 /i);
    assert.doesNotMatch(sql,/reserved_microusd|cap_microusd|\b(?:insert|update|delete)\b/i);
    return {rowCount:allowed?1:0};
  }};
  return {queries,...createPrivatePilotBudgets(database,config)};
}
test('repeated calls and settlement perform policy reads only, regardless of historical holds',async()=>{
  const {queries,guideBudget,voiceBudget,transcriptionBudget}=setup();
  for(let i=0;i<5;i++){
    const g=await guideBudget.reserve({model:'gpt-5.2',inputBytes:123,maxOutputTokens:4096});
    const v=await voiceBudget.reserve({}, {inputCharacters:123});
    const t=await transcriptionBudget.reserve({model:'transcription',inputBytes:123,durationMs:123});
    assert.ok(g&&v&&t);
    for(const x of [g,v,t])await x.settle({kind:'success',usage:null});
  }
  assert.equal(queries.length,15);
  assert.match(queries[0].sql,/enabled and expires_at>clock_timestamp\(\)/);
  assert.match(queries[0].sql,/guide_model=\$2 and guide_max_input_bytes >= \$3 and guide_max_output_tokens >= \$4/);
});
test('disabled or expired policy prevents call; invalid input never queries database',async()=>{
  const f=setup(false);
  assert.equal(await f.guideBudget.reserve({model:'gpt-5.2',inputBytes:123,maxOutputTokens:4096}),null);
  assert.equal(await f.guideBudget.reserve({model:'gpt-5.2',inputBytes:0,maxOutputTokens:4096}),null);
  assert.equal(f.queries.length,1);
});
test('production still denied before any policy query',async()=>{
  const x=createPrivatePilotBudgets({query:async()=>{throw Error('must not query')}},{...config,deployment:'production'});
  assert.equal(await x.guideBudget.reserve({model:'gpt-5.2',inputBytes:123,maxOutputTokens:4096}),null);
});
test('native start and diagnostic paths preserve private policy and guard without ledger mutation',()=>{
  const route=readFileSync(new URL('../../app/api/agent-x/private/native-live-buffer-probe/route.ts',import.meta.url),'utf8');
  assert.doesNotMatch(route,/pilot_budget_reservations|cap_microusd|budget_blocked/);
  assert.equal([...route.matchAll(/if\(!await privatePilotPolicyEnabled\(config\)\)/g)].length,2);
  assert.match(route,/VERCEL_ENV!=='preview'/);
  assert.match(route,/verifiedPrivateActor\(config\)/);
  assert.match(route,/startRecordingGuard\(config,guardClaim\)/);
  const cfg=readFileSync(new URL('./agent-x-private-config.ts',import.meta.url),'utf8');
  assert.doesNotMatch(cfg,/reserved_microusd|cap_microusd/);
  assert.match(cfg,/enabled and expires_at>clock_timestamp\(\)/);
});
