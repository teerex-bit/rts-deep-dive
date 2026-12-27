import test from 'node:test';
import assert from 'node:assert/strict';
import {orderedCoverage,requiredParagraphs} from '../../server/ai/agent-x-curriculum-coverage.mjs';
const source={sessionKey:'see-god',scriptVersion:'5b6e543b9085dd5a7f48c93ae3ab37c86582a9826905bf79cf241512c95aecb7',paragraphs:Array.from({length:81},(_,i)=>'Synthetic teaching paragraph number '+i+' must be delivered fully.')};
const required=requiredParagraphs(source);
const trace=(parts,{lesson='see-god',ready=true}={})=>[{kind:'walkthrough_session',detail:{lesson,voice:'gleam'}},...(ready?[{kind:'buffer',detail:{kind:'complete session preloaded',lesson,acknowledged:1}}]:[]),...parts.map(p=>typeof p==='string'?{kind:'session.output_transcript.delta',detail:p+' '}:p)];
const full=required.map(p=>p.paragraph);
test('complete ordered teaching across recordings is accepted without optional prompts',()=>{assert.equal(orderedCoverage(source,[trace(full.slice(0,10)),trace(full.slice(10))]).kind,'complete')});
test('closing and later paragraphs cannot cover a missing block',()=>{const skipped=required.findIndex(p=>p.index===18);const r=orderedCoverage(source,[trace(full.slice(0,skipped)),trace(full.slice(skipped+1))]);assert.equal(r.kind,'missing');assert.equal(r.anchor.index,18)});
test('opening fragment and stale high-water pointer cannot advance',()=>{const r=orderedCoverage(source,[trace([full[0].slice(0,-8),{kind:'curriculum_cursor',detail:{index:78}},...full.slice(1)])]);assert.equal(r.anchor.index,required[0].index)});
test('participant transcript is not teaching',()=>{assert.equal(orderedCoverage(source,[trace([{kind:'session.input_transcript.delta',detail:full.join(' ')}])]).confirmed,0)});
test('pre-readiness and wrong lesson do not count',()=>{assert.equal(orderedCoverage(source,[trace(full,{ready:false}),trace(full,{lesson:'join'})]).confirmed,0)});
test('replaying first missing paragraph and subsequent teaching repairs skip',()=>{const a=full.slice(0,5);assert.equal(orderedCoverage(source,[trace(a),trace(full.slice(6)),trace(full.slice(5))]).kind,'complete')});
test('interruption midparagraph does not stitch different recordings',()=>{const p=full[0];assert.equal(orderedCoverage(source,[trace([p.slice(0,20)]),trace([p.slice(20),...full.slice(1)])]).confirmed,0)});
test('unknown source revision is not accepted',()=>{assert.equal(orderedCoverage({...source,scriptVersion:'new'},[trace(full)]).kind,'unavailable')});
test('punctuation and contractions normalize without stripping negation',()=>{const p=[...source.paragraphs];p[required[0].index]="We don't abandon responsibility.";const changed={...source,paragraphs:p};assert.equal(orderedCoverage(changed,[trace(['We do not abandon responsibility.'])]).confirmed,1);assert.equal(orderedCoverage(changed,[trace(['We abandon responsibility.'])]).confirmed,0)});

test('a partial or paraphrased paragraph alone is unconfirmed, not a proven jump',()=>{const r=orderedCoverage(source,[trace([full[0].slice(0,18)])]);assert.equal(r.kind,'missing');assert.equal(r.gap,undefined)});
test('a later complete paragraph in the current recording detects a live gap without advancing',()=>{const r=orderedCoverage(source,[trace(full.slice(0,3)),trace(full.slice(5,7))]);assert.equal(r.anchor.index,required[3].index);assert.equal(r.gap.laterIndex,required[5].index);assert.equal(r.confirmed,3)});
test('no continuous paragraph may be certified by mixing the two sides of participant interruption',()=>{const p=full[0];const split=p.indexOf(' must');const r=orderedCoverage(source,[trace([p.slice(0,split),{kind:'session.input_transcript.delta',detail:'Please stop'},p.slice(split)])]);assert.equal(r.confirmed,0)});
test('past recording gap alone does not trigger a new live correction',()=>{const r=orderedCoverage(source,[trace(full.slice(2,4)),trace(['A discussion without authored teaching'])]);assert.equal(r.confirmed,0);assert.equal(r.gap,undefined)});
test('repairing the first missing paragraph and continuing in sequence clears the gap',()=>{const r=orderedCoverage(source,[trace(full.slice(0,3)),trace(full.slice(5,7)),trace(full.slice(3))]);assert.equal(r.kind,'complete')});

const timed=(kind,detail,startMs,endMs)=>({kind:'session.'+kind+'_transcript.delta',detail,startMs,endMs});
const timedTrace=parts=>{const t=trace(parts);t[0].detail.transcriptTiming='provider-v1';return t};
test('a delayed participant transcript overlapping the guide on the provider timeline invalidates that paragraph',()=>{
 const r=orderedCoverage(source,[timedTrace([timed('output',full[0],100,1100),timed('output',full[1],1200,2400),timed('input','Wait',2000,2500)])]);
 assert.equal(r.confirmed,1);assert.equal(r.anchor.index,required[1].index);
});
test('late input between output fragments breaks a paragraph even when received last',()=>{
 const p=full[0],split=p.indexOf(' must');
 const r=orderedCoverage(source,[timedTrace([timed('output',p.slice(0,split),100,500),timed('output',p.slice(split),1000,1600),timed('input','Hold on',550,900)])]);
 assert.equal(r.confirmed,0);
});
test('a complete paragraph before a normal participant question stays confirmed',()=>{
 const r=orderedCoverage(source,[timedTrace([timed('output',full[0],100,1000),timed('input','Question',1200,1600),timed('output',full[1],1800,2800)])]);
 assert.equal(r.confirmed,2);
});
test('a newly timed recording with missing interval fails closed instead of silently using arrival order',()=>{
 const r=orderedCoverage(source,[timedTrace([{kind:'session.output_transcript.delta',detail:full[0]}])]);
 assert.equal(r.confirmed,0);
});
test('a valid replay after a timed interruption confirms the missing paragraph only after replay',()=>{
 const r=orderedCoverage(source,[timedTrace([timed('output',full[0],100,1000),timed('input','Wait',900,1300),timed('output',full[0],1500,2500)])]);
 assert.equal(r.confirmed,1);
});
test('timed transcript fragments without interruption still join normally',()=>{
 const p=full[0],split=p.indexOf(' must');
 const r=orderedCoverage(source,[timedTrace([timed('output',p.slice(0,split),100,500),timed('output',p.slice(split),510,1100)])]);
 assert.equal(r.confirmed,1);
});
test('WebRTC transport preserves provider times for the actual coverage trace',async()=>{
 const {openNativeLive}=await import('../../server/services/agent-x-native-live-client.mjs');
 const listeners=new Map(),channel={readyState:'open',addEventListener:(type,fn)=>listeners.set(type,fn),close(){},send(){}};
 const peer={iceGatheringState:'complete',localDescription:{sdp:'offer'},addTrack(){},addEventListener(){},createDataChannel(){return channel},async createOffer(){return {sdp:'offer'}},async setLocalDescription(){},async setRemoteDescription(){},close(){}};
 const events=[];
 await openNativeLive({peer,stream:{getAudioTracks:()=>[],getTracks:()=>[]},audio:{},exchange:async()=>({sdp:'answer'}),onEvent:e=>events.push(e),setTimer:()=>0,clearTimer(){}});
 const emit=e=>listeners.get('message')({data:JSON.stringify(e)});
 emit({type:'session.output_transcript.delta',delta:full[0],start_ms:100,end_ms:1000});
 emit({type:'session.input_transcript.delta',delta:'Stop',start_ms:900,end_ms:1200});
 assert.deepEqual(events.map(({startMs,endMs})=>[startMs,endMs]),[[100,1000],[900,1200]]);
 assert.equal(orderedCoverage(source,[timedTrace(events.map(({type,delta,startMs,endMs})=>({kind:type,detail:delta,startMs,endMs})))]).confirmed,0);
 emit({type:'session.output_transcript.delta',delta:'invalid',start_ms:400,end_ms:300});
 assert.deepEqual(events.at(-1),{type:'session.output_transcript.delta',delta:'invalid'});
});

test('Become opening identity is not a repeatable teaching checkpoint',()=>{
 const become={sessionKey:'become-first',scriptVersion:'d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',paragraphs:Array.from({length:142},(_,i)=>'Synthetic authored paragraph '+i+' must be delivered in full.')};
 assert.equal(requiredParagraphs(become)[0].index,12);
});
test('timed full paragraph spoken before late buffer acknowledgement counts when authenticated buffer ultimately succeeds',()=>{
 const t=timedTrace([timed('output',full[0],100,1000),timed('input','Wait',1200,1400),timed('output',full[1],1500,2500)]);
 const ready=t.splice(1,1)[0];t.splice(3,0,ready);
 const r=orderedCoverage(source,[t]);assert.equal(r.confirmed,2);
});
test('timed speech without eventual buffer acknowledgement does not count',()=>{
 const t=timedTrace([timed('output',full[0],100,1000)]);t.splice(1,1);
 assert.equal(orderedCoverage(source,[t]).confirmed,0);
});
test('participant microphone stays gated through initial source readiness and fixed greeting',async()=>{
 const {readFile}=await import('node:fs/promises');
 const client=await readFile(new URL('../../app/sai/native-live-buffer-probe/BufferProbe.tsx',import.meta.url),'utf8');
 const gate=client.indexOf('mic.current.getAudioTracks().forEach(track=>{track.enabled=false})');
 const connect=client.indexOf('const h=await openNativeLive');
 const prepareAudio=client.indexOf('await loadParticipantOpening(');
 assert.ok(prepareAudio>0&&prepareAudio<gate&&gate<connect);
 const start=client.indexOf('async function beginFixedOpening()');
 const end=client.indexOf('function beginPrefill()',start);
 const opening=client.slice(start,end);
 const ack=opening.indexOf('if(!initialSourceReady');
 const source=opening.indexOf("log('buffer'");
 const greet=opening.indexOf("await playOpeningClip('greeting')");
 const release=opening.indexOf('mic.current?.getAudioTracks().forEach(track=>{track.enabled=true})');
 assert.ok(start>gate&&end>start&&ack>=0&&source>ack&&greet>source&&release>greet);
 assert.match(client,/if\(speechWake\)void beginFixedOpening\(\);else beginPrefill\(\)/);
 assert.match(client,/function beginPrefill\(\)\{\s*if\(speechWake\)return;/);
 assert.match(client,/outputGate:startupGate,speechWake/);
 // The provider must not wake on the app's own follow-up.
 const followup=opening.slice(opening.indexOf('openingTimer.current=window.setTimeout'));
 assert.ok(followup.indexOf('track.enabled=false')<followup.indexOf("playOpeningClip('followup')"));
 assert.ok(followup.indexOf("playOpeningClip('followup')")<followup.indexOf('track.enabled=true'));
});

test('formation numbering continues across all seven session boundaries',async()=>{
 const {formationParagraphNumber}=await import('../../server/ai/agent-x-curriculum-coverage.mjs');
 const sessions=[['introduction',36],['awaken',70],['see-yourself',116],['see-god',81],['become-first',142],['become-second',118],['join',105]];
 let expected=1;
 for(const [key,length] of sessions){for(let index=0;index<length;index++)assert.equal(formationParagraphNumber(key,index),expected++);}
 assert.equal(expected,669);assert.equal(formationParagraphNumber('become-first',13),317);
 assert.equal(formationParagraphNumber('become-first',142),null);
 assert.equal(formationParagraphNumber('unknown',0),null);
});
test('numbered source packets and resume use the same global paragraph number',async()=>{
 const {numberedSessionParagraphs}=await import('../../server/ai/agent-x-curriculum-coverage.mjs');
 const {releaseCurriculumInstruction}=await import('../../server/ai/agent-x-native-resume.mjs');
 const r=orderedCoverage(source,[trace(full.slice(0,1))]);
 assert.equal(r.anchor.number,223+r.anchor.index);
 assert.ok(numberedSessionParagraphs(source)[r.anchor.index].startsWith('[Paragraph '+r.anchor.number+'] '));
 assert.match(releaseCurriculumInstruction('Ready.',r.anchor,true),new RegExp('Resume at paragraph '+r.anchor.number+' starting'));
 assert.equal(numberedSessionParagraphs({...source,scriptVersion:'unknown'}),null);
});



// The provider may speak a written reference in ordinary conversational form.
// Synthetic prose only; the protected curriculum is replayed privately.
const oralSource=(paragraph)=>{
 const paragraphs=[...source.paragraphs];paragraphs[required[0].index]=paragraph;
 return {...source,paragraphs};
};
test('the complete meaning of a spoken Scripture range satisfies coverage and does not request a backward correction',()=>{
 const s=oralSource('Our guide discusses Psalm 139:7–10 and then invites a thoughtful response. (Matthew 28:20.)');
 const t=trace(['Our guide discusses Psalm 139, verses 7 to 10 and then invites a thoughtful response. Matthew chapter 28 verse 20.',full[1]]);
 const r=orderedCoverage(s,[t]);
 assert.equal(r.confirmed,2);assert.equal(r.gap,undefined);
});
test('wrong Scripture book, chapter, verse, or range cannot count as equivalent',()=>{
 const s=oralSource('Our guide discusses Psalm 139:7–10 and then invites a thoughtful response.');
 for(const ref of ['Psalm 138 verses 7 to 10','Psalm 139 verses 7 to 11','Psalm 139 verse 7','John 139 verses 7 to 10','Psalm 139 verses 6 to 10']){
  const r=orderedCoverage(s,[trace(['Our guide discusses '+ref+' and then invites a thoughtful response.',full[1]])]);
  assert.equal(r.confirmed,0);assert.equal(r.gap.laterIndex,required[1].index);
 }
});
test('normal reference formatting does not conceal omitted teaching or changed negation',()=>{
 const s=oralSource('We do not abandon responsibility. Psalm 139:7–10 supports the discussion. We still respond faithfully.');
 for(const text of ['We abandon responsibility. Psalm 139 verses 7 to 10 supports the discussion. We still respond faithfully.','We do not abandon responsibility. Psalm 139 verses 7 to 10 supports the discussion.']){
  assert.equal(orderedCoverage(s,[trace([text,full[1]])]).confirmed,0);
 }
});
test('ordinary spoken variants preserve full teaching and exact numeric references',()=>{
 const s=oralSource('We cannot control all of the outcome. First Corinthians 6:19–20 is the reference.');
 const r=orderedCoverage(s,[trace(['We can not control all the outcome. 1 Corinthians chapter 6 verses 19 through 20 is the reference.',full[1]])]);
 assert.equal(r.confirmed,2);
});
test('a specified verse does not certify a different verse or extra range',()=>{
 const s=oralSource('We discussed John 5:19.');
 for(const ref of ['John 5:18','John 5:19–20','John chapter 5 verses 19 through 20'])assert.equal(orderedCoverage(s,[trace(['We discussed '+ref+'.'])]).confirmed,0);
});

// The original shared tracker drives the live position, including on Join;
// full ordered coverage can still independently reveal a missing passage.
test('restored position tracker uses newest version-bound cursor across all seven sessions',async()=>{
 const {trackedResumeAnchor,formationParagraphNumber}=await import('../../server/ai/agent-x-curriculum-coverage.mjs');
 const cases=[['introduction','a9c58445dc7912c475f9a0e9ce43a15bed36c5708f4498bc3ce698741f2223f6',36],['awaken','0d3335a7b1e6b98049ab648f4121655aa511c5534673e767c83e02788ca218e9',70],['see-yourself','9366aab7fb4a9bac37a84c8d8b86904b33d45dee0bbc12bda2fb934bea984915',116],['see-god','5b6e543b9085dd5a7f48c93ae3ab37c86582a9826905bf79cf241512c95aecb7',81],['become-first','d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',142],['become-second','d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',118],['join','e79c206668b85e206e3e911851ade253d931d6ca950c767da021a9a1a6cb5e2d',105]];
 for(const [sessionKey,scriptVersion,length] of cases){
  const s={sessionKey,scriptVersion,paragraphs:Array.from({length},(_,i)=>'Synthetic authored paragraph '+i+' must be delivered completely without omission or alteration.')};
  const mk=(index,version=scriptVersion)=>[{kind:'curriculum_cursor',detail:{lesson:sessionKey,scriptVersion:version,index}}];
  const r=trackedResumeAnchor(s,[mk(31,'stale'),mk(20),mk(29)]);
  assert.equal(r.index,20);assert.equal(r.number,formationParagraphNumber(sessionKey,20));assert.equal(r.paragraph,s.paragraphs[20]);
  assert.equal(orderedCoverage(s,[mk(20)]).confirmed,0);
  assert.equal(trackedResumeAnchor(s,[]).index,requiredParagraphs(s)[0].index);
  assert.equal(trackedResumeAnchor({...s,scriptVersion:'wrong'},[mk(20)]),null);
 }
});
test('route uses shared tracking for start and recovery while transcript audit cannot force backward teaching',async()=>{
 const {readFile}=await import('node:fs/promises');
 const route=await readFile(new URL('../../app/api/agent-x/private/native-live-buffer-probe/route.ts',import.meta.url),'utf8');
 const audit=route.slice(route.indexOf("if(b.action==='coverage_checkpoint')"),route.indexOf('let instruction=b.action'));
 assert.match(audit,/orderedCoverage/);assert.doesNotMatch(audit,/appendNativeLiveBuffer|correctionAcknowledged/);
 assert.match(route,/initialAnchor=trackedResumeAnchor\(participantState.source,traces\)/);
 assert.match(route,/trackedResumeAnchor\(participantState.source,\[record.live_trace,\.\.\.previous\]\)/);
 const finish=route.slice(route.indexOf("if(b.action==='complete')"),route.indexOf("if(b?.action==='prefill')"));
 assert.match(finish,/recordingContextuallyReachedClosing/);assert.doesNotMatch(finish,/coverage_incomplete|orderedCoverage/);
});
