import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { createPrivateVoiceRuntimeHandler } from '../../../../../server/services/agent-x-private-voice-runtime';
import { createLiveStoneRenderer } from '../../../../../server/ai/agent-x-live-stone-renderer';
import { createLiveStoneBudget } from '../../../../../server/services/agent-x-live-stone-budget';
import { createPreparedIntroductionRuntime } from '../../../../../server/services/agent-x-prepared-introduction';
import { configuredLiveGuideVoice } from '../../../../../server/services/agent-x-live-stone.mjs';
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
  const renderer=createLiveStoneRenderer(config.apiKey);
  const preparedIntroduction=configuredLiveGuideVoice()==='vesper'&&!(Number.isFinite(renderer.diagnosticUntil)&&Number(renderer.diagnosticUntil)>Date.now())?createPreparedIntroductionRuntime(config.database):undefined;
  return createPrivateVoiceRuntimeHandler({...config,enabled:true,deployment:'preview',roster:[actor],renderer,voiceBudget:createLiveStoneBudget(config.database),preparedIntroduction})(request);
}
