// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPrivateRenderer, sameSpokenWords } from '../../server/ai/agent-x-private-renderer';
afterEach(()=>vi.unstubAllEnvs());
describe('private voice fidelity',()=>{
 it('preserves words and accepts only explicit pronunciation/spelling equivalents',()=>{
  expect(sameSpokenWords("Hi, I'm SAI, your live AI guide for RTS.","Hi. I’m sigh, your live A I guide for R T S.")).toBe(true);
  expect(sameSpokenWords("I am not changing this curriculum.","I am changing this curriculum.")).toBe(false);
  expect(sameSpokenWords("Please pause and listen.","Please stop and listen.")).toBe(false);
  expect(sameSpokenWords("Listen now.","Listen now, please.")).toBe(false);
 });
 it('requests actual audio and independent transcription, not an expected transcript',async()=>{
  vi.stubEnv('VERCEL_ENV','preview');
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(new Uint8Array(64).fill(1))).mockResolvedValueOnce(Response.json({text:"Welcome to R T S. I'm sigh."}));
  const r=await createPrivateRenderer('test-key',fetcher).render("Welcome to RTS. I'm SAI.");
  expect(r.kind).toBe('success');
  const voice=JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(voice.input).toBe("Welcome to RTS. I'm Sigh.");
  expect(voice.voice).toBe('cedar');
  expect(voice.instructions).toContain('natural expressive inflection');
  expect(sameSpokenWords('SAI','say')).toBe(false);
  const form=fetcher.mock.calls[1][1]?.body as FormData;
  expect(form.get('model')).toBe('gpt-transcribe');expect(form.get('response_format')).toBe('json');
  expect(String(form.get('prompt'))).not.toContain("Welcome to RTS");
 });
 it('does not release a mismatched clip',async()=>{
  vi.stubEnv('VERCEL_ENV','preview');
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(new Uint8Array(64).fill(1))).mockResolvedValueOnce(Response.json({text:'I write the curriculum.'}));
  expect((await createPrivateRenderer('test-key',fetcher).render('I do not write the curriculum.')).kind).toBe('provider_error');
 });
});
