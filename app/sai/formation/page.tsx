import Link from 'next/link';
import {createHash} from 'node:crypto';
import {notFound} from 'next/navigation';
import {requireActor} from '../../../server/auth/require-actor';
import {privatePilotConfig,verifiedPrivateActor} from '../../../server/services/agent-x-private-config';
import {walkthroughEmailAllowed} from '../../../server/services/agent-x-walkthrough-auth';
import {loadAgentXPilotSources} from '../../../server/ai/agent-x-vault-sources';
import {privatePracticeSkips} from '../../../server/services/agent-x-practice-skips';
import {inspectAgentXSession} from '../../../server/services/agent-x-session-service';
import {agentXSessions} from '../../../domain/agent-x-sessions';
import {PracticeReturn} from './PracticeReturn';
import {BufferProbe} from '../native-live-buffer-probe/BufferProbe';
import styles from './formation.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'SAI — RTS Formation Guide'};
const labels={'introduction':'Introduction','awaken':'Awaken','see-yourself':'See Yourself Clearly','see-god':'See God Clearly','become-first':'Become — first session','become-second':'Become — second session','join':'Join'} as const;
export default async function FormationPage(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='work/sai-buffer-probe-20261224'||process.env.RTS_AGENT_X_NATIVE_LIVE_ENABLED!=='1')notFound();
 const config=await privatePilotConfig();if(!config)notFound();
 const actor=await verifiedPrivateActor(config);
 if(!actor)return <main className={styles.shell}><p className="eyebrow">REFORMING THE SOUL</p><h1>SAI — Formation Guide</h1><p>Sign in to begin or resume your formation journey.</p><Link className="sai-participant-primary" href="/sign-in?next=%2Fsai%2Fformation">Sign in</Link><p><Link href="/sign-up?next=%2Fsai%2Fformation">Create an account</Link></p></main>;
 const user=await requireActor();if(user.id!==actor||!walkthroughEmailAllowed(config,user.email))notFound();
 const skips=await privatePracticeSkips(config,actor,user);
 let state:Awaited<ReturnType<typeof inspectAgentXSession>>|undefined;
 try{const {sources}=await loadAgentXPilotSources(config.database);state=await inspectAgentXSession({repository:config.repository,sources,practiceOverride:skips.allows})}catch{}
 const practiceAfter=state?.kind==='practice_pending'?state.after:null;
 const nextPractice=practiceAfter?agentXSessions[agentXSessions.findIndex(s=>s.key===practiceAfter)+1]:undefined;
 return <main className={styles.shell}><header className={styles.header}><p className="eyebrow">REFORMING THE SOUL</p><form method="post" action="/auth/callback?action=sign-out"><button className="app-shell-sign-out" type="submit">Sign out</button></form></header><h1>SAI — Formation Guide</h1>
 {!state?<section className={styles.panel}><h2>Unable to load your journey</h2><p>Your progress has not been changed.</p><Link href="/sai/formation">Try again</Link></section>:
 state.kind==='complete'?<section className={styles.panel}><h2>Your formation journey continues</h2><p>You have reached the end of the guided sessions. Continue living with God in the ordinary moments of your life.</p></section>:
 state.kind==='practice_pending'?<section className={styles.panel}><p className="eyebrow">PRACTICE PERIOD</p><h2>{labels[state.after]}</h2><p>Please allow at least 24 hours to participate in the formation process and put what you've learned into practice. Come back when you're ready.</p>{nextPractice?<PracticeReturn nextLabel={labels[nextPractice.key]} unlockAt={state.unlockAt} serverNow={Date.now()}/>:<Link className="sai-participant-primary" href="/sai/formation">Check availability</Link>}{skips.enabled&&<form method="post" action="/api/agent-x/private/practice-skip"><input type="hidden" name="after" value={state.after}/><input type="hidden" name="unlockAt" value={state.unlockAt}/><p>Private walkthrough only. The normal 24-hour rule remains in effect for participants.</p><button className="sai-participant-primary" type="submit">Skip 24-hour break (testing only)</button></form>}</section>:
 <section className={styles.panel}><p className="eyebrow">YOUR CURRENT SESSION</p><h2>{labels[state.source.sessionKey]}</h2><BufferProbe key={state.source.sessionKey} trustedOrigin={config.trustedOrigin} ownerKey={createHash('sha256').update('recording:'+actor).digest('hex')} lesson={state.source.sessionKey} label={labels[state.source.sessionKey]} operator={false} founder={user.email?.trim().toLowerCase()===config.email} participant returning={state.mode==='welcome-back-and-restart'}/></section>}
 </main>
}

