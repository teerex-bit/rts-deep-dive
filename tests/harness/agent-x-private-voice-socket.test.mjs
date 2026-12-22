import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateVoiceSocket} from '../../components/agent-x/private-voice-socket.mjs';

function harness(){
  let socket,disconnects=0,connections=0,next=0;
  const timers=new Map();
  class FakeSocket {
    readyState=0;
    listeners=new Map();
    sent=[];
    addEventListener(event,fn){this.listeners.set(event,fn);}
    emit(event,value={}){this.listeners.get(event)?.(value);}
    open(){this.readyState=1;this.emit('open');}
    send(raw){this.sent.push(JSON.parse(raw));}
    reply(value){this.emit('message',{data:JSON.stringify(value)});}
    close(){this.readyState=3;this.emit('close');}
  }
  const transport=createPrivateVoiceSocket({
    origin:'https://private.example',
    connect:url=>{assert.equal(url,'wss://private.example/api/agent-x/private/voice');connections++;return socket=new FakeSocket();},
    setTimer:fn=>{timers.set(++next,fn);return next;},
    clearTimer:id=>timers.delete(id),
    onDisconnect:()=>disconnects++
  });
  async function open(){
    const promise=transport.open(true);socket.open();await Promise.resolve();
    socket.reply({id:socket.sent.at(-1).id,kind:'ready',mode:'begin',sessionKey:'awaken'});
    assert.deepEqual(await promise,{kind:'ready',mode:'begin',sessionKey:'awaken'});
  }
  return {transport,open,get socket(){return socket;},get disconnects(){return disconnects;},get connections(){return connections;},timers};
}
test('explicit consent opens one secure connection; concurrent interrupt is not queued behind generation',async()=>{
  const h=harness();
  assert.deepEqual(await h.transport.open(false),{kind:'consent_required'});
  assert.equal(h.connections,0);
  await h.open();
  const generation=h.transport.begin();
  const stop=h.transport.interrupt();
  await Promise.resolve();
  const [first,second]=h.socket.sent.slice(-2);
  assert.equal(first.action,'begin');assert.equal(second.action,'interrupt');assert.notEqual(first.id,second.id);
  h.socket.reply({id:second.id,kind:'interrupt_pending'});
  h.socket.reply({id:first.id,kind:'interrupted'});
  assert.deepEqual(await stop,{kind:'interrupt_pending'});
  assert.deepEqual(await generation,{kind:'interrupted'});
  assert.equal(h.timers.size,0);
  h.transport.dispose();
});
test('audio is decoded only for the exact issued request; no playback acknowledgement invented',async()=>{
  const h=harness();await h.open();
  const audio=h.transport.render({turnId:'turn-1',index:0});await Promise.resolve();
  h.socket.reply({id:h.socket.sent.at(-1).id,kind:'audio',turnId:'turn-1',index:0,text:'First paragraph.',hasNext:true,base64:'AQID'});
  assert.deepEqual(await audio,{kind:'audio',turnId:'turn-1',index:0,text:'First paragraph.',bytes:new Uint8Array([1,2,3]),hasNext:true});
  assert.equal(h.socket.sent.length,2);
  const ack=h.transport.acknowledge({turnId:'turn-1',index:0});await Promise.resolve();
  h.socket.reply({id:h.socket.sent.at(-1).id,kind:'delivered'});
  assert.deepEqual(await ack,{kind:'delivered'});
  h.transport.dispose();
});
test('disconnect settles in-flight operations and never silently reconnects or resends',async()=>{
  const h=harness();await h.open();
  const p=h.transport.submit('Hold on');await Promise.resolve();
  h.socket.close();
  assert.deepEqual(await p,{kind:'restart_required'});
  assert.deepEqual(await h.transport.resume(),{kind:'restart_required'});
  assert.equal(h.connections,1);assert.equal(h.disconnects,1);assert.equal(h.timers.size,0);
});
test('mismatched clip, unknown reply id and timeout invalidate without false acknowledgements',async()=>{
  for(const mode of ['mismatch','unknown','timeout']){
    const h=harness();await h.open();
    const p=h.transport.render({turnId:'turn-1',index:0});await Promise.resolve();
    const id=h.socket.sent.at(-1).id;
    if(mode==='timeout')h.timers.values().next().value();
    else h.socket.reply({id:mode==='unknown'?'unissued':id,kind:'audio',turnId:'turn-2',index:0,text:'Wrong',base64:'AQID'});
    assert.deepEqual(await p,{kind:'restart_required'});
    assert.equal(h.disconnects,1);assert.equal(h.timers.size,0);assert.equal(h.socket.sent.length,2);
  }
});
test('insecure origin rejected before constructing any socket',()=>{
  assert.throws(()=>createPrivateVoiceSocket({origin:'http://private.example',connect:()=>{throw new Error('unexpected connection');}}),/secure same-origin/);
});
