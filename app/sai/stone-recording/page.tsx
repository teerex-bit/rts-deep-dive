import { notFound } from 'next/navigation';
import { privatePilotConfig, verifiedPrivateActor, privatePilotReady } from '../../../server/services/agent-x-private-config';
import { diagnosticDeadline } from '../../../server/services/stone-awaken-recording.mjs';
import { StoneAwakenRecording } from '../../../components/agent-x/StoneAwakenRecording';
export const dynamic='force-dynamic';
export default async function StoneRecordingPage(){
  if(!diagnosticDeadline())notFound();
  const config=await privatePilotConfig();if(!config||!await verifiedPrivateActor(config)||!await privatePilotReady(config))notFound();
  return <main><h1>Private Awaken recording</h1><p>Actual SAI guide and GPT-Live 1.1 Stone. First authored Awaken block only, without the independent checker. Separate short requests avoid the live socket timeout. No participant progress is changed.</p><StoneAwakenRecording/></main>;
}
