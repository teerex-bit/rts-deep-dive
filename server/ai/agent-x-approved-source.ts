import { createHash } from 'node:crypto';
import { agentXSessions, type AgentXSessionKey } from '../../domain/agent-x-sessions';

// Server-only. Snapshots are exported from the six active individual Docs,
// independently reviewed and provisioned in protected runtime configuration.
// Never embed document IDs, revisions, or curriculum in this public repository.
type SourceKey = typeof agentXSessions[number]['source'];
type Snapshot = Readonly<{ documentId: string; revision: string; sha256: string; paragraphs: readonly string[] }>;
const sourceKeys: readonly SourceKey[] = ['introduction','awaken','see-yourself','see-god','become','join'];
const unavailable = () => new Error('Agent X approved source configuration is unavailable or invalid.');

export function sourceDigest(paragraphs: readonly string[]): string {
  return createHash('sha256').update(JSON.stringify(paragraphs)).digest('hex');
}

function readSnapshots(raw: string | undefined): Record<SourceKey, Snapshot> {
  if (!raw) throw unavailable();
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw unavailable(); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw unavailable();
  const values = parsed as Record<string, unknown>;
  if (Object.keys(values).length !== sourceKeys.length) throw unavailable();
  const seen = new Set<string>();
  for (const key of sourceKeys) {
    const source = values[key] as Partial<Snapshot> | undefined;
    if (!source || typeof source.documentId !== 'string' || !source.documentId.trim()
      || seen.has(source.documentId) || typeof source.revision !== 'string' || !source.revision.trim()
      || typeof source.sha256 !== 'string' || !Array.isArray(source.paragraphs)
      || source.paragraphs.length === 0 || !source.paragraphs.every(p => typeof p === 'string')
      || !source.paragraphs.some(p => p.trim()) || source.sha256 !== sourceDigest(source.paragraphs)) throw unavailable();
    seen.add(source.documentId);
  }
  return values as Record<SourceKey, Snapshot>;
}

export function resolveApprovedAgentXSession(sessionKey: AgentXSessionKey,
  raw = process.env.RTS_AGENT_X_APPROVED_SOURCES_JSON) {
  const session = agentXSessions.find(item => item.key === sessionKey);
  if (!session) throw unavailable();
  const source = readSnapshots(raw)[session.source];
  const boundary = (marker: string | null, fallback: number) => {
    if (marker === null) return fallback;
    const matches = source.paragraphs.reduce<number[]>((indices, paragraph, index) =>
      paragraph.trim() === marker ? [...indices, index] : indices, []);
    if (matches.length !== 1) throw unavailable();
    return matches[0];
  };
  const start = boundary(session.start, 0);
  const end = boundary(session.endBefore, source.paragraphs.length);
  if (start >= end) throw unavailable();
  const paragraphs = source.paragraphs.slice(start, end);
  // The digest pins the exact authored source snapshot, independent of
  // provider-specific revision token length. No visual labels are returned.
  return { sessionKey, scriptVersion: source.sha256, paragraphs, practiceAfter: session.practiceAfter } as const;
}
