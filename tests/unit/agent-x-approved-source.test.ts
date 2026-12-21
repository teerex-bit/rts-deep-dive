import { describe, expect, it } from 'vitest';
import { resolveApprovedAgentXSession, sourceDigest } from '../../server/ai/agent-x-approved-source';

const keys = ['introduction','awaken','see-yourself','see-god','become','join'] as const;
function fixture() {
  return Object.fromEntries(keys.map(key => {
    const paragraphs = key === 'become' ? ['first session', 'BECOME5 / 8', 'second session'] : [key, '', 'authored text'];
    return [key, { documentId: 'fixture-' + key, revision: 'fixture-1', sha256: sourceDigest(paragraphs), paragraphs }];
  }));
}
describe('Agent X approved individual source binding', () => {
  it('selects the active source with exact text and no visual navigation labels', () => {
    const data = fixture();
    const result = resolveApprovedAgentXSession('see-god', JSON.stringify(data));
    expect(result.paragraphs).toEqual(['see-god', '', 'authored text']);
    expect(result.scriptVersion).toBe(data['see-god'].sha256);
    expect(result).not.toHaveProperty('labels');
  });
  it('splits the single Become document at its exact authored boundary', () => {
    const raw = JSON.stringify(fixture());
    expect(resolveApprovedAgentXSession('become-first', raw).paragraphs).toEqual(['first session']);
    expect(resolveApprovedAgentXSession('become-second', raw).paragraphs).toEqual(['BECOME5 / 8', 'second session']);
  });
  it('fails closed for missing sources, duplicate documents, changed text or ambiguous boundaries', () => {
    const data = fixture();
    expect(() => resolveApprovedAgentXSession('join', '{}')).toThrow('unavailable');
    data.join.documentId = data.awaken.documentId;
    expect(() => resolveApprovedAgentXSession('join', JSON.stringify(data))).toThrow('unavailable');
    data.join.documentId = 'fixture-join';
    data.join.paragraphs.push('changed');
    expect(() => resolveApprovedAgentXSession('join', JSON.stringify(data))).toThrow('unavailable');
    data.join.sha256 = sourceDigest(data.join.paragraphs);
    data.become.paragraphs.push('BECOME5 / 8');
    data.become.sha256 = sourceDigest(data.become.paragraphs);
    expect(() => resolveApprovedAgentXSession('become-first', JSON.stringify(data))).toThrow('unavailable');
  });
});
