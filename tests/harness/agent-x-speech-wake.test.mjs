import test from 'node:test';
import assert from 'node:assert/strict';
import * as live from '../../server/services/agent-x-native-live.mjs';
import * as client from '../../server/services/agent-x-native-live-client.mjs';
const sdp='v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\n';
test('participant bootstrap sets speech wake before any inference, sends no synthetic prior turn, and protects context snapshots',()=>{
 const config=live.nativeLiveConfig({sdp,approvedExcerpt:'Approved excerpt.',voice:'gleam'});
 live.configureParticipantSpeechWake?.(config,{instructions:'Private rules. Approved teaching at paragraph 317.',readyInstruction:'Resume paragraph 317 after the caller agrees.'});
 assert.deepEqual(config.session.wake_policy,{type:'speech'});
 assert.deepEqual(config.session.input,[]);
 assert.match(config.session.instructions,/Approved teaching at paragraph 317/);
 assert.match(config.session.instructions,/Resume paragraph 317/);
 const events=config.session.client.data_channel.allowed_server_events.map(e=>e.type);
 assert.ok(events.includes('session.resumed'));
 assert.ok(!events.includes('session.started'));
 assert.ok(!events.includes('session.closed'));
});
test('startup invitation prompts once after five seconds of silence, never advances or prompts after genuine speech',()=>{
 let time=0;const gate=client.createParticipantOpening?.({now:()=>time});
 assert.ok(gate,'startup coordinator must exist');
 assert.equal(gate.check(),false);
 gate.greetingFinished();time=4999;assert.equal(gate.check(),false);
 time=5000;assert.equal(gate.check(),true);
 time=10000;assert.equal(gate.check(),false);
 const next=client.createParticipantOpening({now:()=>time});
 next.greetingFinished();next.participantHeard();time=20000;assert.equal(next.check(),false);
});
test('speech-wake transport reports prepared connection without waiting for inference, keeps output silent before real recognized speech, then passes actual transcript',async()=>{
 const listeners={},channelListeners={},events=[];
 const ch={readyState:'open',addEventListener:(k,f)=>channelListeners[k]=f,close(){},send(){}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:'offer'},addTrack(){},addEventListener:(k,f)=>listeners[k]=f,createDataChannel:()=>ch,createOffer:async()=>({sdp:'offer'}),setLocalDescription:async()=>{},setRemoteDescription:async()=>{},close(){}};
 const micTrack={kind:'audio',enabled:false,readyState:'live',stop(){}};
 const mic={getTracks:()=>[micTrack],getAudioTracks:()=>[micTrack]},audio={play:async()=>{}};
 const gate=client.createNativeLiveStartupGate();
 await client.openNativeLive({peer,stream:mic,audio,outputGate:gate,speechWake:true,exchange:async()=>({sdp:'answer'}),makeStream:t=>({getAudioTracks:()=>[t]}),onEvent:e=>events.push(e),setTimer:()=>1,clearTimer(){}});
 assert.equal(events[0]?.type,'session.transport_ready');
 const remote={kind:'audio',enabled:true};listeners.track({track:remote});assert.equal(remote.enabled,false);
 const emit=e=>channelListeners.message({data:JSON.stringify(e)});
 emit({type:'session.output_transcript.delta',delta:'Unsolicited teaching',start_ms:100,end_ms:300});
 assert.equal(remote.enabled,false);
 assert.equal(events.at(-1).type,'session.startup_output');
 assert.equal(events.at(-1).delta,undefined);
 emit({type:'session.resumed'});assert.equal(remote.enabled,false);
 emit({type:'session.output_transcript.delta',delta:'Premature response',start_ms:350,end_ms:500});
 assert.equal(remote.enabled,false);
 assert.equal(events.at(-1).type,'session.startup_output');
 assert.equal(events.at(-1).delta,undefined);
 micTrack.enabled=true;
 emit({type:'session.input_transcript.delta',delta:'Okay',start_ms:1000,end_ms:1400});assert.equal(remote.enabled,true);
 emit({type:'session.output_transcript.delta',delta:'Let’s begin',start_ms:1500,end_ms:2000});
 assert.deepEqual(events.slice(-2).map(e=>e.delta),['Okay','Let’s begin']);
});

test('live trace regression: first valid listening-window input opens the gate even without a resumed event',async()=>{
 const listeners={},channelListeners={},events=[];
 const ch={readyState:'open',addEventListener:(k,f)=>channelListeners[k]=f,close(){},send(){}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:'offer'},addTrack(){},addEventListener:(k,f)=>listeners[k]=f,createDataChannel:()=>ch,createOffer:async()=>({sdp:'offer'}),setLocalDescription:async()=>{},setRemoteDescription:async()=>{},close(){}};
 const micTrack={kind:'audio',enabled:false,readyState:'live',stop(){}};
 const mic={getTracks:()=>[micTrack],getAudioTracks:()=>[micTrack]},audio={play:async()=>{}};
 const gate=client.createNativeLiveStartupGate();
 await client.openNativeLive({peer,stream:mic,audio,outputGate:gate,speechWake:true,exchange:async()=>({sdp:'answer'}),makeStream:t=>({getAudioTracks:()=>[t]}),onEvent:e=>events.push(e),setTimer:()=>1,clearTimer(){}});
 const remote={kind:'audio',enabled:true};listeners.track({track:remote});
 const emit=e=>channelListeners.message({data:JSON.stringify(e)});
 // Real post-greeting case: the microphone is on; the service delivers an
 // input transcript first (9.0s) and output next, but no wake-status event.
 micTrack.enabled=true;
 emit({type:'session.input_transcript.delta',delta:'I am ready',start_ms:8600,end_ms:8800});
 assert.equal(remote.enabled,true);
 assert.equal(events.at(-1).type,'session.input_transcript.delta');
 emit({type:'session.output_transcript.delta',delta:'Let us continue',start_ms:9000,end_ms:9200});
 assert.equal(events.at(-1).type,'session.output_transcript.delta');
 emit({type:'session.resumed'});
 assert.equal(gate.ready,true);
});
test('wake notification cannot release output or accept input while microphone is gated',async()=>{
 const listeners={},channelListeners={},events=[];
 const ch={readyState:'open',addEventListener:(k,f)=>channelListeners[k]=f,close(){},send(){}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:'offer'},addTrack(){},addEventListener:(k,f)=>listeners[k]=f,createDataChannel:()=>ch,createOffer:async()=>({sdp:'offer'}),setLocalDescription:async()=>{},setRemoteDescription:async()=>{},close(){}};
 const micTrack={kind:'audio',enabled:false,readyState:'live',stop(){}};
 const mic={getTracks:()=>[micTrack],getAudioTracks:()=>[micTrack]},audio={play:async()=>{}};
 const gate=client.createNativeLiveStartupGate();
 await client.openNativeLive({peer,stream:mic,audio,outputGate:gate,speechWake:true,exchange:async()=>({sdp:'answer'}),makeStream:t=>({getAudioTracks:()=>[t]}),onEvent:e=>events.push(e),setTimer:()=>1,clearTimer(){}});
 const remote={kind:'audio',enabled:true};listeners.track({track:remote});
 const emit=e=>channelListeners.message({data:JSON.stringify(e)});
 emit({type:'session.resumed'});
 emit({type:'session.input_transcript.delta',delta:'Echo or premature input',start_ms:100,end_ms:300});
 assert.equal(remote.enabled,false);assert.equal(events.at(-1).type,'session.startup_input');
 emit({type:'session.output_transcript.delta',delta:'Premature response',start_ms:400,end_ms:500});
 assert.equal(remote.enabled,false);assert.equal(events.at(-1).type,'session.startup_output');
 // Absence or invalid timing is not sufficient evidence, even with mic on.
 micTrack.enabled=true;
 emit({type:'session.input_transcript.delta',delta:'Untimed input'});
 assert.equal(remote.enabled,false);assert.equal(events.at(-1).type,'session.startup_input');
 emit({type:'session.input_transcript.delta',delta:'Okay',start_ms:9500,end_ms:9700});
 assert.equal(remote.enabled,true);assert.equal(events.at(-1).type,'session.input_transcript.delta');
});

test('both fixed voice assets must decode before a live connection can be started',async()=>{
 const calls=[];
 const prepared=await client.loadParticipantOpening({fetcher:async url=>{calls.push(url);return {ok:true,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}},decode:async()=>({duration:3})});
 assert.deepEqual(calls,['/sai/startup/greeting.mp3','/sai/startup/followup.mp3']);
 assert.equal(prepared.greeting.duration,3);
 await assert.rejects(client.loadParticipantOpening({fetcher:async url=>({ok:!url.includes('followup'),arrayBuffer:async()=>new Uint8Array([1]).buffer}),decode:async()=>({duration:3})}),/unavailable/);
 await assert.rejects(client.loadParticipantOpening({fetcher:async()=>({ok:true,arrayBuffer:async()=>new Uint8Array([1]).buffer}),decode:async()=>({duration:0})}),/invalid/);
});

test('reviewed fixed Gleam audio assets are installed with matching wording and byte hashes',async()=>{
 const {readFileSync}=await import('node:fs');
 const {createHash}=await import('node:crypto');
 const root=new URL('../../public/sai/startup/',import.meta.url);
 const manifest=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
 assert.equal(manifest.model,'gpt-live-1.1');
 assert.equal(manifest.voice,'gleam');
 for(const name of ['greeting','followup']){
  const item=manifest.clips[name];
  assert.equal(item.transcript,client.PARTICIPANT_OPENING_COPY[name]);
  assert.equal(item.file,name+'.mp3');
  assert.ok(item.durationSeconds>0.4&&item.durationSeconds<20);
  const bytes=readFileSync(new URL(item.file,root));
  assert.ok(bytes.length>1000&&bytes.length<512000);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);
 }
});
