// The private SAI database deliberately has no legacy Deep Dive tables.
export function privateStoneDestination(env: NodeJS.ProcessEnv = process.env) {
  return env.VERCEL_ENV === 'preview'
    && env.RTS_AGENT_X_PRIVATE_PILOT_ENABLED === '1'
    && env.RTS_AGENT_X_GPT_LIVE_ENABLED === '1'
    && env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') === 'https://lceftebcoodtjvswxmfs.supabase.co'
    ? '/sai/stone' : null;
}

// Preserve only explicitly approved private pilot return paths. Native Live is
// feature-gated and pinned to the same canonical origin as its protected API.
export function privatePilotReturnDestination(candidate:string|null, origin:string, env:NodeJS.ProcessEnv=process.env) {
  const fallback=privateStoneDestination(env);
  if (!fallback) return null;
  if (typeof candidate==='string' && /^\/sai\/native-live-buffer-probe(?:\?lesson=(?:introduction|awaken|see-yourself|see-god|become-first|become-second|join))?$/.test(candidate) && env.VERCEL_GIT_COMMIT_REF === 'work/sai-buffer-probe-20261224' && env.RTS_AGENT_X_NATIVE_LIVE_ENABLED === '1' && origin === env.RTS_AGENT_X_PRIVATE_ORIGIN) return candidate;
  const guided = env.VERCEL_GIT_COMMIT_REF === 'work/sai-buffer-probe-20261224' && env.RTS_AGENT_X_NATIVE_LIVE_ENABLED === '1' && origin === env.RTS_AGENT_X_PRIVATE_ORIGIN;
  if (guided && (candidate === '/sai/formation' || candidate === '/dashboard' || candidate === null)) return '/sai/formation';
  if (candidate === '/sai/native-live' && env.RTS_AGENT_X_NATIVE_LIVE_ENABLED === '1' && origin === env.RTS_AGENT_X_PRIVATE_ORIGIN) return candidate;
  if (candidate === '/sai' || candidate === '/sai/live' || candidate === '/sai/stone') return candidate;
  return fallback;
}
