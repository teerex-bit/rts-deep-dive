import test from 'node:test';
import assert from 'node:assert/strict';
import {currentCurriculumCursor,storedCurriculumAnchor,releaseCurriculumInstruction} from '../server/ai/agent-x-native-resume.mjs';
const paragraphs=['This is the first approved paragraph containing enough distinct words for a reliable location marker.','The second approved paragraph has a completely different opening and contains enough unique words to match.','A third distinct paragraph continues the teaching and also contains enough words to identify its start.'];
const ready=[{kind:'walkthrough_session',detail:{lesson:'see-yourself',voice:'gleam'}},{kind:'buffer',detail:{kind:'complete session preloaded',lesson:'see-yourself',acknowledged:14}}];
const speech=detail=>({kind:'session.output_transcript.delta',detail});
test('before readiness, no marker is created',()=>assert.equal(currentCurriculumCursor(paragraphs,'see-yourself','revision', [ready[0],speech(paragraphs[1])]),null));
test('paragraph cursor follows most recent verified passage including going backward',()=>{
 const marker=currentCurriculumCursor(paragraphs,'see-yourself','revision',[...ready,speech(paragraphs[1]),speech(' '+paragraphs[2]),speech(' '+paragraphs[1])]);
 assert.equal(marker.detail.index,1);
 assert.deepEqual(storedCurriculumAnchor(paragraphs,'see-yourself','revision',[[...ready,marker]]),{index:1,paragraph:paragraphs[1]});
 assert.equal(storedCurriculumAnchor(paragraphs,'see-yourself','other',[[...ready,marker]]),null);
 assert.equal(storedCurriculumAnchor(paragraphs,'awaken','revision',[[...ready,marker]]),null);
});
test('participant speech cannot establish the marker',()=>assert.equal(currentCurriculumCursor(paragraphs,'see-yourself','revision',[...ready,{kind:'session.input_transcript.delta',detail:paragraphs[1]}]),null));
test('final readiness supplies recovered location, English and no automatic restart',()=>{
 const s=releaseCurriculumInstruction('All packets ready. Lead the transition: ask if they are ready once, then begin on natural assent.',{index:1,paragraph:paragraphs[1]},true);
 assert.match(s,/English unless explicitly requested otherwise/);assert.match(s,/Restart only if explicitly asked/);assert.match(s,/Clear contextual assent/);assert.ok(s.includes(paragraphs[1]));
});
test('resume without evidence asks for clarification',()=>assert.match(releaseCurriculumInstruction('Ready.',null,true),/ask for a brief cue/));

