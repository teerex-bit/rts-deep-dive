import type pg from 'pg';
import { agentXSessions } from '../../domain/agent-x-sessions';
import { resolveApprovedAgentXSession } from './agent-x-approved-source';
import { readGuideGovernance } from './agent-x-guide';

// Server-only: only these two named, versioned snapshots are read from the
// existing Vault. The caller must use a protected server connection and
// must never serialize the returned configuration into a browser response.
// Do not grant participant roles access to Vault.
const names = ['rts_agent_x_approved_sources_v1', 'rts_agent_x_governance_v1'] as const;
type VaultRow = { name: string; decrypted_secret: string };
type VaultReader = Pick<pg.Pool, 'query'>;

export async function loadAgentXPilotSources(database: VaultReader, options: {
  enabled?: boolean; deployment?: string;
} = {}) {
  const enabled = options.enabled ?? process.env.RTS_AGENT_X_VAULT_ENABLED === '1';
  const deployment = options.deployment ?? process.env.VERCEL_ENV;
  if (!enabled || deployment === 'production') throw new Error('Agent X private source loading is disabled.');
  const fail = () => new Error('Agent X protected sources are unavailable or invalid.');
  let rows: VaultRow[];
  try {
    const result = await database.query<VaultRow>(
      'select name, decrypted_secret from vault.decrypted_secrets where name = any($1::text[])',
      [[...names]],
    );
    rows = result.rows;
  } catch { throw fail(); }
  if (rows.length !== names.length) throw fail();
  const sources = rows.find(row => row.name === names[0])?.decrypted_secret;
  const governance = rows.find(row => row.name === names[1])?.decrypted_secret;
  if (!sources || !governance) throw fail();
  try {
    for (const session of agentXSessions) resolveApprovedAgentXSession(session.key, sources);
    readGuideGovernance(governance);
  } catch { throw fail(); }
  return { sources, governance };
}
