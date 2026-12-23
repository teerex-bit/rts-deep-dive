import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserVoicePlayback } from '../../components/agent-x/voice-playback.mjs';

class FakeAudio {
  constructor(){this.listeners=new Map();this.paused=false;}
  addEventListener(k,f){this.listeners.set(k,f);}
  removeEventListener(k,f){if(this.listeners.get(k)===f)this.listeners.delete(k);}
  play(){this.emit('playing');return Promise.resolve();}
  pause(){this.paused=true;}
  removeAttribute(){}
  load(){}
  emit(k){this.listeners.get(k)?.();}
}
function fixture(onRecordedClip){
  const audio=[],acks=[],frames=[],revoked=[];let interrupts=0;
  const clips=['First paragraph. ','Still first.\n\n','Second paragraph.'];
  const transport={
    async render({turnId,index}){return {kind:'audio',turnId,index,text:clips[index],bytes:new Uint8Array([1,2])};},
    async acknowledge(x){acks.push(x);return {kind:x.index===2?'delivered':'acknowledged'};},
    async interrupt(){interrupts++;return {kind:'interrupted'};}
  };
  const player=createBrowserVoicePlayback({transport,onRecordedClip,onFrame:f=>frames.push(f),createAudio:()=>{const a=new FakeAudio();audio.push(a);return a;},createURL:()=>`blob:${audio.length}`,revokeURL:u=>revoked.push(u)});
  return {player,audio,acks,frames,revoked,transport,interrupts:()=>interrupts};
}
async function until(predicate){for(let i=0;i<100&&!predicate();i++)await Promise.resolve();assert.ok(predicate,'Expected asynchronous state not reached');}

test('only actual ended acknowledges clips; display rolls over paragraph and frees media',async()=>{
 const f=fixture(),p=f.player.playTurn('one');
 await until(()=>f.audio.length===1);assert.equal(f.acks.length,0);
 f.audio[0].emit('ended');await until(()=>f.audio.length===2);assert.equal(f.acks.length,1);
 assert.equal(f.frames.at(-1).text,'First paragraph. Still first.');
 f.audio[1].emit('ended');await until(()=>f.audio.length===3);assert.equal(f.frames.at(-1).text,'Second paragraph.');
 f.audio[2].emit('ended');assert.equal((await p).kind,'delivered');assert.equal(f.acks.length,3);assert.equal(f.revoked.length,3);
});
test('interrupt stops sound immediately and never acknowledges partially heard audio',async()=>{
 const f=fixture(),p=f.player.playTurn('two');await until(()=>f.audio.length===1);
 const stop=f.player.interrupt();assert.equal(f.audio[0].paused,true);await stop;
 f.audio[0].emit('ended');assert.equal((await p).kind,'interrupted');assert.equal(f.acks.length,0);assert.equal(f.interrupts(),1);
});
test('interrupt while rendering suppresses late audio',async()=>{
 const f=fixture();let release;f.transport.render=()=>new Promise(r=>{release=r;});
 const p=f.player.playTurn('three');await until(()=>!!release);await f.player.interrupt();
 release({kind:'audio',turnId:'three',index:0,text:'late',bytes:new Uint8Array([1])});
 assert.equal((await p).kind,'interrupted');assert.equal(f.audio.length,0);assert.equal(f.acks.length,0);
});
test('interrupt while ended acknowledgement is in flight orders stop after ack',async()=>{
 const f=fixture();let release;f.transport.acknowledge=x=>{f.acks.push(x);return new Promise(r=>{release=r;});};
 const p=f.player.playTurn('four');await until(()=>f.audio.length===1);f.audio[0].emit('ended');await until(()=>!!release);
 const stop=f.player.interrupt();assert.equal(f.interrupts(),0);release({kind:'acknowledged'});await stop;
 assert.equal((await p).kind,'interrupted');assert.equal(f.interrupts(),1);assert.equal(f.audio.length,1);
});
test('media error never acknowledges, and interrupts remote delivery',async()=>{
 const f=fixture(),p=f.player.playTurn('five');await until(()=>f.audio.length===1);f.audio[0].emit('error');
 assert.equal((await p).kind,'restart_required');assert.equal(f.acks.length,0);assert.equal(f.interrupts(),1);
});

test('next audio is requested while current audio plays, but only acknowledged after ended',async()=>{
 const f=fixture(),calls=[];let release;
 const original=f.transport.render;
 f.transport.render=async args=>{
  calls.push(args.index);
  if(args.index===1)await new Promise(r=>release=r);
  return {...await original(args),hasNext:args.index<2};
 };
 const p=f.player.playTurn('prefetch');await until(()=>f.audio.length===1&&!!release);
 assert.deepEqual(calls,[0,1]);assert.equal(f.acks.length,0);
 f.audio[0].emit('ended');await until(()=>f.acks.length===1);
 assert.equal(f.audio.length,1);release();await until(()=>f.audio.length===2);
 f.audio[1].emit('ended');await until(()=>f.audio.length===3);
 f.audio[2].emit('ended');assert.equal((await p).kind,'delivered');
 assert.deepEqual(calls,[0,1,2]);
});
test('interrupt stops current sound and drains pending lookahead without playing it',async()=>{
 const f=fixture();let release;
 const original=f.transport.render;
 f.transport.render=async args=>{
  if(args.index===1)await new Promise(r=>release=r);
  return {...await original(args),hasNext:args.index<2};
 };
 const p=f.player.playTurn('interrupt-prefetch');await until(()=>f.audio.length===1&&!!release);
 await f.player.interrupt();assert.equal(f.audio[0].paused,true);
 release();assert.equal((await p).kind,'interrupted');
 assert.equal(f.audio.length,1);assert.equal(f.acks.length,0);
});


test('diagnostic recording captures only played clips and distinguishes partial playback',async()=>{
 const evidence=[],f=fixture(x=>evidence.push(x)),p=f.player.playTurn('recording');
 await until(()=>f.audio.length===1);f.audio[0].currentTime=2;f.audio[0].emit('ended');
 await until(()=>f.audio.length===2);f.audio[1].currentTime=0.25;await f.player.interrupt();
 assert.equal((await p).kind,'interrupted');assert.equal(evidence.length,2);
 assert.equal(evidence[0].outcome,'ended');assert.equal(evidence[0].playedSeconds,2);assert.deepEqual([...evidence[0].clip.bytes],[1,2]);
 assert.equal(evidence[1].outcome,'stopped');assert.equal(evidence[1].playedSeconds,0.25);assert.equal(f.acks.length,1);
});
