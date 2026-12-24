import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pcmWav} from '../../server/services/agent-x-live-stone.mjs';
import {introSpokenText,createPreparedIntroductionAudio} from '../../server/services/agent-x-voice/prepared-introduction.mjs';
const version='a'.repeat(64);
const source={sessionKey:'introduction',scriptVersion:version,paragraphs:[
  'Document heading','Delivery notes (not spoken)','Do not speak this note.',
  'Approved introduction — spoken text','First authorized passage.',
  "The Person We've Become — approved spoken text",'Second authorized passage.','[Possible question: not spoken.]',
  'A Moment to Notice — approved spoken text','Final authorized passage.',
  '[End of approved Formation introduction. Continue with RTS Formation Guided Script — Awaken. Do not read this note aloud.]']};
const expected='First authorized passage.\n\nSecond authorized passage.\n\nFinal authorized passage.';
const hash=x=>createHash('sha256').update(x).digest('hex');
const split=t=>t.split(/(?<=\n\n)/);
test('only marked spoken introduction paragraphs become a prepared source',()=>{
 assert.equal(introSpokenText(source),expected);
 assert.equal(introSpokenText({...source,sessionKey:'awaken'}),null);
 assert.equal(introSpokenText({...source,paragraphs:source.paragraphs.slice(0,-1)}),null);
});
test('the prepared audio path uses only exact approved versioned chunks and application return greeting',async()=>{
 const bytes=pcmWav([Buffer.from([1,2,3,4])]);let calls=[];
 const prep=createPreparedIntroductionAudio(source,split,async(key)=>{
   calls.push(key);return {...key,bytes,audioHash:hash(bytes),verified:true};
 });
 const clip=await prep('First authorized passage.\n\n');
 assert.deepEqual(clip.bytes,bytes);
 assert.equal(clip.transcript,'First authorized passage.\n\n');
 assert.deepEqual(calls[0],{scriptVersion:version,voice:'vesper',model:'gpt-live-1.1',textHash:hash('First authorized passage.')});
 assert.equal(await prep('Participant private comment.'),null);
 assert.equal(await prep('Do not speak this note.'),null);
 assert.equal(calls.length,1);
 assert.equal((await prep('Welcome back.\n\n')).kind,'success');
});
test('prepared storage failure, wrong digest, wrong version and wrong voice never authorize audio',async()=>{
 const bytes=pcmWav([Buffer.from([1,2,3,4])]);
 for(const alter of [{audioHash:'bad'},{scriptVersion:'b'.repeat(64)},{voice:'stone'},{verified:false},{bytes:Uint8Array.from([1,2]),audioHash:hash(Uint8Array.from([1,2]))}]){
   const prep=createPreparedIntroductionAudio(source,split,async key=>({...key,bytes,audioHash:hash(bytes),verified:true,...alter}));
   assert.equal(await prep('First authorized passage.'),null);
 }
 const prep=createPreparedIntroductionAudio(source,split,async()=>{throw Error('storage');});
 assert.equal(await prep('First authorized passage.'),null);
});

test('one operator prefill reserves and settles before storing only independently verified approved audio',async()=>{
 const {prepareNextIntroductionClip}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 const bytes=pcmWav([Buffer.from([1,2,3,4])]);const events=[];
 const result=await prepareNextIntroductionClip({source,splitChunks:split,
  listHashes:async()=>[],authorize:async()=>true,
  reserve:async text=>{events.push(['reserve',text]);return{async settle(outcome){events.push(['settle',outcome.kind]);}}},
  render:async text=>{events.push(['render',text]);return{kind:'success',verified:true,transcript:text,bytes,usage:{inputCharacters:text.length}};},
  store:async row=>{events.push(['store',row]);}});
 assert.equal(result.kind,'prepared');assert.equal(result.total,4);assert.equal(result.remaining,3);
 assert.deepEqual(events.slice(0,3),[['reserve','Welcome back.'],['render','Welcome back.'],['settle','success']]);
 assert.deepEqual(events[3][1],{scriptVersion:version,model:'gpt-live-1.1',voice:'vesper',textHash:hash('Welcome back.'),audioHash:hash(bytes),verified:true,bytes});
});
test('operator prefill refuses unauthorized, budget-blocked or unverified clips without storing bytes',async()=>{
 const {prepareNextIntroductionClip}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 let writes=0,renders=0,settlements=[];
 const base={source,splitChunks:split,listHashes:async()=>[],authorize:async()=>true,
 reserve:async()=>({async settle(r){settlements.push(r.kind);}}),
 render:async text=>{renders++;return{kind:'success',verified:false,transcript:text,bytes:pcmWav([Buffer.from([1,2])])};},
 store:async()=>{writes++;}};
 assert.equal((await prepareNextIntroductionClip({...base,authorize:async()=>false})).kind,'authentication_required');
 assert.equal((await prepareNextIntroductionClip({...base,reserve:async()=>null})).kind,'budget_blocked');
 assert.equal((await prepareNextIntroductionClip(base)).kind,'voice_unavailable');
 assert.equal(writes,0);assert.equal(renders,1);assert.deepEqual(settlements,['success']);
});
test('complete exact-version catalog allows deterministic returned authored opening; missing or stale hash does not',async()=>{
 const {preparedIntroductionOpening}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 const hashes=['Welcome back.','First authorized passage.','Second authorized passage.','Final authorized passage.'].map(hash);
 assert.equal(await preparedIntroductionOpening(source,split,'welcome-back-and-restart',async()=>hashes),'Welcome back.\n\n'+expected);
 assert.equal(await preparedIntroductionOpening(source,split,'welcome-back-and-restart',async()=>hashes.slice(0,-1)),null);
 assert.equal(await preparedIntroductionOpening(source,split,'begin',async()=>hashes),null);
});

test('prepared audio recovers exact-word mismatch with two separately verified fragments without replacing saved clips',async()=>{
 const {prepareNextIntroductionClip,preparedIntroductionCatalog}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 const long='This is the first approved sentence in a longer passage. This is the second approved sentence in the very same passage.';
 const fixture={...source,paragraphs:source.paragraphs.map(p=>p==='Second authorized passage.'?long:p)};
 const catalog=preparedIntroductionCatalog(fixture,split);
 const saved=catalog.slice(0,2).map(x=>x.textHash);
 const events=[],stored=[];
 const partBytes=pcmWav([Buffer.from([1,2,3,4])]);
 const result=await prepareNextIntroductionClip({source:fixture,splitChunks:split,listHashes:async()=>saved,authorize:async()=>true,
   reserve:async text=>{events.push(['reserve',text]);return {async settle(r){events.push(['settle',r.kind]);}};},
   render:async text=>{events.push(['render',text]);return text===long?{kind:'provider_error',retryable:true,splitWavRetry:true}:{kind:'success',verified:true,transcript:text,bytes:partBytes};},
   store:async row=>stored.push(row)});
 assert.equal(result.kind,'prepared');assert.equal(result.remaining,1);
 const renders=events.filter(x=>x[0]==='render').map(x=>x[1]);
 assert.equal(renders.length,3);assert.equal(renders[0],long);assert.equal(renders.slice(1).join(''),long);
 assert.equal(events.filter(x=>x[0]==='reserve').length,3);assert.equal(events.filter(x=>x[0]==='settle').length,3);
 assert.equal(stored.length,1);assert.equal(stored[0].textHash,hash(long));assert.equal(stored[0].bytes.length,52);
 assert.equal(stored[0].audioHash,hash(stored[0].bytes));
});

test('prepared split recovery never stores partial, unverified or unfunded fragments',async()=>{
 const {prepareNextIntroductionClip,preparedIntroductionCatalog}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 const long='This is the first approved sentence in a longer passage. This is the second approved sentence in the very same passage.';
 const fixture={...source,paragraphs:source.paragraphs.map(p=>p==='Second authorized passage.'?long:p)};
 const saved=preparedIntroductionCatalog(fixture,split).slice(0,2).map(x=>x.textHash);
 for(const denyBudget of [false,true]){
   let reservations=0,renders=0,writes=0,settled=0;
   const result=await prepareNextIntroductionClip({source:fixture,splitChunks:split,listHashes:async()=>saved,authorize:async()=>true,
    reserve:async()=>{reservations++;return denyBudget&&reservations===3?null:{async settle(){settled++;}};},
    render:async text=>{renders++;return renders===1?{kind:'provider_error',retryable:true,splitWavRetry:true}:{
      kind:'success',verified:renders===2,transcript:text,bytes:pcmWav([Buffer.from([1,2])])};},
    store:async()=>{writes++;}});
   assert.equal(result.kind,denyBudget?'budget_blocked':'voice_unavailable');assert.equal(writes,0);
   assert.equal(reservations,3);assert.equal(renders,denyBudget?2:3);assert.equal(settled,renders);
 }
});

test('authorization loss in prepared fragment recovery settles an unused reservation and prevents storage',async()=>{
 const {prepareNextIntroductionClip,preparedIntroductionCatalog}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 const long='This is the first approved sentence in a longer passage. This is the second approved sentence in the very same passage.';
 const fixture={...source,paragraphs:source.paragraphs.map(p=>p==='Second authorized passage.'?long:p)};
 const saved=preparedIntroductionCatalog(fixture,split).slice(0,2).map(x=>x.textHash);
 let reservations=0,renders=0,writes=0,settled=[];
 const result=await prepareNextIntroductionClip({source:fixture,splitChunks:split,listHashes:async()=>saved,authorize:async()=>reservations<3,
  reserve:async()=>{reservations++;return{async settle(r){settled.push(r.kind);}};},
  render:async text=>{renders++;return renders===1?{kind:'provider_error',retryable:true,splitWavRetry:true}:{kind:'success',verified:true,transcript:text,bytes:pcmWav([Buffer.from([1,2])])};},
  store:async()=>{writes++;}});
 assert.equal(result.kind,'authentication_required');assert.equal(reservations,3);assert.equal(renders,2);assert.equal(writes,0);
 assert.deepEqual(settled,['provider_error','success','not_dispatched']);
});

test('operator diagnostic returns only the actual fixed missing clip transcription and rejected audio without preparing it',async()=>{
 const {diagnoseNextIntroductionClip,preparedIntroductionCatalog}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 const saved=preparedIntroductionCatalog(source,split).slice(0,1).map(x=>x.textHash);
 let evidence,settled=[],calls=[];
 const bytes=pcmWav([Buffer.from([1,2,3,4])]);
 const result=await diagnoseNextIntroductionClip({source,splitChunks:split,listHashes:async()=>saved,authorize:async()=>true,
  reserve:async text=>{calls.push(['reserve',text]);return{async settle(r){settled.push(r.kind);}};},
  render:async text=>{calls.push(['render',text]);evidence={transcript:'First authorized sentence.',bytes,matches:false};return{kind:'provider_error'};},
  readEvidence:()=>evidence});
 assert.deepEqual(calls,[['reserve','First authorized passage.'],['render','First authorized passage.']]);
 assert.deepEqual(settled,['provider_error']);
 assert.deepEqual(result,{kind:'diagnostic',expected:'First authorized passage.',transcribed:'First authorized sentence.',matched:false,audioBase64:bytes.toString('base64')});
});
test('operator diagnostic fails closed if authorization is lost or independent transcript is unavailable',async()=>{
 const {diagnoseNextIntroductionClip}=await import('../../server/services/agent-x-voice/prepared-introduction.mjs');
 for(const authLoss of [true,false]){
  let rendered=0,settled=0;const result=await diagnoseNextIntroductionClip({source,splitChunks:split,listHashes:async()=>[],authorize:async()=>!authLoss||rendered===0,
   reserve:async()=>({async settle(){settled++;}}),
   render:async()=>{rendered++;return{kind:'provider_error'};},
   readEvidence:()=>undefined});
  assert.equal(result.kind,authLoss?'authentication_required':'voice_unavailable');assert.equal(rendered,1);assert.equal(settled,1);
  assert.equal('transcribed' in result,false);assert.equal('audioBase64' in result,false);
 }
});
