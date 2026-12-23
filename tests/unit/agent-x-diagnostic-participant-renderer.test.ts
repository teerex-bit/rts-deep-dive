// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { renderDiagnosticParticipant } from '../../server/ai/agent-x-diagnostic-participant-renderer';

describe('private recording participant rendering transport',()=>{
  it('preserves the exact participant voice request and returns audio',async()=>{
    const bytes=new Uint8Array([1,2,3]);
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(bytes));
    expect(await renderDiagnosticParticipant('fake-key','A synthetic reply.',fetcher)).toEqual(bytes);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url,options]=fetcher.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/audio/speech');
    expect(options?.method).toBe('POST');
    expect(options?.headers).toEqual({Authorization:'Bearer fake-key','Content-Type':'application/json'});
    expect(JSON.parse(String(options?.body))).toEqual({model:'gpt-4o-mini-tts',voice:'cedar',input:'A synthetic reply.',response_format:'mp3',instructions:'Speak as Daniel, a midwestern American man having a real one-to-one conversation. Engaged, curious, ordinary everyday pace; no narration or embellishment. Speak only the supplied words.'});
  });
  it('returns null for provider rejection or transport failure',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null,{status:502})).mockRejectedValueOnce(new Error('synthetic failure'));
    expect(await renderDiagnosticParticipant('fake-key','A synthetic reply.',fetcher)).toBeNull();
    expect(await renderDiagnosticParticipant('fake-key','A synthetic reply.',fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
