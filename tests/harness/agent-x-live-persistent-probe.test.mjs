import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {probePersistentLive} from '../../server/services/agent-x-live-persistent-probe.mjs';
const texts=['Welcome back.','This is the second approved passage.'];
const match=(a,b)=>a.trim()===b.trim();
test('one live socket accepts two direct instruction updates and reports separate speech timing',async()=>{
 let calls=0,appends=0;const sent=[];
 const socket=new EventEmitter();
 socket.terminate=()=>{};
 const emit=e=>queueMicrotask(()=>socket.emit('message',Buffer.from(JSON.stringify(e)),false));
 socket.send=raw=>{
   const msg=JSON.parse(raw);sent.push(msg.type);
   if(msg.type==='session.start')emit({type:'session.started'});
   if(msg.type==='session.instructions.append'){
     const text=texts[appends++];
     assert.ok(msg.content.includes(text));
     emit({type:'session.output_audio.delta',delta:Buffer.from([0,0,100,0,0,0,0,0]).toString('base64')});
     emit({type:'session.output_transcript.delta',delta:text});
   }
   if(msg.type==='session.close')emit({type:'session.closed',reason:'close_requested'});
 };
 const result=await probePersistentLive(texts,{voice:'vesper',connect:()=>{calls++;queueMicrotask(()=>socket.emit('open'));return socket;},match,tailMs:2,mismatchTailMs:5,timeoutMs:1000});
 assert.equal(calls,1);assert.equal(appends,2);assert.equal(sent.filter(x=>x==='session.start').length,1);
 assert.equal(sent.filter(x=>x==='session.close').length,1);
 assert.deepEqual(result.passages.map(p=>p.transcript),texts);
 assert.ok(result.passages.every(p=>p.firstAudioMs>=0));
 assert.ok(result.boundaryGapMs>=0);assert.equal(result.bytes.length,60);
});
test('persistent probe rejects unsolicited delegation instead of reaching the guide or database',async()=>{
 const socket=new EventEmitter();socket.terminate=()=>{};
 socket.send=raw=>{if(JSON.parse(raw).type==='session.start')queueMicrotask(()=>socket.emit('message',Buffer.from(JSON.stringify({type:'session.delegation.created'})),false));};
 await assert.rejects(probePersistentLive(texts,{voice:'vesper',connect:()=>{queueMicrotask(()=>socket.emit('open'));return socket;},match,tailMs:1,timeoutMs:1000}),/unexpected_event/);
});
