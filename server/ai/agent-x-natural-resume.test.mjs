import test from 'node:test';
import assert from 'node:assert/strict';
import {awakenPrefill} from './agent-x-awaken-prefill.mjs';
import {formationPrefill} from './agent-x-formation-prefill.mjs';
const text=['An approved opening sentence. Another approved sentence.', 'The next approved paragraph.'];
const sessions=[['introduction','none'],['see-yourself','24h'],['see-god','authored-practice'],['become-first','24h'],['become-second','none'],['join','none']];
for(const [key,practice] of [['awaken','24h'],...sessions]){
 test(key+' guide finishes the discussion and restarts naturally',()=>{
  const packets=key==='awaken'?awakenPrefill(text):formationPrefill(key,text,practice);
  const instructions=packets.at(-1).content;
  assert.match(instructions,/finish the participant discussion/i);
  assert.match(instructions,/start of the interrupted sentence/i);
  assert.match(instructions,/one or two earlier sentences|start of the current paragraph/i);
  assert.match(instructions,/never resume mid-sentence/i);
  assert.match(instructions,/do not skip undelivered authored teaching/i);
  assert.ok(packets.slice(0,-1).some(p=>p.content.includes(text.join('\n\n'))));
 });
}
