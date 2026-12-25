import test from 'node:test';
import assert from 'node:assert/strict';
import {runProbeGuard,makeProbeClaim,readProbeClaim} from './agent-x-native-live-probe-watchdog.mjs';

const start=1000000, deadline=start+1830000;
const claim={sessionId:'live_test',actorId:'actor-test',startedAt:start,deadline};
async function simulate({outcomes=[],at=start}={}){
 let clock=at;const attempts=[],closes=[],reports=[];
 await runProbeGuard(claim,{
  now:()=>clock,wait:async ms=>{clock+=ms},
  continueGuard:async()=>{attempts.push(clock);clock+=12000;const result=outcomes.shift();if(result instanceof Error)throw result;return result===true},
  close:async id=>{closes.push({id,at:clock});clock+=12000},
  report:s=>reports.push(s)
 });
 return {attempts,closes,reports,clock};
}
test('transient renewal failure does not close the live call',async()=>{
 const r=await simulate({outcomes:[false,true]});
 assert.equal(r.attempts.length,2);assert.deepEqual(r.closes,[]);assert.ok(r.clock-start<180000);
});
test('network error is retried without closing the live call',async()=>{
 const r=await simulate({outcomes:[new Error('timeout'),true]});
 assert.equal(r.attempts.length,2);assert.deepEqual(r.closes,[]);
});
test('persistent renewal failure closes within invocation bound',async()=>{
 const r=await simulate({outcomes:[false,false]});
 assert.equal(r.attempts.length,2);assert.deepEqual(r.closes.map(x=>x.id),['live_test']);assert.ok(r.clock-start<180000);
});
test('healthy renewal does not touch live session',async()=>{
 const r=await simulate({outcomes:[true]});
 assert.equal(r.attempts.length,1);assert.deepEqual(r.closes,[]);
});
test('fixed deadline closes instead of extending paid call',async()=>{
 const r=await simulate({at:deadline-30000,outcomes:[true]});
 assert.deepEqual(r.attempts,[]);assert.deepEqual(r.closes,[{id:'live_test',at:deadline}]);
});
test('retry cannot cross fixed deadline',async()=>{
 const r=await simulate({at:deadline-130000,outcomes:[false,true]});
 assert.deepEqual(r.attempts,[]);assert.equal(r.closes[0].at,deadline);
});
test('renewal cannot alter signed deadline',()=>{
 const secret='test-only-secret-not-a-credential';
 const original=makeProbeClaim(claim,secret);
 assert.equal(readProbeClaim(original,secret,start+120000).deadline,deadline);
 assert.throws(()=>makeProbeClaim({...claim,deadline:deadline+120000},secret));
});
