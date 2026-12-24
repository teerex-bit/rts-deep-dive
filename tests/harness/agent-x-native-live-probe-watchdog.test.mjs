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
test('a failed continuation closes early rather than running unbounded',async()=>{
 let now=10000,closed=0;
 await runProbeGuard(claim,{now:()=>now,wait:async ms=>{now+=ms},continueGuard:async()=>false,close:async()=>{closed++}});
 assert.equal(now,130000);assert.equal(closed,1);
});
