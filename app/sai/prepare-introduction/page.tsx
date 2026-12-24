import {notFound} from 'next/navigation';
import Link from 'next/link';
import {requireActor} from '../../../server/auth/require-actor';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {PrepareIntroduction} from './PrepareIntroduction';
export const dynamic='force-dynamic';
export default async function PrepareIntroductionPage(){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')notFound();
  const config=await privatePilotConfig();if(!config)notFound();
  const actor=await verifiedPrivateActor(config);if(!actor)return <main><Link href="/sign-in?next=/sai/stone">Sign in to the private pilot</Link></main>;
  const user=await requireActor();
  if(user.id!==actor||user.email?.trim().toLowerCase()!==config.email)notFound();
  return <main><h1>Prepare Introduction audio</h1><p>Private operator only. Prepare and independently verify the approved fixed Introduction in Vesper; the existing pilot budget applies. No participant dialogue is included.</p><PrepareIntroduction/><p><Link href="/sai/stone">Return to SAI</Link></p></main>;
}
