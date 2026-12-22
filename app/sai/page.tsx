import { notFound } from 'next/navigation';
import { privatePilotConfig, privatePilotReady, verifiedPrivateActor } from '../../server/services/agent-x-private-config';
import { PrivateVoicePilot } from '../../components/agent-x/PrivateVoicePilot';
import Link from 'next/link';

export const dynamic='force-dynamic';
export default async function SaiPage(){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_PRIVATE_PILOT_ENABLED!=='1')notFound();
  const config=await privatePilotConfig();
  if(!config||!await privatePilotReady(config))return <main><h1>SAI-RTS Formation Guide</h1><p>The private voice configuration is not available.</p></main>;
  if(!await verifiedPrivateActor(config))return <main><h1>SAI-RTS Formation Guide</h1><p>Private voice pilot. Sign in with your confirmed test account.</p><p><Link href="/sign-in?next=/sai">Sign in</Link></p><p><Link href="/sign-up?next=/sai">Create your test account</Link></p><p>Return here after confirming your email.</p></main>;
  return <main><PrivateVoicePilot/></main>;
}
