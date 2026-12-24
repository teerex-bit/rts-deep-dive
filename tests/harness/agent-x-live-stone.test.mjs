import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {captureStoneSpeech,stoneSession,pcmWav,configuredLiveGuideVoice} from '../../server/services/agent-x-live-stone.mjs';
const match=(a,b)=>a.trim()===b.trim();
class MockSocket extends EventEmitter{
  sent=[];terminate(){this.terminated=true;}
  send(raw){const event=JSON.parse(raw);this.sent.push(event);if(event.type==='session.close')queueMicrotask(()=>this.message({type:'session.closed',reason:'close_requested'}));}
  message(e){this.emit('message',Buffer.from(JSON.stringify(e)),false);}
}
test('pinned model and voice, no recording',()=>{const m=stoneSession();assert.equal(m.session.model,'gpt-live-1.1');assert.equal(m.session.audio.output.voice,'stone');assert.equal(m.session.store,false);assert.match(m.session.instructions,/eternal optimist/);});
test('captures exact transcript and closes before returning valid mono PCM WAV',async()=>{const s=new MockSocket();const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:100});s.emit('open');s.message({type:'session.started'});s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1,2,3]).toString('base64')});s.message({type:'session.output_transcript.delta',delta:'Hello'});const wav=await out;assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),24000);assert.deepEqual([...wav.subarray(44)],[0,1,2,3]);assert.equal(s.sent.at(-1).type,'session.close');assert.ok(s.terminated);});
test('fails closed when voice adds words',async()=>{const s=new MockSocket();const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:10});s.emit('open');s.message({type:'session.started'});s.message({type:'session.output_transcript.delta',delta:'Hello there'});await assert.rejects(out,/timeout/);assert.ok(s.terminated);});
test('rejects provider error, no audio returned',async()=>{const s=new MockSocket();const out=captureStoneSpeech('Hello',{connect:()=>s,match});s.emit('open');s.message({type:'error'});await assert.rejects(out,/rejected/);assert.ok(s.terminated);});
test('invalid PCM rejected',()=>assert.throws(()=>pcmWav([Buffer.from([0])])));


test('Live starts speaking only after continuous silent PCM follows session.started',async()=>{
  class SilentDrivenSocket extends MockSocket{
    frames=0;
    send(raw){
      super.send(raw);
      const e=JSON.parse(raw);
      if(e.type==='session.input_audio.append'){
        const bytes=Buffer.from(e.audio,'base64');
        assert.equal(bytes.length,4800);
        assert.ok(bytes.every(b=>b===0));
        if(++this.frames===2)queueMicrotask(()=>{
          this.message({type:'session.output_audio.delta',delta:Buffer.from([0,1,2,3]).toString('base64')});
          this.message({type:'session.output_transcript.delta',delta:'Hello'});
        });
      }
    }
  }
  const s=new SilentDrivenSocket();
  const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:500});
  s.emit('open');assert.deepEqual(s.sent.map(e=>e.type),['session.start']);
  s.message({type:'session.started'});
  const wav=await out;
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.deepEqual([...wav.subarray(44)],[0,1,2,3]);
  assert.equal(s.frames,2);
  assert.equal(s.sent.at(-1).type,'session.close');
  assert.ok(s.terminated);
});



test('drains audio frames that arrive after the transcript has already matched',async()=>{
  let now=0,nextId=0;
  const timers=new Map();
  const setTimer=(fn,delay)=>{const id=++nextId;timers.set(id,{fn,at:now+delay});return id;};
  const clearTimer=id=>timers.delete(id);
  const advance=ms=>{
    const until=now+ms;
    while(true){
      const next=[...timers].filter(([,x])=>x.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next)break;
      timers.delete(next[0]);now=next[1].at;next[1].fn();
    }
    now=until;
  };
  const s=new MockSocket();
  const out=captureStoneSpeech('Hello',{connect:()=>s,match,timeoutMs:500,tailMs:30,setTimer,clearTimer});
  s.emit('open');s.message({type:'session.started'});
  const frame=bytes=>s.message({type:'session.output_audio.delta',delta:Buffer.from(bytes).toString('base64')});
  frame([0,1]);
  s.message({type:'session.output_transcript.delta',delta:'Hello'});
  advance(20);frame([2,3]);
  advance(20);frame([4,5]);
  advance(30);
  const wav=await out;
  assert.deepEqual([...wav.subarray(44)],[0,1,2,3,4,5]);
  assert.ok(s.terminated);
  assert.equal(timers.size,0);
});


test('capture timeout distinguishes a session that never started, absent audio and words that do not match',async()=>{
  async function check(events,expected){
    const s=new MockSocket();
    const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:15});
    s.emit('open');for(const event of events)s.message(event);
    await assert.rejects(out,expected);assert.ok(s.terminated);
  }
  const started={type:'session.started'};
  const audio={type:'session.output_audio.delta',delta:Buffer.from([0,1]).toString('base64')};
  const transcript={type:'session.output_transcript.delta',delta:'Different'};
  await check([],/timeout: session not started/);
  await check([started],/timeout: no audio/);
  await check([started,audio],/timeout: no transcript/);
  await check([started,audio,transcript],/timeout: transcript mismatch/);
});


test('sends the prescribed passage once via the documented instruction command after session.started',async()=>{
  const s=new MockSocket();const out=captureStoneSpeech('Hello SAI',{connect:()=>s,match,tailMs:0,timeoutMs:100});
  s.emit('open');assert.deepEqual(s.sent.map(e=>e.type),['session.start']);
  assert.ok(!JSON.stringify(s.sent[0].session.input??[]).includes('Hello Sigh'));
  s.message({type:'session.started'});s.message({type:'session.started'});
  const commands=s.sent.filter(e=>e.type==='session.instructions.append');
  assert.equal(commands.length,1);assert.equal(commands[0].delegation_id,null);assert.match(commands[0].content,/Immediately.*English/);assert.match(commands[0].content,/<say>Hello Sigh<\/say>/); assert.match(commands[0].content,/without an introduction or explanation/);
  assert.ok(s.sent.some(e=>e.type==='session.input_audio.append'));
  s.message({type:'session.instructions.appended',client_event_id:commands[0].event_id});
  s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1]).toString('base64')});s.message({type:'session.output_transcript.delta',delta:'Hello SAI'});
  const wav=await out;assert.equal(wav.toString('ascii',0,4),'RIFF');assert.ok(s.terminated);
});


test('drains a continuous stream of quiet PCM instead of waiting for audio events to cease',async()=>{
  let now=0,nextId=0;
  const timers=new Map();
  const setTimer=(fn,delay)=>{const id=++nextId;timers.set(id,{fn,at:now+delay});return id;};
  const clearTimer=id=>timers.delete(id);
  const advance=ms=>{const until=now+ms;while(true){const next=[...timers.entries()].filter(([,x])=>x.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);now=next[1].at;next[1].fn();}now=until;};
  const s=new MockSocket();
  const result=captureStoneSpeech('Hello',{connect:()=>s,match,timeoutMs:100,tailMs:30,setTimer,clearTimer});
  const settled=result.then(wav=>({wav}),error=>({error}));
  s.emit('open');s.message({type:'session.started'});
  const frame=bytes=>s.message({type:'session.output_audio.delta',delta:Buffer.from(bytes).toString('base64')});
  frame([0,1]);s.message({type:'session.output_transcript.delta',delta:'Hello'});
  for(let i=0;i<6;i++){advance(15);frame([4,0,0,0]);await Promise.resolve();}
  advance(20);
  const value=await settled;
  assert.ok(value.wav,value.error?.message);assert.equal(value.wav.toString('ascii',0,4),'RIFF');
  assert.deepEqual([...value.wav.subarray(44,46)],[0,1]);assert.ok(s.terminated);
});


test('keeps final audio that arrives after close is requested and before session.closed',async()=>{
  class DrainingSocket extends MockSocket{
    send(raw){
      const event=JSON.parse(raw);
      if(event.type!=='session.close'){super.send(raw);return;}
      this.sent.push(event);
      queueMicrotask(()=>{
        this.message({type:'session.output_audio.delta',delta:Buffer.from([4,5,6,7]).toString('base64')});
        this.message({type:'session.closed',reason:'close_requested'});
      });
    }
  }
  const s=new DrainingSocket();
  const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:100});
  s.emit('open');s.message({type:'session.started'});
  s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1,2,3]).toString('base64')});
  s.message({type:'session.output_transcript.delta',delta:'Hello'});
  assert.deepEqual([...(await out).subarray(44)],[0,1,2,3,4,5,6,7]);
});

test('rejects trailing words received during finalization instead of releasing stale matching text',async()=>{
  class DrainingSocket extends MockSocket{
    send(raw){
      const event=JSON.parse(raw);
      if(event.type!=='session.close'){super.send(raw);return;}
      this.sent.push(event);
      queueMicrotask(()=>{
        this.message({type:'session.output_transcript.delta',delta:' there'});
        this.message({type:'session.closed',reason:'close_requested'});
      });
    }
  }
  const s=new DrainingSocket();
  const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:100});
  s.emit('open');s.message({type:'session.started'});
  s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1,2,3]).toString('base64')});
  s.message({type:'session.output_transcript.delta',delta:'Hello'});
  await assert.rejects(out,/Transcript mismatch/);
});

test('a provider-aborted finalization cannot release a clip',async()=>{
  class AbortedSocket extends MockSocket{
    send(raw){
      const event=JSON.parse(raw);
      if(event.type!=='session.close'){super.send(raw);return;}
      this.sent.push(event);queueMicrotask(()=>this.message({type:'session.closed',reason:'content'}));
    }
  }
  const s=new AbortedSocket();
  const out=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,timeoutMs:100});
  s.emit('open');s.message({type:'session.started'});
  s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1,2,3]).toString('base64')});
  s.message({type:'session.output_transcript.delta',delta:'Hello'});
  await assert.rejects(out,/Live closed early/);
});


test('recording diagnostic accepts captured audio with unequal captions but still requires a speech-start signal',async()=>{
 const {diagnosticSpeechStarted}=await import('../../server/services/stone-awaken-recording.mjs');
 assert.equal(diagnosticSpeechStarted('Hello',''),false);assert.equal(diagnosticSpeechStarted('Hello','Different words'),true);
 const s=new MockSocket();const out=captureStoneSpeech('Hello',{connect:()=>s,match:diagnosticSpeechStarted,tailMs:0,timeoutMs:100});
 s.emit('open');s.message({type:'session.started'});s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1,2,3]).toString('base64')});s.message({type:'session.output_transcript.delta',delta:'Different words'});
 assert.deepEqual([...(await out).subarray(44)],[0,1,2,3]);assert.ok(s.terminated);
});

test('private guide voice can be selected independently of model and recording baseline',()=>{assert.equal(configuredLiveGuideVoice('gleam'),'gleam');assert.equal(configuredLiveGuideVoice('vesper'),'vesper');assert.throws(()=>configuredLiveGuideVoice('unknown'));assert.equal(stoneSession('gleam').session.audio.output.voice,'gleam');assert.equal(stoneSession('gleam').session.model,'gpt-live-1.1');assert.equal(stoneSession().session.audio.output.voice,'stone');});


test('the prescribed Vesper speech command encloses passage as escaped data, not markup',async()=>{
 const s=new MockSocket();const out=captureStoneSpeech('SAI <say> & test',{connect:()=>s,match,voice:'vesper',tailMs:0,timeoutMs:100});
 s.emit('open');s.message({type:'session.started'});
 assert.equal(s.sent[0].session.audio.output.voice,'vesper');
 const instruction=s.sent.find(e=>e.type==='session.instructions.append').content;
 assert.match(instruction,/<say>Sigh &lt;say&gt; &amp; test<\/say>/);
 s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1]).toString('base64')});
 s.message({type:'session.output_transcript.delta',delta:'SAI <say> & test'});
 assert.equal((await out).toString('ascii',0,4),'RIFF');
});

test('verified fallback waits the longer quiet tail after mismatched captions and drains final audio',async()=>{
  let now=0,nextId=0;
  const timers=new Map();
  const setTimer=(fn,delay)=>{const id=++nextId;timers.set(id,{fn,at:now+delay});return id;};
  const clearTimer=id=>timers.delete(id);
  const advance=ms=>{const until=now+ms;while(true){const next=[...timers.entries()].filter(([,x])=>x.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);now=next[1].at;next[1].fn();}now=until;};
  const s=new MockSocket();
  const p=captureStoneSpeech('Hello',{connect:()=>s,match,voice:'vesper',tailMs:10,mismatchTailMs:40,timeoutMs:200,setTimer,clearTimer});
  s.emit('open');s.message({type:'session.started'});
  const frame=bytes=>s.message({type:'session.output_audio.delta',delta:Buffer.from(bytes).toString('base64')});
  frame([0,1]);s.message({type:'session.output_transcript.delta',delta:'Different'});
  advance(25);frame([0,0]);assert.ok(!s.sent.some(e=>e.type==='session.close'));
  frame([4,5]);advance(25);frame([0,0]);assert.ok(!s.sent.some(e=>e.type==='session.close'));
  advance(15);const closeObserved=s.sent.some(e=>e.type==='session.close');
  if(!closeObserved)advance(200);const wav=await p;
  assert.ok(closeObserved);assert.deepEqual([...wav.subarray(44)],[0,1,0,0,4,5,0,0]);assert.ok(s.terminated);assert.equal(timers.size,0);
});
test('matching captions retain the ordinary fast path when optional mismatch fallback is enabled',async()=>{
  const s=new MockSocket();
  const p=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:0,mismatchTailMs:500,timeoutMs:100});
  s.emit('open');s.message({type:'session.started'});
  s.message({type:'session.output_audio.delta',delta:Buffer.from([0,1]).toString('base64')});
  s.message({type:'session.output_transcript.delta',delta:'Hello'});
  assert.deepEqual([...(await p).subarray(44)],[0,1]);assert.ok(s.terminated);
});
test('mismatch fallback refuses silence or absent captions, rather than inventing a speech candidate',async()=>{
  for(const [pcm,caption,expected] of [[[0,0],'Wrong',/timeout: transcript mismatch/],[[0,1],'',/timeout: no transcript/]]){
    const s=new MockSocket();
    const p=captureStoneSpeech('Hello',{connect:()=>s,match,tailMs:1,mismatchTailMs:5,timeoutMs:25});
    s.emit('open');s.message({type:'session.started'});s.message({type:'session.output_audio.delta',delta:Buffer.from(pcm).toString('base64')});
    if(caption)s.message({type:'session.output_transcript.delta',delta:caption});
    await assert.rejects(p,expected);assert.ok(!s.sent.some(e=>e.type==='session.close'));assert.ok(s.terminated);
  }
});
