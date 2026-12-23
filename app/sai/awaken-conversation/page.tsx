import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { AUTH_SESSION_COOKIE } from '../../../server/auth/server-client';
import { privatePilotConfig, verifiedPrivateActor, privatePilotReady } from '../../../server/services/agent-x-private-config';
import { eligible } from '../../../server/services/awaken-conversation.mjs';
import { AwakenConversation, AwakenSessionRecovery } from '../../../components/agent-x/AwakenConversation';
export const dynamic='force-dynamic';
export default async function Page(){
 const config=await privatePilotConfig();if(!config)notFound();
 if(!await verifiedPrivateActor(config)){
  if(!(await cookies()).get(AUTH_SESSION_COOKIE)?.value)notFound();
  return <AwakenSessionRecovery/>;
 }
 const canStart=eligible()&&await privatePilotReady(config);
 return <main><h1>SAI — Awaken private conversation recording</h1><p>Stone and an independently generated fictional participant. One real-time recording, full spoken turns, no speech-word checker. No production or participant progress changes.</p><AwakenConversation canStart={canStart}/></main>
}
