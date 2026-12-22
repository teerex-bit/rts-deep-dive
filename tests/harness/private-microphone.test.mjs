import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateMicrophone} from '../../components/agent-x/private-microphone.mjs';

function fixture(overrides={}){
  let recorder, next=0, released=0, requested=0;
  const timers=new Map();
  const stream={getTracks:()=>[{stop:()=>released++}]};
  class Recorder{
    static isTypeSupported(type){return type==='audio/webm;codecs=opus';}
    constructor(s,opts){assert.equal(s,stream);this.mimeType=opts.mimeType;this.state='inactive';recorder=this;}
    start(){this.state='recording';}
    stop(){this.state='inactive';}
    chunk(value){this.ondataavailable?.({data:new Blob([value])});}
    stopped(){this.onstop?.();}
  }
  const mic=createPrivateMicrophone({
    getStream:async()=>{requested++;return stream;},Recorder,
    setTimer:(fn,ms)=>{timers.set(++next,{fn,ms});return next;},
    clearTimer:id=>timers.delete(id),...overrides
  });
  return {mic,stream,recorder:()=>recorder,requested:()=>requested,released:()=>released,timers,fire:ms=>{const e=[...timers].find(([,v])=>v.ms===ms);assert.ok(e);timers.delete(e[0]);e[1].fn();}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('no microphone access before explicit start; final dataavailable included before stopping',async()=>{
  const f=fixture();assert.equal(f.requested(),0);
  const recording=f.mic.start();await tick();
  assert.equal(f.mic.state(),'recording');assert.equal(f.requested(),1);
  assert.equal((await f.mic.start()).kind,'busy');
  f.recorder().chunk('first');assert.equal(f.mic.finish(),true);
  f.recorder().chunk('last');f.recorder().stopped();
  const result=await recording;assert.equal(result.kind,'audio');
  assert.equal(await result.audio.text(),'firstlast');assert.equal(result.audio.type,'audio/webm;codecs=opus');
  assert.equal(f.released(),1);assert.equal(f.timers.size,0);assert.equal(f.mic.state(),'idle');
});
test('cancel while requesting permission releases the late stream without recording',async()=>{
  let grant;
  const f=fixture({getStream:()=>new Promise(resolve=>{grant=resolve;})});
  const p=f.mic.start();f.mic.cancel();assert.equal((await p).kind,'cancelled');
  grant(f.stream);await tick();assert.equal(f.released(),1);assert.equal(f.recorder(),undefined);
});
test('size limit discards entire utterance and releases the microphone',async()=>{
  const f=fixture({maxBytes:3});const p=f.mic.start();await tick();
  f.recorder().chunk('long');assert.deepEqual(await p,{kind:'too_large'});
  assert.equal(f.released(),1);assert.equal(f.timers.size,0);
});
test('duration stops recording and stop timeout fails closed if browser never completes',async()=>{
  const f=fixture();const p=f.mic.start();await tick();f.fire(20000);
  assert.equal(f.mic.state(),'stopping');f.fire(3000);
  assert.deepEqual(await p,{kind:'unavailable'});assert.equal(f.released(),1);
});
test('device interruption is not a completed utterance; disposal rejects future starts',async()=>{
  const f=fixture();const p=f.mic.start();await tick();
  f.recorder().chunk('incomplete');f.recorder().stopped();
  assert.deepEqual(await p,{kind:'unavailable'});
  const p2=f.mic.start();await tick();f.mic.dispose();
  assert.deepEqual(await p2,{kind:'closed'});assert.equal(f.released(),2);
  assert.deepEqual(await f.mic.start(),{kind:'closed'});
});
test('permission denial and permission timeout do not produce audio',async()=>{
  const denied=fixture({getStream:async()=>{throw Object.assign(new Error(),{name:'NotAllowedError'});}});
  assert.deepEqual(await denied.mic.start(),{kind:'permission_denied'});
  let grant;const pending=fixture({getStream:()=>new Promise(r=>{grant=r;})});
  const p=pending.mic.start();pending.fire(30000);assert.deepEqual(await p,{kind:'permission_timeout'});
  grant(pending.stream);await tick();assert.equal(pending.released(),1);
});
