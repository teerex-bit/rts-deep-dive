import test from 'node:test';import assert from 'node:assert/strict';
import {guardCheckDelay,guardShouldClose} from '../server/ai/agent-x-native-heartbeat.mjs';
import {makeProbeClaim,readProbeClaim,PROBE_GUARD_MS} from '../server/ai/agent-x-native-live-probe-watchdog.mjs';
test('independent heartbeat simulation stays open beyond ten minutes despite missing two browser heartbeats',()=>{
 const deadline=PROBE_GUARD_MS;let last=0;let callbacks=[guardCheckDelay(deadline,0)];
 for(let now=1000;now<15*60000;now+=1000){
  if((now%30000===0&&now!==600000&&now!==630000)||now%40000===0){last=now;callbacks.push(now+guardCheckDelay(deadline,now));}
  for(const end of callbacks.filter(t=>t===now))assert.equal(guardShouldClose({deadline,heartbeat:last,now:end}),false);
 }
});
test('abandoned and hard deadline close, fresh heartbeat does not',()=>{
 assert.equal(guardShouldClose({deadline:1830000,heartbeat:0,now:100000}),true);
 assert.equal(guardShouldClose({deadline:1830000,heartbeat:1829000,now:1830000}),true);
 assert.equal(guardShouldClose({deadline:1830000,heartbeat:590000,now:600000}),false);
 assert.equal(guardShouldClose({deadline:1830000,heartbeat:0,now:1800000,complete:true}),false);
 assert.equal(guardCheckDelay(1830000,1810000),21000);
});
test('signed heartbeat is bound to recording and immutable deadline',()=>{
 const secret='test-secret-longer-than-twenty',claim={sessionId:'live_test',actorId:'actor',recordingId:'562e7aa6-45ac-498e-9970-ffa2dc423ea0',startedAt:1000,deadline:1000+PROBE_GUARD_MS};
 const token=makeProbeClaim(claim,secret);assert.deepEqual(readProbeClaim(token,secret,2000),claim);
 assert.equal(readProbeClaim(token+'x',secret,2000),null);
 assert.throws(()=>makeProbeClaim({...claim,deadline:claim.deadline+1000},secret));
});
