import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitVoiceChunks} from '../../server/services/agent-x-voice-chunks.ts';
test('a paragraph ending at the clip limit never yields unrenderable whitespace-only audio',()=>{
 const text='word '.repeat(59)+'last\n\nNext.';
 const chunks=splitVoiceChunks(text);
 assert.equal(chunks.join(''),text);
 assert.ok(chunks.every(chunk=>chunk.trim()&&chunk.length<=300));
 assert.equal(chunks.at(-1),'Next.');
});
