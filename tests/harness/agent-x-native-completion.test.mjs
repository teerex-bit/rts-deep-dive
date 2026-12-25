import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedClosing,recordingReachedClosing} from '../../server/services/agent-x-native-completion.mjs';
const source={sessionKey:'awaken',paragraphs:['Opening.','Come back when you are ready.','[Guide only: pause]']};
const start=[{kind:'walkthrough_session',detail:{lesson:'awaken',voice:'gleam'}},{kind:'buffer',detail:{kind:'complete session preloaded',lesson:'awaken',acknowledged:11}}];
const out=detail=>({kind:'session.output_transcript.delta',detail});
test('requires exact approved spoken closing in the bound guide trace',()=>{
 assert.equal(approvedClosing(source),'come back when you are ready');
 assert.equal(recordingReachedClosing(source,[...start,out('Come back when '),out('you are ready.')]),true);
 assert.equal(recordingReachedClosing(source,[...start,out('Come back when you')]),false);
 assert.equal(recordingReachedClosing(source,[...start,{kind:'session.input_transcript.delta',detail:'Come back when you are ready.'}]),false);
});
test('rejects wrong source, no prefill, and closed sessions',()=>{
 assert.equal(recordingReachedClosing({...source,sessionKey:'join'},[...start,out('Come back when you are ready.')]),false);
 assert.equal(recordingReachedClosing(source,[start[0],out('Come back when you are ready.')]),false);
 assert.equal(recordingReachedClosing(source,[...start,out('Come back when you are ready.'),{kind:'terminal',detail:'Provider error'}]),false);
});
test('Become second excludes status labels after guide-only ending',()=>{
 assert.equal(approvedClosing({sessionKey:'become-second',paragraphs:['A final statement.','[Guide only: close]','Become complete','The next movement is Join.']}),'a final statement');
});
