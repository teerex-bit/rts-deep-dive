// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureStoneSpeech, pcmWav } from '../../server/services/agent-x-live-stone.mjs';
import { createLiveStoneRenderer } from '../../server/ai/agent-x-live-stone-renderer';

vi.mock('../../server/services/agent-x-live-stone.mjs', async importOriginal=>{
 const actual=await importOriginal<typeof import('../../server/services/agent-x-live-stone.mjs')>();
 return {...actual,captureStoneSpeech:vi.fn()};
});
afterEach(()=>vi.unstubAllEnvs());
function configure(){
 vi.stubEnv('VERCEL_ENV','preview');vi.stubEnv('RTS_AGENT_X_GPT_LIVE_ENABLED','1');
 vi.stubEnv('RTS_AGENT_X_LIVE_VOICE','vesper');vi.stubEnv('RTS_AGENT_X_STONE_DIAGNOSTIC_UNTIL','0');
}
describe('Vesper quiet capture is not playback authorization',()=>{
 it('delivers only actual independently transcribed matching bytes',async()=>{
  configure();const wav=pcmWav([Uint8Array.from([0,1,2,3])]);vi.mocked(captureStoneSpeech).mockResolvedValueOnce(wav);
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({text:'I am here.'}));
  const result=await createLiveStoneRenderer('test-key',fetcher).render('I am here.');
  expect(vi.mocked(captureStoneSpeech).mock.calls[0][1]).toMatchObject({voice:'vesper',mismatchTailMs:4000});
  expect(fetcher).toHaveBeenCalledOnce();const form=fetcher.mock.calls[0][1]?.body as FormData;
  expect(form.get('model')).toBe('gpt-transcribe');expect(form.get('prompt')).not.toContain('I am here.');
  const file=form.get('file') as File;expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual(Array.from(wav));
  expect(result).toMatchObject({kind:'success',verified:true,transcript:'I am here.',bytes:Uint8Array.from(wav)});
 });
 it('refuses actual missing or substituted words, marking only wording failures for a reserved replay',async()=>{
  configure();const wav=pcmWav([Uint8Array.from([0,1,2,3])]);vi.mocked(captureStoneSpeech).mockResolvedValueOnce(wav);
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({text:'I write the curriculum.'}));
  expect(await createLiveStoneRenderer('test-key',fetcher).render('I do not write the curriculum.')).toEqual({kind:'provider_error',retryable:true,splitWavRetry:true});
 });
 it('marks capture mismatch retryable but not an arbitrary failed socket',async()=>{
  configure();const fetcher=vi.fn<typeof fetch>();
  vi.mocked(captureStoneSpeech).mockRejectedValueOnce(new Error('Live speech timeout: transcript mismatch'));
  vi.mocked(captureStoneSpeech).mockRejectedValueOnce(new Error('Live socket failed'));
  const renderer=createLiveStoneRenderer('test-key',fetcher);
  expect(await renderer.render('Hello.')).toEqual({kind:'provider_error',retryable:true});
  expect(await renderer.render('Hello.')).toEqual({kind:'provider_error',retryable:false});
  expect(fetcher).not.toHaveBeenCalled();
 });
});

