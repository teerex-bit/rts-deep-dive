import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as client from '../../server/services/agent-x-native-live-client.mjs';
import * as formation from '../../server/ai/agent-x-formation-prefill.mjs';
import {orderedCoverage,requiredParagraphs} from '../../server/ai/agent-x-curriculum-coverage.mjs';
const source={sessionKey:'become-first',scriptVersion:'d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',paragraphs:Array.from({length:142},(_,i)=>'Approved synthetic teaching paragraph '+i+' in full.')};
const first=requiredParagraphs(source)[0], second=requiredParagraphs(source)[1];
const output=(p,startMs,endMs)=>({kind:'session.output_transcript.delta',detail:p,startMs,endMs});
const input=(p,startMs,endMs)=>({kind:'session.input_transcript.delta',detail:p,startMs,endMs});
const identity={kind:'walkthrough_session',detail:{lesson:'become-first',voice:'gleam',transcriptTiming:'provider-v1',startupGate:'participant-v1'}};
const ack={kind:'buffer',detail:{kind:'complete session preloaded',lesson:'become-first',acknowledged:21}};
test('a gated new recording never credits muted startup or late pre-hello speech',()=>{
 const early=output(first.paragraph,100,1000);
 const late=output(first.paragraph,1500,2400);
 const hello=input('Hello',3000,3500);
 const next=output(second.paragraph,4000,5000);
 const r=orderedCoverage(source,[[identity,early,ack,late,hello,next]]);
 assert.equal(r.confirmed,0);assert.equal(r.anchor.number,316);
});
test('gated new recording credits ordered replay after readiness and participant greeting, not before',()=>{
 const hello=input('Hello',3000,3500);
 const r=orderedCoverage(source,[[identity,ack,hello,output(first.paragraph,4000,5000),output(second.paragraph,5100,6000)]]);
 assert.equal(r.confirmed,2);assert.equal(r.anchor.number,318);
});
test('legacy timed recording retains already confirmed pre-ack teaching',()=>{
 const legacy={...identity,detail:{...identity.detail,startupGate:undefined}};
 const r=orderedCoverage(source,[[legacy,output(first.paragraph,100,1000),ack]]);
 assert.equal(r.confirmed,1);assert.equal(r.anchor.number,317);
});
test('participant playback gate silences tracks before attachment, ignores early transcripts and admits late tracks only after acknowledgement',async()=>{
 const listeners={},channelListeners={},seen=[],attached=[];
 const ch={readyState:'open',addEventListener:(k,f)=>channelListeners[k]=f,close(){},send(){}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:'offer'},addTrack(){},addEventListener:(k,f)=>listeners[k]=f,createDataChannel:()=>ch,createOffer:async()=>({sdp:'offer'}),setLocalDescription:async()=>{},setRemoteDescription:async()=>{},close(){}};
 const mic={getTracks:()=>[],getAudioTracks:()=>[]};
 const audio={set srcObject(v){if(v)attached.push(v.getAudioTracks().every(t=>t.enabled));},play:async()=>{}};
 const gate=client.createNativeLiveStartupGate?.();
 await client.openNativeLive({peer,stream:mic,audio,exchange:async()=>({sdp:'answer'}),makeStream:t=>({getAudioTracks:()=>[t]}),onEvent:e=>seen.push(e),outputGate:gate,setTimer:()=>1,clearTimer(){}});
 const emit=e=>channelListeners.message({data:JSON.stringify(e)});
 emit({type:'session.started'});
 const remote={kind:'audio',enabled:true};
 listeners.track({track:remote});assert.equal(remote.enabled,false);assert.deepEqual(attached,[false]);
 emit({type:'session.output_transcript.delta',delta:'Unheard wrong paragraph',start_ms:100,end_ms:400});
 assert.equal(seen.at(-1).type,'session.startup_output');assert.equal(seen.at(-1).delta,undefined);
 emit({type:'session.input_transcript.delta',delta:'Invented speech',start_ms:500,end_ms:800});
 assert.equal(seen.at(-1).type,'session.startup_input');assert.equal(seen.at(-1).delta,undefined);
 gate.release();assert.equal(remote.enabled,true);
 const late={kind:'audio',enabled:true};listeners.track({track:late});assert.equal(late.enabled,true);
 emit({type:'session.input_transcript.delta',delta:'Hello',start_ms:900,end_ms:1000});
 emit({type:'session.output_transcript.delta',delta:'Welcome',start_ms:1100,end_ms:1200});
 assert.deepEqual(seen.slice(-2).map(x=>x.delta),['Hello','Welcome']);
});
test('participant startup does not ask for speech before ready and real input; full approved first welcome remains',()=>{
 const intro=formation.participantStartupInstruction?.(true)??'';
 const returning=formation.participantStartupInstruction?.(false)??'';
 for(const s of [intro,returning]){assert.match(s,/remain silent/i);assert.match(s,/first real participant utterance/i);}
 assert.ok(intro.includes(formation.formationWelcomeInstruction(true)));
 assert.match(returning,/Welcome back/);
});
test('actual participant connection prepares source and resume in the initial configuration and opens only on real speech',()=>{
 const ui=readFileSync(new URL('../../app/sai/native-live-buffer-probe/BufferProbe.tsx',import.meta.url),'utf8');
 const route=readFileSync(new URL('../../app/api/agent-x/private/native-live-buffer-probe/route.ts',import.meta.url),'utf8');
 assert.match(ui,/outputGate:startupGate,speechWake/);assert.doesNotMatch(ui,/startupGate\?\.release\(\)/);
 assert.match(ui,/startupGate:'participant-v1'/);
 assert.match(ui,/initialSourceReady=response.initialSourceReady===true/);
 assert.match(ui,/await playOpeningClip\('greeting'\)/);
 assert.match(ui,/openingController.greetingFinished\(\)/);
 assert.match(ui,/playOpeningClip\('followup'\)/);
 assert.match(ui,/},5000\)/);
 assert.match(ui,/Unexpected provider startup speech — certification failed/);
 const wake=ui.slice(ui.indexOf("if(speechWake&&e.type==='session.resumed')"),ui.indexOf("if(speechWake&&e.type==='session.input_transcript.delta'"));
 assert.match(wake,/provider wake status received/);
 assert.doesNotMatch(wake,/participantHeard\(|track.enabled=true|stopOpening\(/);
 assert.match(ui,/app_listening.*greeting-complete/);
 assert.match(ui,/app_listening.*followup-start/);
 assert.match(ui,/app_listening.*followup-complete/);

 assert.ok(ui.indexOf('await loadParticipantOpening(')<ui.indexOf("request('start',{sdp"));
 assert.match(route,/configureParticipantSpeechWake\(payload/);
 assert.match(route,/initialSourceReady:true,resumeNumber:initialAnchor\?\.number/);
 assert.match(route,/if\(participant\)return respond\(\{kind:'initial_context_required'\}/);
 assert.ok(route.indexOf('SAI_INITIAL_RESUME_MARKER')<route.indexOf('const r=await postNativeLiveSession'));
 assert.match(route,/Greet the participant briefly and say you are preparing/);
});
test('gated recording fails closed on a missing post-ready interval and no first participant speech',()=>{
 const hello=input('Hello',3000,3500);
 const r=orderedCoverage(source,[[identity,ack,hello,{kind:'session.output_transcript.delta',detail:'Incomplete timing'},output(first.paragraph,4000,5000)]]);
 assert.equal(r.confirmed,0);
 assert.equal(orderedCoverage(source,[[identity,ack,output(first.paragraph,4000,5000)]]).confirmed,0);
});
