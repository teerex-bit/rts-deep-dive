import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { createPrivateVoiceRuntimeHandler } from '../../../../../server/services/agent-x-private-voice-runtime';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function GET(request:Request){
  const config=await privatePilotConfig();
  if(!config)return new Response(null,{status:404});
  if(new URL(request.url).origin!==config.trustedOrigin)return new Response(null,{status:403});
  const actor=await verifiedPrivateActor(config);
  if(!actor)return new Response(null,{status:401});
  return createPrivateVoiceRuntimeHandler({...config,enabled:true,deployment:'preview',roster:[actor]})(request);
}
