import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { createPrivateVoiceRuntimeHandler } from '../../../../../server/services/agent-x-private-voice-runtime';
import { createLiveStoneRenderer } from '../../../../../server/ai/agent-x-live-stone-renderer';
import { createLiveStoneBudget } from '../../../../../server/services/agent-x-live-stone-budget';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function GET(request:Request){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')return new Response(null,{status:404});
  const config=await privatePilotConfig();
  if(!config)return new Response(null,{status:404});
  if(new URL(request.url).origin!==config.trustedOrigin)return new Response(null,{status:403});
  const actor=await verifiedPrivateActor(config);
  if(!actor)return new Response(null,{status:401});
  return createPrivateVoiceRuntimeHandler({...config,enabled:true,deployment:'preview',roster:[actor],renderer:createLiveStoneRenderer(config.apiKey),voiceBudget:createLiveStoneBudget(config.database)})(request);
}
