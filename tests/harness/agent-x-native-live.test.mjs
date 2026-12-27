import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeLiveConfig,nativeLiveAnswer,createNativeLiveSession,NATIVE_LIVE_MODEL} from '../../server/services/agent-x-native-live.mjs';
const offer='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const sample={sdp:offer,approvedExcerpt:'This is a test of the approved passage.'};
test('direct audio WebRTC, native SAI identity, Vesper and no stored conversation',()=>{
 const r=nativeLiveConfig(sample);assert.equal(r.session.model,NATIVE_LIVE_MODEL);assert.equal(r.session.audio.output.voice,'vesper');assert.equal(r.session.store,false);assert.match(r.session.instructions,/You are SAI/);assert.equal(r.transport.type,'webrtc');assert.equal(r.transport.sdp,offer);
});
test('voice can be changed at session creation; invalid voice and video blocked',()=>{
 assert.equal(nativeLiveConfig({...sample,voice:'meridian'}).session.audio.output.voice,'meridian');assert.throws(()=>nativeLiveConfig({...sample,voice:'unknown'}));assert.throws(()=>nativeLiveConfig({...sample,sdp:offer+'m=video 9 UDP/TLS/RTP/SAVPF 96\r\n'}));
});
test('client response filters provider metadata',()=>{
 assert.deepEqual(nativeLiveAnswer({session:{id:'live_test',instructions:'secret'},transport:{type:'webrtc',sdp:offer},apiKey:'private'}),{sessionId:'live_test',sdp:offer});assert.throws(()=>nativeLiveAnswer({session:{id:'live_test'},transport:{type:'webrtc',sdp:'invalid'}}));
});
function fakeDeps(overrides={}){
 let calls=[],settled=[];
 return {calls,settled,apiKey:'TEST_ONLY',authorize:async()=>true,reserve:async()=>({settle:async r=>settled.push(r.kind)}),watchdog:async id=>{calls.push(['watchdog',id]);return true},request:async(url,init)=>{calls.push(['post',url,JSON.parse(init.body)]);return {status:201,json:async()=>({session:{id:'live_test'},transport:{type:'webrtc',sdp:offer}})}},...overrides};
}
test('single POST to direct Live API, server cutoff before response, no speech renderer',async()=>{
 const deps=fakeDeps();assert.deepEqual(await createNativeLiveSession(sample,deps),{sessionId:'live_test',sdp:offer});assert.equal(deps.calls.length,2);assert.equal(deps.calls[0][1],'https://api.openai.com/v1/live/sessions');assert.equal(deps.calls[0][2].session.model,'gpt-live-1.1');assert.deepEqual(deps.calls[1],['watchdog','live_test']);assert.deepEqual(deps.settled,['accepted']);
});
test('rejects unauthorized, no budget, or no trusted cutoff without a dispatch',async()=>{
 for(const extra of [{authorize:async()=>false},{reserve:async()=>null},{watchdog:undefined}]){
   const deps=fakeDeps(extra);await assert.rejects(createNativeLiveSession(sample,deps));assert.equal(deps.calls.length,0);
 }
});
test('cutoff failure never returns answer; uncertain dispatch accounted',async()=>{
 const deps=fakeDeps({watchdog:async()=>false});await assert.rejects(createNativeLiveSession(sample,deps));assert.deepEqual(deps.settled,['unknown']);
});
import {openNativeLive} from '../../server/services/agent-x-native-live-client.mjs';
test('browser uses one peer and event channel, direct media and graceful close',async()=>{
 let events={},channelEvents={},actions=[],stopped=0,timerId=0;
 const channel={readyState:'open',addEventListener:(k,f)=>channelEvents[k]=f,send:d=>actions.push(JSON.parse(d)),close:()=>{}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:offer},addTrack:()=>actions.push('mic'),addEventListener:(k,f)=>events[k]=f,createDataChannel:n=>{assert.equal(n,'oai-events');return channel},createOffer:async()=>({sdp:offer}),setLocalDescription:async()=>{},setRemoteDescription:async d=>actions.push(d),close:()=>actions.push('peer closed')};
 const track={stop:()=>stopped++};const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};const audio={srcObject:null};const seen=[];
 const session=await openNativeLive({peer,stream,audio,exchange:async s=>{assert.equal(s,offer);return {sdp:offer}},onEvent:e=>seen.push(e),setTimer:()=>++timerId,clearTimer:()=>{}});
 assert.deepEqual(actions,['mic',{type:'answer',sdp:offer}]); assert.equal(session.ready,false);
 channelEvents.message({data:JSON.stringify({type:'session.started',session:{instructions:'secret'}})});
 assert.equal(session.ready,true);assert.deepEqual(seen,[{type:'session.started'}]);
 const incoming={};events.track({streams:[incoming]});assert.equal(audio.srcObject,incoming);
 session.close();assert.deepEqual(actions.at(-1),{type:'session.close'});
 channelEvents.message({data:JSON.stringify({type:'session.closed',reason:'close_requested'})});assert.equal(stopped,1);assert.equal(audio.srcObject,null);
});


test('untrusted browser cannot send instruction, delegation, or session mutation events',()=>{
 const {session}=nativeLiveConfig(sample);
 assert.deepEqual(session.client.data_channel.allowed_client_events,['session.close']);
 assert.deepEqual(session.client.data_channel.allowed_server_events.map(x=>x.type),['session.started','session.closed','session.input_transcript.delta','session.output_transcript.delta','error']);
});

test('browser disconnect reports unconfirmed and releases microphone',async()=>{
 const seen=[];let stopped=0;const events={},channelEvents={};
 const channel={readyState:'open',addEventListener:(k,f)=>channelEvents[k]=f,send:()=>{},close:()=>{}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:offer},addTrack:()=>{},addEventListener:(k,f)=>events[k]=f,createDataChannel:()=>channel,createOffer:async()=>({sdp:offer}),setLocalDescription:async()=>{},setRemoteDescription:async()=>{},close:()=>{}};
 const track={stop:()=>stopped++};const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
 await openNativeLive({peer,stream,audio:{srcObject:null},exchange:async()=>({sdp:offer}),onEvent:e=>seen.push(e),setTimer:()=>1,clearTimer:()=>{}});
 channelEvents.close();assert.deepEqual(seen,[{type:'session.unconfirmed'}]);assert.equal(stopped,1);
});

import {nativeLiveDiagnostic} from '../../server/services/agent-x-native-live-client.mjs';
test('operator diagnostics identify microphone and server origin errors without secrets',()=>{
 assert.equal(nativeLiveDiagnostic('Microphone access',{name:'NotFoundError',message:'secret'}),'Microphone access: no microphone available.');
 assert.equal(nativeLiveDiagnostic('private session request',{kind:'forbidden',status:403,message:'secret'}),'private session request: private origin rejected (HTTP 403).');
 assert.equal(nativeLiveDiagnostic('remote SDP answer',{name:'evil',kind:'secret',message:'secret'}),'remote SDP answer: operation failed.');
});

import {nativeLiveMediaCounters} from '../../server/services/agent-x-native-live-client.mjs';
test('startup greeting is trusted and asks SAI to speak before listening',()=>{
 const config=nativeLiveConfig(sample).session;
 assert.equal(config.input[0].role,'developer');assert.match(config.input[0].content[0].text,/Begin now/);
 assert.equal(config.client.data_channel.allowed_client_events.length,1);
});
test('media counters distinguish RTP and microphone energy without copying identifying fields',()=>{
 const reports=new Map([[1,{kind:'audio',type:'outbound-rtp',packetsSent:5,id:'private'}],[2,{kind:'audio',type:'inbound-rtp',packetsReceived:8}],[3,{kind:'audio',type:'media-source',totalAudioEnergy:0.25}],[4,{kind:'video',type:'outbound-rtp',packetsSent:20}]]);
 assert.deepEqual(nativeLiveMediaCounters(reports),{sent:5,received:8,micEnergy:0.25});assert.deepEqual(nativeLiveMediaCounters(new Map()),{sent:null,received:null,micEnergy:null});
});
test('remote streamless audio track is attached and explicitly played',async()=>{
 const events={},channelEvents={},media=[];let played=0;
 const channel={readyState:'open',addEventListener:(k,f)=>channelEvents[k]=f,send:()=>{},close:()=>{}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:offer},addTrack:()=>{},addEventListener:(k,f)=>events[k]=f,createDataChannel:()=>channel,createOffer:async()=>({sdp:offer}),setLocalDescription:async()=>{},setRemoteDescription:async()=>{},close:()=>{}};
 const track={kind:'audio',stop:()=>{}};const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};const audio={srcObject:null,play:async()=>{played++}};
 await openNativeLive({peer,stream,audio,exchange:async()=>({sdp:offer}),makeStream:t=>({track:t}),onMedia:s=>media.push(s),setTimer:()=>1,clearTimer:()=>{}});
 events.track({track,streams:[]});await new Promise(r=>setImmediate(r));assert.deepEqual(audio.srcObject,{track});assert.equal(played,1);assert.deepEqual(media,['Remote audio track received','Remote audio playback started']);
});

import {postNativeLiveSession,nativeLiveSourceTransport} from '../../server/ai/agent-x-native-live-transport.mjs';
test('server AI transport preserves exact provider POST and source verification socket options',async()=>{
 const secret='FAKE_TEST_KEY',payload={session:{model:NATIVE_LIVE_MODEL,store:false},transport:{type:'webrtc',sdp:offer}};
 const fakeResponse={status:201};
 assert.equal(await postNativeLiveSession(secret,payload,async(url,init)=>{
  assert.equal(url,'https://api.openai.com/v1/live/sessions');assert.equal(init.method,'POST');
  assert.deepEqual(init.headers,{Authorization:'Bearer '+secret,'Content-Type':'application/json'});
  assert.deepEqual(JSON.parse(init.body),payload);assert.equal(init.signal.aborted,false);
  return fakeResponse;
 }),fakeResponse);
 class FakeSocket{constructor(url,options){this.url=url;this.options=options;}}
 const socket=nativeLiveSourceTransport(secret,FakeSocket);
 assert.equal(socket.url,'wss://api.openai.com/v1/live/sessions');
 assert.deepEqual(socket.options,{headers:{Authorization:'Bearer '+secret},handshakeTimeout:10000,maxPayload:1024*1024,perMessageDeflate:false});
});
