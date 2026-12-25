import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {appendNativeLiveBuffer} from '../server/ai/agent-x-native-live-buffer.mjs';
import {formationPrefill} from '../server/ai/agent-x-formation-prefill.mjs';
const commands=Array.from({length:15},(_,i)=>({type:i===14?'session.instructions.append':'session.thinking.append',delegation_id:null,content:'packet '+i}));
function socket(delay,stopAt=-1){
 const s=new EventEmitter();s.readyState=1;s.sent=[];
 s.close=()=>{s.readyState=3};s.terminate=s.close;
 s.send=raw=>{const e=JSON.parse(raw);s.sent.push(e);if(s.sent.length!==stopAt)setTimeout(()=>s.emit('message',JSON.stringify({type:e.type==='session.thinking.append'?'session.thinking.appended':'session.instructions.appended',client_event_id:e.event_id}),false),delay)};
 return s;
}
test('15 consecutive acknowledgments can take more than twenty seconds; release remains last',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const s=socket(2000);
 const p=appendNativeLiveBuffer('live_test',{connect:()=>s,commands,maxCommands:32,timeoutMs:55000,stallMs:12000});
 s.emit('open');
 for(let i=0;i<10;i++)t.mock.timers.tick(2000);
 assert.equal(s.sent.length,11);assert.ok(s.sent.every(e=>e.type==='session.thinking.append'));
 for(let i=0;i<5;i++)t.mock.timers.tick(2000);
 assert.deepEqual(await p,{acknowledged:15});assert.equal(s.sent.at(-1).type,'session.instructions.append');
});
test('stalled packet does not proceed or release',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const s=socket(1000,3);
 const p=appendNativeLiveBuffer('live_test',{connect:()=>s,commands,maxCommands:32,timeoutMs:55000,stallMs:12000});
 const rejection=assert.rejects(p,e=>e.stage==='ack_stalled'&&e.acknowledged===2&&e.total===15);
 s.emit('open');t.mock.timers.tick(1000);t.mock.timers.tick(1000);t.mock.timers.tick(12000);
 await rejection;assert.equal(s.sent.length,3);assert.equal(s.readyState,3);
});
test('absolute deadline still fails closed despite ongoing acknowledgments',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const s=socket(2000);
 const p=appendNativeLiveBuffer('live_test',{connect:()=>s,commands,maxCommands:32,timeoutMs:22000,stallMs:12000});
 const rejection=assert.rejects(p,e=>e.stage==='deadline'&&e.acknowledged<15);
 s.emit('open');for(let i=0;i<11;i++)t.mock.timers.tick(2000);
 await rejection;assert.ok(s.sent.every(e=>e.type==='session.thinking.append'));
});
test('provider rejection retains safe code and count',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const s=socket(1000);
 const p=appendNativeLiveBuffer('live_test',{connect:()=>s,commands,maxCommands:32,timeoutMs:55000,stallMs:12000});
 const rejection=assert.rejects(p,e=>e.stage==='provider_error'&&e.code==='invalid_request'&&e.acknowledged===1);
 s.emit('open');t.mock.timers.tick(1000);s.emit('message',JSON.stringify({type:'error',error:{code:'invalid_request',message:'not logged'}}),false);
 await rejection;
});
test('formation packets preserve full source and defer teaching to final instruction',()=>{
 const paragraphs=Array.from({length:50},(_,i)=>'paragraph '+i+' '+ 'a'.repeat(370));
 const packets=formationPrefill('see-yourself',paragraphs,'24h');
 const reconstructed=packets.slice(0,-1).map(x=>x.content.split('\n\n').slice(1).join('\n\n')).join('\n\n');
 assert.equal(reconstructed,paragraphs.join('\n\n'));assert.ok(packets.slice(0,-1).every(x=>x.content.includes('do not speak any teaching until the final readiness instruction arrives')&&x.content.length<=2000));assert.equal(packets.at(-1).type,'session.instructions.append');
});
