import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {armNativeLiveSideband} from '../../server/ai/agent-x-native-live-sideband.mjs';
function fake(){
 const socket=new EventEmitter();const sent=[],reports=[],jobs=[],timers=new Map();let next=0,terminated=0;
 socket.send=s=>sent.push(JSON.parse(s));socket.terminate=()=>{terminated++};
 const deps={connect:id=>{assert.equal(id,'live_example');queueMicrotask(()=>socket.emit('open'));return socket},
  hold:p=>jobs.push(p),report:r=>reports.push(r),
  setTimer:(fn,ms)=>{const id=++next;timers.set(id,{fn,ms});return id},clearTimer:id=>timers.delete(id),deadlineMs:60000};
 return {socket,sent,reports,jobs,timers,deps,terminated:()=>terminated,fire:ms=>{const row=[...timers].find(([,t])=>t.ms===ms);assert.ok(row);timers.delete(row[0]);row[1].fn()}};
}
const emit=(s,e)=>s.emit('message',Buffer.from(JSON.stringify(e)),false);
test('holds server sideband, sends close at deadline, waits for final usage',async()=>{
 const f=fake();assert.equal(await armNativeLiveSideband('live_example',f.deps),true);
 assert.equal(f.jobs.length,1);f.fire(60000);assert.deepEqual(f.sent,[{type:'session.close'}]);
 assert.equal(f.terminated(),0);emit(f.socket,{type:'session.closed',reason:'close_requested',usage:{seconds:61}});await f.jobs[0];
 assert.equal(f.terminated(),1);assert.deepEqual(f.reports,[{kind:'closed',seconds:61}]);
});
test('does not retain or forward conversation contents',async()=>{
 const f=fake();await armNativeLiveSideband('live_example',f.deps);
 emit(f.socket,{type:'session.output_transcript.delta',delta:'private words'});
 emit(f.socket,{type:'session.input_audio.append',audio:'private audio'});
 assert.deepEqual(f.reports,[]);emit(f.socket,{type:'session.closed',usage:{seconds:2}});await f.jobs[0];
 assert.deepEqual(f.reports,[{kind:'closed',seconds:2}]);
});
test('disconnect and missing close confirmation are never reported as successful closure',async()=>{
 const f=fake();await armNativeLiveSideband('live_example',f.deps);f.socket.emit('close');await f.jobs[0];assert.deepEqual(f.reports,[{kind:'unconfirmed'}]);
 const g=fake();await armNativeLiveSideband('live_example',g.deps);g.fire(60000);g.fire(15000);await g.jobs[0];assert.deepEqual(g.reports,[{kind:'unconfirmed'}]);
});
test('rejects missing server lifecycle and failed attachment without claiming armed',async()=>{
 const f=fake();assert.equal(await armNativeLiveSideband('live_example',{...f.deps,hold:undefined}),false);
 const g=fake();g.deps.connect=()=>{queueMicrotask(()=>g.socket.emit('error',Error('connection failed')));return g.socket};
 assert.equal(await armNativeLiveSideband('live_example',g.deps),false);
 await g.jobs[0];assert.deepEqual(g.reports,[{kind:'unconfirmed'}]);
});

import {nativeLiveSidebandTransport} from '../../server/ai/agent-x-native-live-sideband.mjs';
test('uses the official same-session attach URL with key in server headers only',()=>{
 class Socket{constructor(url,options){this.url=url;this.options=options}}
 const socket=nativeLiveSidebandTransport('live_example','test_key',Socket);
 assert.equal(socket.url,'wss://api.openai.com/v1/live/sessions/live_example/attach');
 assert.equal(socket.options.headers.Authorization,'Bearer test_key');
 assert.equal(socket.options.handshakeTimeout,10000);
 assert.throws(()=>nativeLiveSidebandTransport('../wrong','test_key',Socket));
});

import {createNativeKnowledgeConversation,nativeKnowledgeIndex} from '../../server/ai/agent-x-native-knowledge.mjs';
test('same server sideband returns approved knowledge to the delegated Live session without browser changes',async()=>{
 const f=fake();const index=nativeKnowledgeIndex({governance:{standard:{paragraphs:['Guide with patience.']},knowledge:{paragraphs:['The soul integrates the person.']},alignment:{paragraphs:['Formation takes time.']}},sections:[{sessionKey:'introduction',paragraphs:['God welcomes us.']}],introduction:[{text:'God welcomes us.'}]});
 assert.equal(await armNativeLiveSideband('live_example',{...f.deps,knowledgeFactory:send=>createNativeKnowledgeConversation(index,{send})}),true);
 emit(f.socket,{type:'session.input_transcript.delta',delta:'What is the soul?'});emit(f.socket,{type:'session.delegation.created',delegation:{id:'item_question',target:'client'}});
 assert.equal(f.sent[0].type,'session.thinking.append');assert.equal(f.sent[0].delegation_id,'item_question');assert.match(f.sent[0].content,/The soul integrates the person/);assert.equal(f.sent.at(-1).type,'session.instructions.append');assert.deepEqual(f.reports,[]);
 emit(f.socket,{type:'session.closed',usage:{seconds:5}});await f.jobs[0];
});
