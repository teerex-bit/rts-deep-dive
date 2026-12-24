import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireActor} from '../../../server/auth/require-actor';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {BufferProbe} from './BufferProbe';
export const dynamic='force-dynamic';
export default async function Page(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-buffer-probe-20261224')notFound();
 const config=await privatePilotConfig();if(!config)notFound();
 const actor=await verifiedPrivateActor(config);if(!actor)return <main><Link href={config.trustedOrigin+'/sign-in?next=/sai/native-live-buffer-probe'}>Sign in to the private test</Link></main>;
 const user=await requireActor();if(user.id!==actor||user.email?.trim().toLowerCase()!==config.email)notFound();
 return <main><h1>SAI — six-minute buffer test</h1><p>Private technical test of the same live connection and approved Awaken text. Starting records both microphone and SAI audio locally in this browser. Download the audio and transcript before leaving. No participant progress is changed.</p><BufferProbe trustedOrigin={config.trustedOrigin}/></main>;
}
