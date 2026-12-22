import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { authorizeVoiceUpgrade,attachPrivateVoiceSocket } from '../../server/services/agent-x-voice/private-voice-host.mjs';

const actor='12345678-1234-1234-1234-123456789abc';
const origin='https://private.example';
const deps={enabled:true,deployment:'preview',trustedOrigin:origin,roster:[actor],authorizeActor:async()=>actor};
const request=(headers={},url=origin+'/api/agent-x/private/voice')=>new Request(url,{headers:{origin,upgrade:'websocket',...headers}});
test('preview flag, exact origin and verified roster gate before upgrade',async()=>{
 assert.deepEqual(await authorizeVoiceUpgrade(request(),deps),{kind:'ready',actorId:actor});
 let calls=0;
 const auth=async()=>{calls++;return actor;};
 for(const d of [{enabled:false},{deployment:'production'},{deployment:undefined},{trustedOrigin:'http://private.example'},{roster:[]}]){
  assert.equal((await authorizeVoiceUpgrade(request(),{...deps,...d,authorizeActor:auth})).kind,'disabled');
 }
 assert.equal((await authorizeVoiceUpgrade(request({origin:'https://other.example'}),{...deps,authorizeActor:auth})).kind,'forbidden');
 assert.equal((await authorizeVoiceUpgrade(request({},'https://other.example/voice'),{...deps,authorizeActor:auth})).kind,'forbidden');
 assert.equal((await authorizeVoiceUpgrade(request({'sec-fetch-site':'cross-site'}),{...deps,authorizeActor:auth})).kind,'forbidden');
 assert.equal((await authorizeVoiceUpgrade(request({upgrade:'not-websocket'}),{...deps,authorizeActor:auth})).kind,'invalid_upgrade');
 assert.equal(calls,0);
 assert.equal((await authorizeVoiceUpgrade(request(),{...deps,authorizeActor:async()=>null})).kind,'authentication_required');
 assert.equal((await authorizeVoiceUpgrade(request(),{...deps,authorizeActor:async()=>actor.replace('abc','def')})).kind,'authentication_required');
});
class Socket extends EventEmitter{
 readyState=1;bufferedAmount=0;sent=[];codes=[];
 send(raw){this.sent.push(JSON.parse(raw));}
 close(code){this.codes.push(code);this.readyState=3;this.emit('close');}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('interrupt reaches engine while rendering; disconnect drops late replies and disposes once',async()=>{
 const socket=new Socket();let dispose=0,release;
 const pending=new Promise(r=>{release=r;});
 const received=[];
 attachPrivateVoiceSocket(socket,{dispose:()=>dispose++,receive:async raw=>{
  received.push(raw);return raw==='render'?pending:{id:'interrupt',kind:'interrupt_pending'};
 }});
 socket.emit('message',Buffer.from('render'),false);
 socket.emit('message',Buffer.from('interrupt'),false);
 await tick();
 assert.deepEqual(received,['render','interrupt']);
 assert.deepEqual(socket.sent,[{id:'interrupt',kind:'interrupt_pending'}]);
 socket.emit('close');socket.emit('error');release({id:'render',kind:'audio'});
 await tick();
 assert.equal(dispose,1);assert.equal(socket.sent.length,1);
});
test('invalid UTF-8, binary, oversize and excessive in-flight frames close without executing extra actions',async()=>{
 for(const [payload,binary] of [[Buffer.from([0xff]),false],[Buffer.from('hi'),true],['x'.repeat(80001),false]]){
  const socket=new Socket();let count=0,disposed=0;
  attachPrivateVoiceSocket(socket,{receive:async()=>{count++;return {};},dispose:()=>disposed++});
  socket.emit('message',payload,binary);
  assert.deepEqual(socket.codes,[1008]);assert.equal(count,0);assert.equal(disposed,1);
 }
 const socket=new Socket();let count=0;
 attachPrivateVoiceSocket(socket,{receive:()=>{count++;return new Promise(()=>{});},dispose:()=>{}});
 for(let i=0;i<17;i++)socket.emit('message','hold',false);
 assert.equal(count,16);assert.deepEqual(socket.codes,[1008]);
});
test('outbound backpressure and engine errors close without leaking payload or exceptions',async()=>{
 const socket=new Socket();socket.bufferedAmount=3000000;
 attachPrivateVoiceSocket(socket,{receive:async()=>({kind:'audio'}),dispose:()=>{}});
 socket.emit('message','render',false);await tick();
 assert.deepEqual(socket.codes,[1009]);assert.deepEqual(socket.sent,[]);
 const bad=new Socket();attachPrivateVoiceSocket(bad,{receive:async()=>{throw new Error('secret');},dispose:()=>{}});
 bad.emit('message','open',false);await tick();
 assert.deepEqual(bad.codes,[1011]);assert.deepEqual(bad.sent,[]);
});
