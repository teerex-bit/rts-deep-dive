import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProbeClaim,readProbeClaim,runProbeGuard,PROBE_GUARD_MS} from '../../server/ai/agent-x-native-live-probe-watchdog.mjs';
const secret='test-only-12345678901234567890';
const claim={sessionId:'live_test',actorId:'test-actor',startedAt:10000,deadline:10000+PROBE_GUARD_MS};
test('signed test claim binds actor and session to a fixed expiration',()=>{
 const token=makeProbeClaim(claim,secret);
 assert.deepEqual(readProbeClaim(token,secret,10000),claim);
 assert.equal(readProbeClaim(token+'x',secret,10000),null);
 assert.equal(readProbeClaim(token,secret,claim.deadline+31000),null);
 assert.throws(()=>makeProbeClaim({...claim,deadline:claim.deadline+1},secret));
});
test('each successful guard request runs for two minutes or less, then the deadline closes',async()=>{
 let now=10000,steps=[],close=0,next=0;
 const deps={now:()=>now,wait:async ms=>{steps.push(ms);now+=ms},continueGuard:async()=>{next++;return true},close:async id=>{assert.equal(id,claim.sessionId);close++}};
 while(now<claim.deadline)await runProbeGuard(claim,deps);
 assert.deepEqual(steps,[...Array(15).fill(120000),30000]);assert.equal(next,15);assert.equal(close,1);
});
test('two failed continuations close early after one bounded two-second retry',async()=>{
 let now=10000,closed=0,attempts=0;const waits=[],reports=[];
 await runProbeGuard(claim,{now:()=>now,wait:async ms=>{waits.push(ms);now+=ms},continueGuard:async()=>{attempts++;return false},close:async id=>{assert.equal(id,claim.sessionId);closed++},report:r=>reports.push(r)});
 assert.deepEqual(waits,[120000,2000]);assert.equal(attempts,2);assert.equal(now,132000);assert.equal(closed,1);assert.deepEqual(reports,['continuation_retry','early_close_confirmed']);
});
test('a single transient continuation failure recovers without changing the authenticated deadline',async()=>{
 let now=10000,attempts=0;const waits=[],reports=[];
 const originalDeadline=claim.deadline;
 await runProbeGuard(claim,{now:()=>now,wait:async ms=>{waits.push(ms);now+=ms},continueGuard:async()=>++attempts===2,close:async()=>assert.fail('closed a recovered session'),report:r=>reports.push(r)});
 assert.deepEqual(waits,[120000,2000]);assert.equal(attempts,2);assert.equal(now,132000);assert.equal(claim.deadline,originalDeadline);assert.deepEqual(reports,['continuation_retry','continuation_recovered']);
});
