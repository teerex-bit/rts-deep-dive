import test from 'node:test';
import assert from 'node:assert/strict';
import {formationRecoveryInstruction,formationPrefill} from '../server/ai/agent-x-formation-prefill.mjs';
import {releaseCurriculumInstruction} from '../server/ai/agent-x-native-resume.mjs';
test('acknowledge unresolved question, no invented promise, honor move on',()=>{
 const s=formationRecoveryInstruction('see-yourself','see-god','24h');
 assert.match(s,/concrete ordinary-life example/);
 assert.match(s,/invite the participant to ask again if it remains unanswered/);
 assert.match(s,/Do not promise later coverage/);
 assert.match(s,/never repeat waiting messages/);
 assert.match(s,/immediately resume/);
});
test('final readiness reinforces deferral and preserves anchor',()=>{
 const commands=formationPrefill('see-yourself',['An approved source paragraph'],'24h');
 const r=releaseCurriculumInstruction(commands.at(-1).content,{index:24,paragraph:'Here is the approved resume paragraph.'},true);
 assert.match(r,/invite them to ask again if unresolved/);assert.match(r,/move on immediately/);assert.match(r,/Here is the approved resume paragraph/);assert.ok(r.length<=2000);
});
