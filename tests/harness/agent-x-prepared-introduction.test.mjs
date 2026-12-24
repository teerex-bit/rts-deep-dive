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
