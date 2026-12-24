import { createHash } from 'node:crypto';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { privatePilotConfig, privatePilotReady, verifiedPrivateActor } from '../../../server/services/agent-x-private-config';
import { hasAgentXPriorCheckpoint } from '../../../server/data/agent-x-checkpoint-repository';
import { configuredLiveGuideVoice } from '../../../server/services/agent-x-live-stone.mjs';
import { PrivateVoicePilot } from '../../../components/agent-x/PrivateVoicePilot';
export const dynamic='force-dynamic';
export default async function SaiStonePage(){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')notFound();
  const config=await privatePilotConfig();
  if(!config||!await privatePilotReady(config))return <main><h1>SAI–RTS Formation Guide</h1><p>The private voice candidate is not available.</p></main>;
  const actor=await verifiedPrivateActor(config);
  if(!actor)return <main><h1>SAI–RTS Formation Guide</h1><p>Sign in with your confirmed private account.</p><Link href="/sign-in?next=/sai/stone">Sign in</Link></main>;
  let returning:boolean;
  try{returning=await hasAgentXPriorCheckpoint(config.database,actor);}
  catch{return <main><h1>SAI–RTS Formation Guide</h1><p>Unable to check your saved session. Please try again.</p></main>;}
  const until=Number(process.env.RTS_AGENT_X_STONE_DIAGNOSTIC_UNTIL??0);
  const diagnostic=Number.isFinite(until)&&until>Date.now()&&until-Date.now()<=3_600_000;
  return <main><p>Private voice comparison: GPT-Live 1.1 · {diagnostic?'Stone':configuredLiveGuideVoice()} · Eternal Optimist. Uses the regular guide and {diagnostic?'diagnostic, independently unverified passage playback':'verified passage playback'}; hands-free microphone interruption is an experimental private candidate, with turn-based fallback.</p><PrivateVoicePilot stone demoOwner={createHash('sha256').update(actor).digest('hex')} returning={returning} diagnosticUntil={diagnostic?until:0}/></main>;
}



