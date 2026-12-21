import { describe,expect,it } from 'vitest';
import { splitVoiceChunks } from '../../server/services/agent-x-voice-chunks';
describe('guide voice chunking',()=>{
  it('preserves every character and whitespace, with bounded chunks',()=>{
    const text='A sentence.  Another thought.  Washington.\n'+('Example words and a thought. '.repeat(30));
    const result=splitVoiceChunks(text,30);
    expect(result.join('')).toBe(text);
    expect(result.every(c=>c.length<=30&&c.length>0)).toBe(true);
  });
  it('does not split an emoji surrogate pair',()=>{
    const text='ab😀cd';const result=splitVoiceChunks(text,3);
    expect(result.join('')).toBe(text);
    expect(result).toEqual(['ab','😀c','d']);
  });
});
