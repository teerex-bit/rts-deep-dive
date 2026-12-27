import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {appendNativeLiveBuffer} from '../../server/ai/agent-x-native-live-buffer.mjs';
function setup({ack=true}={}){
 const s=new EventEmitter();s.readyState=1;s.sent=[];s.detached=0;
 s.close=()=>{s.detached++;s.emit('close')};s.terminate=s.close;
 s.send=raw=>{const c=JSON.parse(raw);s.sent.push(c);if(ack)queueMicrotask(()=>{s.emit('message',JSON.stringify({type:c.type+'ed',client_event_id:'old'}));s.emit('message',JSON.stringify({type:c.type+'ed',client_event_id:c.event_id}))})};
 const connect=id=>{assert.equal(id,'live_test');queueMicrotask(()=>s.emit('open'));return s};
 return {s,connect}
}
test('each short attachment acknowledges text and detaches without closing primary session',async()=>{
 for(let i=0;i<2;i++){
  const {s,connect}=setup();
  assert.deepEqual(await appendNativeLiveBuffer('live_test',{connect,commands:[{type:'session.thinking.append',content:'Approved text fixture.',delegation_id:null},{type:'session.instructions.append',content:'Use the fixture only.',delegation_id:null}]}),{acknowledged:2});
  assert.equal(s.detached,1);assert.equal(s.sent.length,2);assert.ok(!s.sent.some(c=>c.type==='session.close'));
 }
});
test('rejects unapproved command shapes before opening a socket',async()=>{
 await assert.rejects(appendNativeLiveBuffer('live_test',{connect(){assert.fail('opened')},commands:[{type:'session.close',content:'bad',delegation_id:null}]}));
});
test('timeout detaches and never declares delivery',async()=>{
 const {s,connect}=setup({ack:false});
 await assert.rejects(appendNativeLiveBuffer('live_test',{connect,commands:[{type:'session.thinking.append',content:'Fixture.',delegation_id:null}],timeoutMs:100}),{message:'Live buffer deadline',stage:'deadline',acknowledged:0,total:1});
 assert.equal(s.detached,1);assert.equal(s.sent.length,1);assert.ok(!s.sent.some(c=>c.type==='session.close'));
});
test('a missing acknowledgement trips the stall deadline without closing the primary session',async()=>{
 const {s,connect}=setup({ack:false});
 await assert.rejects(appendNativeLiveBuffer('live_test',{connect,commands:[{type:'session.thinking.append',content:'Fixture.',delegation_id:null}],timeoutMs:5000,stallMs:100}),{message:'Live buffer ack_stalled',stage:'ack_stalled',acknowledged:0,total:1});
 assert.equal(s.detached,1);assert.equal(s.sent.length,1);assert.ok(!s.sent.some(c=>c.type==='session.close'));
});
