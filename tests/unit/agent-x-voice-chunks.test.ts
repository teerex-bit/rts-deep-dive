import { describe,expect,it } from 'vitest';
import { splitVoiceChunks } from '../../server/services/agent-x-voice-chunks';
describe('guide voice chunking',()=>{
  it('preserves every character and whitespace, with bounded chunks',()=>{
    const text='A sentence.  Another thought.  Washington.\n'+('Example words and a thought. '.repeat(30));
    const result=splitVoiceChunks(text,30);
    expect(result.join('')).toBe(text);
    expect(result.every(c=>c.length<=30&&c.length>0)).toBe(true);
  });
  it('does not cross a short paragraph boundary and preserves separators',()=>{
    expect(splitVoiceChunks('Short one.\n\nShort two.')).toEqual(['Short one.\n\n','Short two.']);
    const long='First '.repeat(100)+'end.\r\n\r\nNext.';
    const clips=splitVoiceChunks(long,40);
    expect(clips.join('')).toBe(long);
    expect(clips.at(-1)).toBe('Next.');
  });
  it('does not split an emoji surrogate pair',()=>{
    const text='ab😀cd';const result=splitVoiceChunks(text,3);
    expect(result.join('')).toBe(text);
    expect(result).toEqual(['ab','😀c','d']);
  });
});
