// Visual navigation only. These codes are never included in guide prompts,
// spoken text, or the source documents. Source keys resolve separately on server.
export const agentXSessions = [
  { key: 'introduction', source: 'introduction', start: null, endBefore: null, labels: ['Introduction'], practiceAfter: 'none' },
  { key: 'awaken', source: 'awaken', start: null, endBefore: null, labels: ['1A','1B','1C'], practiceAfter: '24h' },
  { key: 'see-yourself', source: 'see-yourself', start: null, endBefore: null, labels: ['2A','2B','2C'], practiceAfter: '24h' },
  { key: 'see-god', source: 'see-god', start: null, endBefore: null, labels: ['2D','2E','2F','2G'], practiceAfter: 'authored-practice' },
  { key: 'become-first', source: 'become', start: null, endBefore: 'BECOME5 / 8', labels: ['3A','3B','3C','3D'], practiceAfter: '24h' },
  { key: 'become-second', source: 'become', start: 'BECOME5 / 8', endBefore: null, labels: ['4A','4B','4C','4D'], practiceAfter: 'none' },
  { key: 'join', source: 'join', start: null, endBefore: null, labels: ['5A','5B','5C','5D','5E'], practiceAfter: 'none' },
] as const;

export type AgentXSessionKey = typeof agentXSessions[number]['key'];

// No paragraph cursor. An interrupted session reopens at its authored session
// start, after a conversational welcome-back. Completed sessions do not restart.
export function sessionReturn(key: AgentXSessionKey, state: 'active'|'paused'|'completed') {
  const index=agentXSessions.findIndex(s=>s.key===key);
  if(index<0) throw new Error('Unknown session');
  const current=agentXSessions[index];
  if(state!=='completed') return {kind:'welcome-back-and-restart' as const,session:current};
  return {kind:'completed' as const,next:agentXSessions[index+1]??null,practiceAfter:current.practiceAfter};
}
