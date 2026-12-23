// The private SAI database deliberately has no legacy Deep Dive tables.
export function privateStoneDestination(env: NodeJS.ProcessEnv = process.env) {
  return env.VERCEL_ENV === 'preview'
    && env.RTS_AGENT_X_PRIVATE_PILOT_ENABLED === '1'
    && env.RTS_AGENT_X_GPT_LIVE_ENABLED === '1'
    && env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') === 'https://lceftebcoodtjvswxmfs.supabase.co'
    ? '/sai/stone' : null;
}
