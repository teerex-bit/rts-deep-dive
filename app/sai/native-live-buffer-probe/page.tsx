import Link from 'next/link';
import {createHash} from 'node:crypto';
import {notFound} from 'next/navigation';
import {requireActor} from '../../../server/auth/require-actor';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {walkthroughEmailAllowed} from '../../../server/services/agent-x-walkthrough-auth';
import {agentXSessions} from '../../../domain/agent-x-sessions';
import {BufferProbe} from './BufferProbe';
export const dynamic='force-dynamic';
const names=['Introduction','Awaken','See Yourself Clearly','See God Clearly','Become — first session','Become — second session','Join'];
const path='/sai/native-live-buffer-probe';
export default async function Page({searchParams}:{searchParams:Promise<{lesson?:string}>}){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-buffer-probe-20261224')notFound();
 const config=await privatePilotConfig();if(!config)notFound();
 const actor=await verifiedPrivateActor(config);if(!actor)return <main><Link href={config.trustedOrigin+'/sign-in?next='+encodeURIComponent(path+'?lesson=introduction')}>Sign in to the private walkthrough</Link></main>;
 const user=await requireActor();if(user.id!==actor||!walkthroughEmailAllowed(config,user.email))notFound();
 const {lesson}=await searchParams;
 const index=agentXSessions.findIndex(s=>s.key===(lesson??'awaken'));if(index<0)notFound();
 const selected=agentXSessions[index];
 return <main><h1>SAI — Formation walkthrough</h1><p>Private review with Gleam as the live guide and you as the participant. Microphone and guide audio are recorded with automatic private server checkpoints and a recoverable device copy. No participant progress is changed.</p><p>End each recording and confirm backup before opening another session. Practice invitations remain part of the authored lesson; navigation here is for review only.</p><nav aria-label="Formation sessions"><ol>{agentXSessions.map((s,i)=><li key={s.key}>{i===index?<strong>{names[i]}</strong>:<a href={path+'?lesson='+s.key}>{names[i]}</a>}</li>)}</ol></nav><BufferProbe key={selected.key} trustedOrigin={config.trustedOrigin} ownerKey={createHash('sha256').update('recording:'+actor).digest('hex')} lesson={selected.key} label={names[index]} operator={user.email?.trim().toLowerCase()===config.email}/></main>;
}
