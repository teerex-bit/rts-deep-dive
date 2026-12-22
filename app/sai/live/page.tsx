import { notFound } from 'next/navigation';
import Link from 'next/link';
import { privatePilotConfig, privatePilotReady, verifiedPrivateActor } from '../../../server/services/agent-x-private-config';
import { SaiLiveAudition } from '../../../components/agent-x/SaiLiveAudition';
export const dynamic='force-dynamic';
export default async function SaiLivePage(){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')notFound();
  const config=await privatePilotConfig();if(!config||!await privatePilotReady(config))return <main><h1>SAI live voice pilot</h1><p>The private voice pilot is not available.</p></main>;
  if(!await verifiedPrivateActor(config))return <main><h1>SAI live voice pilot</h1><p>Sign in with your confirmed private account.</p><Link href="/sign-in?next=/sai/live">Sign in</Link></main>;
  return <main><SaiLiveAudition/></main>;
}
