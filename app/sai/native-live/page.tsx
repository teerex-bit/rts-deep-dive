import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireActor} from '../../../server/auth/require-actor';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {NativeLiveProof} from './NativeLiveProof';
export const dynamic='force-dynamic';
export default async function NativeLivePage(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||process.env.RTS_AGENT_X_NATIVE_LIVE_ENABLED!=='1')notFound();
 const config=await privatePilotConfig();if(!config)notFound();
 const actor=await verifiedPrivateActor(config);if(!actor)return <main><Link href={config.trustedOrigin+'/sign-in?next=/sai/native-live'}>Sign in to the private pilot</Link></main>;
 const user=await requireActor();if(user.id!==actor||user.email?.trim().toLowerCase()!==config.email)notFound();
 return <main><h1>SAI — Direct Live connection</h1><p>Private operator proof · GPT-Live 1.1 · Vesper. No participant records, saved progress or automatic recording.</p>
 <NativeLiveProof trustedOrigin={config.trustedOrigin}/>
 <p><Link href="/sai/stone">Return to current SAI pilot</Link></p></main>;
}
