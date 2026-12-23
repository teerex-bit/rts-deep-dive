import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { createPrivateVoiceRuntimeHandler } from '../../../../../server/services/agent-x-private-voice-runtime';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function GET(request:Request){
  const config=await privatePilotConfig();
  if(!config){console.warn('SAI voice startup: runtime unavailable');return new Response(null,{status:404});}
  if(new URL(request.url).origin!==config.trustedOrigin){console.warn('SAI voice startup: origin mismatch');return new Response(null,{status:403});}
  const actor=await verifiedPrivateActor(config);
  if(!actor){console.warn('SAI voice startup: actor verification failed');return new Response(null,{status:401});}
  try {
    const response=await createPrivateVoiceRuntimeHandler({...config,enabled:true,deployment:'preview',roster:[actor]})(request);
    console.info('SAI voice startup: upgrade response',response.status);
    return response;
  } catch(error) {
    console.error('SAI voice startup: upgrade threw',error instanceof Error?error.name:'unknown');
    throw error;
  }
}
