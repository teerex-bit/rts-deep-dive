import { notFound } from 'next/navigation';
import { privatePilotConfig, verifiedPrivateActor, privatePilotReady } from '../../../server/services/agent-x-private-config';
import { eligible } from '../../../server/services/awaken-conversation.mjs';
import { AwakenConversation } from '../../../components/agent-x/AwakenConversation';
export const dynamic='force-dynamic';
export default async function Page(){
 const config=await privatePilotConfig();if(!config||!await verifiedPrivateActor(config))notFound();
 const canStart=eligible()&&await privatePilotReady(config);
 return <main><h1>SAI — Awaken private conversation recording</h1><p>Stone and an independently generated fictional participant. One real-time recording, full spoken turns, no speech-word checker. No production or participant progress changes.</p><AwakenConversation canStart={canStart}/></main>
}
