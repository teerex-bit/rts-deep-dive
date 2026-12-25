import {NextResponse} from 'next/server';
import {privatePilotConfig,verifiedPrivateActor} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {privatePracticeSkips} from '../../../../../server/services/agent-x-practice-skips';
import {addPracticeSkip,privatePracticeSkipsEnabled,PRACTICE_SKIP_COOKIE,PRACTICE_SKIP_MAX_AGE} from '../../../../../server/services/agent-x-practice-skip-token';
import {loadAgentXPilotSources} from '../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../server/ai/agent-x-approved-source';
import {inspectAgentXSession} from '../../../../../server/services/agent-x-session-service';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function POST(req:Request){
 if(!privatePracticeSkipsEnabled())return new Response(null,{status:404});
 const config=await privatePilotConfig();
 if(!config||new URL(req.url).origin!==config.trustedOrigin||req.headers.get('origin')!==config.trustedOrigin)return new Response(null,{status:403});
 const actor=await verifiedPrivateActor(config);if(!actor)return new Response(null,{status:401});
 const user=await requireActor();
 const skips=await privatePracticeSkips(config,actor,user);
 if(!skips.enabled)return new Response(null,{status:403});
 const back=()=>NextResponse.redirect(new URL('/sai/formation',config.trustedOrigin),303);
 try{
  const form=await req.formData();
  const {sources}=await loadAgentXPilotSources(config.database);
  const state=await inspectAgentXSession({repository:config.repository,sources,practiceOverride:skips.allows});
  // These form values are stale-page protection, never a selected lesson or authority.
  if(state.kind!=='practice_pending'||state.after!==form.get('after')||state.unlockAt!==form.get('unlockAt'))return back();
  const source=resolveApprovedAgentXSession(state.after,sources);
  const key={sessionKey:source.sessionKey,scriptVersion:source.scriptVersion};
  const checkpoint=await config.repository.get(actor,key);
  if(source.practiceAfter!=='24h'||checkpoint?.state!=='completed'||!checkpoint.completedAt||new Date(checkpoint.completedAt.getTime()+86400000).toISOString()!==state.unlockAt)return back();
  if(await verifiedPrivateActor(config)!==actor)return new Response(null,{status:401});
  const result=back();
  result.cookies.set(PRACTICE_SKIP_COOKIE,addPracticeSkip(skips.raw,config.apiKey,{actorId:actor,...key,revision:checkpoint.revision,unlockAt:state.unlockAt}),{httpOnly:true,secure:true,sameSite:'strict',path:'/',maxAge:PRACTICE_SKIP_MAX_AGE});
  result.headers.set('Cache-Control','no-store');
  console.info('SAI_PRIVATE_PRACTICE_SKIP',state.after);
  return result;
 }catch{return new Response('Unable to skip the practice for this private test. Return to the formation guide to retry.',{status:503})}
}
