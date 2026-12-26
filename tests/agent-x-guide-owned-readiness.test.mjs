import test from 'node:test';
import assert from 'node:assert/strict';
import {formationPrefill,formationWelcomeInstruction} from '../server/ai/agent-x-formation-prefill.mjs';
import {awakenPrefill} from '../server/ai/agent-x-awaken-prefill.mjs';
import {releaseCurriculumInstruction} from '../server/ai/agent-x-native-resume.mjs';
const sessions=[['introduction','none'],['awaken','24h'],['see-yourself','24h'],['see-god','24h'],['become-first','24h'],['become-second','none'],['join','none']];
test('welcome initiates readiness and moves into teaching on natural assent',()=>{
 for(const first of [true,false])assert.match(formationWelcomeInstruction(first),/natural assent|assent in any natural way/);
 assert.match(formationWelcomeInstruction(true),/ask whether they are ready to begin/);
 assert.match(formationWelcomeInstruction(true),/do not merely acknowledge and wait for another command/);
});
for(const [key,gate] of sessions)test(key+' guide owns transition, keeps source boundary and fits append limit',()=>{
 const source=['Approved source passage.'];
 const commands=key==='awaken'?awakenPrefill(source):formationPrefill(key,source,gate);
 assert.ok(commands[0].content.endsWith(source[0]));
 let s=commands.at(-1).content;
 if(key==='awaken')s+=' Before a reflection, gently introduce it and give the participant room to answer.';
 s=s.replace('This private walkthrough is a review, not completion of formation.','The application evaluates session completion only after the participant confirms.');
 s+=' In this participant session, once the entire authored session and any ensuing participant conversation have concluded, invite the participant to confirm they are finished using the Finish session button. Do not offer it prematurely or require additional disclosure. Never claim progress is saved before the application confirms it. The application selects the next approved session and enforces any practice period.';
 if(['see-yourself','see-god','become-first','become-second'].includes(key))s+=' On beginning after a practice break, briefly welcome the participant back and invite them to share what they noticed or ask questions, without requiring disclosure, before continuing the authored session.';
 for(const anchor of [null,{index:10,paragraph:'"'.repeat(200)}]){
  const final=releaseCurriculumInstruction(s,anchor,true);
  assert.match(final,/ask if ready once/);
  assert.match(final,/yes, okay, go ahead, sure, ready, or similar/);
  assert.match(final,/START teaching in that response/);
  assert.match(final,/Never just acknowledge, wait for a command, or reconfirm/);
  assert.match(final,/silence is not assent/);
  assert.match(final,/practice boundary|practice and 24-hour return boundary/);
  assert.ok(final.length<=2000);
  if(anchor)assert.match(final,/Restart only if explicitly asked/);
 }
});
