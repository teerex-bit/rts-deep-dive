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
