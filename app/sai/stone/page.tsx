import { notFound } from 'next/navigation';
import Link from 'next/link';
import { privatePilotConfig, privatePilotReady, verifiedPrivateActor } from '../../../server/services/agent-x-private-config';
import { PrivateVoicePilot } from '../../../components/agent-x/PrivateVoicePilot';
export const dynamic='force-dynamic';
export default async function SaiStonePage(){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')notFound();
  const config=await privatePilotConfig();
  if(!config||!await privatePilotReady(config))return <main><h1>SAI–RTS Formation Guide</h1><p>The private voice candidate is not available.</p></main>;
  if(!await verifiedPrivateActor(config))return <main><h1>SAI–RTS Formation Guide</h1><p>Sign in with your confirmed private account.</p><Link href="/sign-in?next=/sai/stone">Sign in</Link></main>;
  return <main><p>Private voice comparison: GPT-Live 1.1 · Stone · Eternal Optimist. Uses the regular guide and verified passage playback; hands-free microphone interruption is an experimental private candidate, with turn-based fallback.</p><PrivateVoicePilot stone/></main>;
}

