import {notFound} from 'next/navigation';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {requireActor} from '../../../server/auth/require-actor';
import {founderIdentity} from '../../../server/services/founder-review-security.mjs';
import {Enroll} from './Enroll';
export const dynamic='force-dynamic';
export const metadata={title:'SAI — Private founder passcode enrollment'};
export default async function FounderSetup(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-buffer-probe-20261224')notFound();
 const config=await privatePilotConfig();if(!config)notFound();
 const id=await verifiedPrivateActor(config);if(!id) return <main><h1>Founder passcode setup</h1><p>Sign in with your founder account, then reopen the private setup link.</p><a href="/sign-in?next=%2Fsai%2Fformation">Sign in</a></main>;
 const user=await requireActor();if(!founderIdentity(id,user,config.email))notFound();
 return <main style={{maxWidth:'34rem',margin:'2rem auto',padding:'1rem'}}><h1>Founder passcode setup</h1><Enroll/></main>
}
