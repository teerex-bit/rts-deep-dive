import { cookies } from 'next/headers';
import { upgradeWebSocket } from '@vercel/functions';
import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { capturePrivateVoiceActorClient } from '../../../../../server/services/agent-x-private-voice-runtime';
import { requireActor } from '../../../../../server/auth/require-actor';
import { authorizeVoiceUpgrade } from '../../../../../server/services/agent-x-voice/private-voice-host.mjs';
import { attachLiveAudition } from '../../../../../server/services/agent-x-live-audition.mjs';
import { connectLiveProvider } from '../../../../../server/services/agent-x-live-provider.mjs';
import { reserveLiveAudition } from '../../../../../server/services/agent-x-live-audition-budget';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function GET(request:Request){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')return new Response(null,{status:404});
  const config=await privatePilotConfig();if(!config)return new Response(null,{status:404});
  const owner=await verifiedPrivateActor(config);if(!owner)return new Response(null,{status:401});
  const client=capturePrivateVoiceActorClient(await cookies());
  const authorizeActor=async()=>{
    try{
      const actor=await requireActor(client);
      if(actor.id!==owner||actor.email?.toLowerCase()!==config.email)return null;
      const row=await config.database.query('select id from rts_agent_x.pilot_confirmed_accounts where id=$1 and lower(email)=$2',[owner,config.email]);
      return row.rowCount===1?owner:null;
    }catch{return null;}
  };
  const gate=await authorizeVoiceUpgrade(request,{enabled:true,deployment:'preview',trustedOrigin:config.trustedOrigin,roster:[owner],authorizeActor});
  if(gate.kind!=='ready')return new Response(null,{status:403});
  return upgradeWebSocket(ws=>{
    attachLiveAudition(ws,{apiKey:config.apiKey,connectProvider:connectLiveProvider,authorize:async()=>await authorizeActor()===owner,reserve:()=>reserveLiveAudition(config.database)});
  },{maxPayload:16000});
}
