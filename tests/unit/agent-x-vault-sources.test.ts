import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import { sourceDigest } from '../../server/ai/agent-x-approved-source';
import { loadAgentXPilotSources } from '../../server/ai/agent-x-vault-sources';

const make = (key: string, paragraphs: string[]) => ({
  documentId: 'synthetic-' + key, revision: 'fixture-1',
  sha256: sourceDigest(paragraphs), paragraphs,
});
const sources = JSON.stringify(Object.fromEntries(
  ['introduction','awaken','see-yourself','see-god','become','join'].map(key => [
    key, make(key, key === 'become' ? ['first','BECOME5 / 8','second'] : [key,'teaching']),
  ]),
));
const governance = JSON.stringify(Object.fromEntries(['standard','knowledge','alignment'].map(key => [key,make(key,[key])])));
const rows = [
  { name: 'rts_agent_x_approved_sources_v1', decrypted_secret: sources },
  { name: 'rts_agent_x_governance_v1', decrypted_secret: governance },
];
function fixture(data = rows) {
  const query = vi.fn(async () => ({ rows: data }));
  return { query, db: { query } as unknown as Pick<pg.Pool, 'query'> };
}
const privatePilot = { enabled: true, deployment: 'preview' };
describe('private Agent X source loader', () => {
  it('reads only the two fixed versioned names and validates all seven sessions', async () => {
    const f = fixture();
    expect(await loadAgentXPilotSources(f.db, privatePilot)).toEqual({ sources, governance });
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('where name = any($1::text[])'), [
      ['rts_agent_x_approved_sources_v1','rts_agent_x_governance_v1'],
    ]);
  });
  it('fails closed without explicit enablement or in production', async () => {
    const f = fixture();
    await expect(loadAgentXPilotSources(f.db, { enabled: false })).rejects.toThrow('disabled');
    await expect(loadAgentXPilotSources(f.db, { enabled: true, deployment: 'production' })).rejects.toThrow('disabled');
    expect(f.query).not.toHaveBeenCalled();
  });
  it('does not accept missing, duplicated, invalid or tampered snapshots', async () => {
    for (const invalid of [[rows[0]], [rows[0],rows[0]], [rows[0], {...rows[1], decrypted_secret: '{}'}], [
      {...rows[0], decrypted_secret: sources.replace('teaching','modified')}, rows[1],
    ]]) {
      await expect(loadAgentXPilotSources(fixture(invalid).db, privatePilot)).rejects.toThrow('protected sources');
    }
  });
  it('does not expose database errors or secret values', async () => {
    const f = fixture();
    f.query.mockRejectedValueOnce(new Error('private database detail'));
    await expect(loadAgentXPilotSources(f.db, privatePilot)).rejects.toThrow('Agent X protected sources are unavailable or invalid.');
  });
});
