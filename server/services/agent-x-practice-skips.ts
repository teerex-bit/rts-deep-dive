import {cookies} from 'next/headers';
import type {PrivatePilotConfig} from './agent-x-private-config';
import {walkthroughEmailAllowed} from './agent-x-walkthrough-auth';
import {hasPracticeSkip,privatePracticeSkipsEnabled,PRACTICE_SKIP_COOKIE,type PracticeBinding} from './agent-x-practice-skip-token';
// Callers must first verify the authenticated actor against the private roster.
export async function privatePracticeSkips(config:PrivatePilotConfig,actor:string,user:{id:string;email:string|null}){
 const enabled=privatePracticeSkipsEnabled()&&user.id===actor&&walkthroughEmailAllowed(config,user.email);
 const raw=enabled?(await cookies()).get(PRACTICE_SKIP_COOKIE)?.value:undefined;
 return {enabled,raw,allows:(binding:PracticeBinding)=>enabled&&binding.actorId===actor&&hasPracticeSkip(raw,config.apiKey,binding)};
}
