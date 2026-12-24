import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireActor} from '../../../server/auth/require-actor';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {nativeLiveReservationMicrousd} from '../../../server/services/agent-x-native-live-entry.mjs';
import {NativeLiveProof} from './NativeLiveProof';
export const dynamic='force-dynamic';
export default async function NativeLivePage(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||process.env.RTS_AGENT_X_NATIVE_LIVE_ENABLED!=='1')notFound();
 const config=await privatePilotConfig();if(!config)notFound();
 const actor=await verifiedPrivateActor(config);if(!actor)return <main><Link href="/sign-in?next=/sai/native-live">Sign in to the private pilot</Link></main>;
 const user=await requireActor();if(user.id!==actor||user.email?.trim().toLowerCase()!==config.email)notFound();
 const ready=nativeLiveReservationMicrousd(process.env.RTS_AGENT_X_NATIVE_LIVE_REVIEWED_MAX_BILLED_SECONDS)!==null;
 return <main><h1>SAI — Direct Live connection</h1><p>Private operator proof · GPT-Live 1.1 · Vesper. No participant records, saved progress or automatic recording.</p>
 {ready?<NativeLiveProof/>:<p role="status">Live dispatch disabled until the billable session limit has been verified.</p>}
 <p><Link href="/sai/stone">Return to current SAI pilot</Link></p></main>;
}
