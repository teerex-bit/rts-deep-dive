import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDemoBrowserTrace} from '../../components/agent-x/demo-browser-trace.mjs';
import {traceVoiceConnection} from '../../server/services/agent-x-voice/demo-trace.mjs';
test('browser demo is opt-in, same-tab durable and owner-isolated; clear removes evidence',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const a=makeDemoBrowserTrace(storage,'a',()=>123);
 assert.equal(a.add('participant_reply',{text:'before opt-in'}),false);
 assert.equal(data.size,0);
 assert.equal(a.start(),true);
 assert.equal(a.add('participant_reply',{text:'test'}),true);
 const resumed=makeDemoBrowserTrace(storage,'a',()=>124);
 assert.equal(resumed.active(),true);assert.equal(resumed.read().events.length,1);
 assert.equal(makeDemoBrowserTrace(storage,'b').active(),false);
 resumed.add('session_open',{sessionKey:'awaken'});assert.equal(resumed.read().events.length,2);
 resumed.clear();assert.equal(a.active(),false);
});
test('server traces action, result, latency and session mode without transcript, audio or credentials',async()=>{
 const events=[];let disposed=0,t=0;
 const expected={kind:'audio',text:'guide secret',base64:'raw bytes',id:'other'};
 const session=traceVoiceConnection({receive:async raw=>JSON.parse(raw).action==='open'?{kind:'ready',sessionKey:'awaken',mode:'welcome-back-and-restart'}:expected,dispose:()=>disposed++},{id:'test-connection',log:e=>events.push(e),now:()=>++t});
 await session.receive(JSON.stringify({action:'open',password:'private password'}));
 const out=await session.receive(JSON.stringify({action:'submit',transcript:'private words',id:'user identifier'}));assert.equal(out,expected);
 session.dispose();assert.equal(disposed,1);
 assert.deepEqual(events.map(e=>e.event),['connection_open','request','reply','request','reply','connection_close']);
 assert.equal(events[2].sessionKey,'awaken');assert.equal(events[2].mode,'welcome-back-and-restart');assert.equal(events[4].kind,'audio');
 assert.doesNotMatch(JSON.stringify(events),/guide secret|raw bytes|private password|private words|user identifier/);
});
test('a failing trace sink never changes the underlying connection response',async()=>{
 const session=traceVoiceConnection({receive:async()=>({kind:'ready'}),dispose:()=>{}},{id:'test',log:()=>{throw Error('log failed');}});
 assert.deepEqual(await session.receive('{"action":"open"}'),{kind:'ready'});session.dispose();
});

test('trace storage failures do not interrupt the application',()=>{
 const trace=makeDemoBrowserTrace({getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}},'a');
 assert.equal(trace.start(),false);assert.equal(trace.active(),false);assert.equal(trace.add('event'),false);trace.clear();
});
