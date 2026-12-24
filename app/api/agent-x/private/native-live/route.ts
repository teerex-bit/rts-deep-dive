import {randomUUID} from 'node:crypto';
import {waitUntil} from '@vercel/functions';
import WebSocket from 'ws';
import {privatePilotConfig,verifiedPrivateActor} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {loadAgentXPilotSources} from '../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../server/ai/agent-x-approved-source';
import {preparedIntroductionCatalog} from '../../../../../server/services/agent-x-voice/prepared-introduction.mjs';
import {splitVoiceChunks} from '../../../../../server/services/agent-x-voice-chunks';
import {createNativeLiveEntry,nativeLiveReservationMicrousd} from '../../../../../server/services/agent-x-native-live-entry.mjs';
import {createNativeLiveSession} from '../../../../../server/services/agent-x-native-live.mjs';
import {armNativeLiveSideband,nativeLiveSidebandTransport} from '../../../../../server/ai/agent-x-native-live-sideband.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=180;
const unavailable=(kind:string,status=503)=>Response.json({kind},{status,headers:{'cache-control':'no-store'}});
export async function POST(request:Request){
 if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||process.env.RTS_AGENT_X_NATIVE_LIVE_ENABLED!=='1')return unavailable('disabled',404);
 // Intentionally unset until a verified provider lifetime bound is obtained.
 // A best-effort sideband or browser timer alone must never enable spending.
 const bound=nativeLiveReservationMicrousd(process.env.RTS_AGENT_X_NATIVE_LIVE_REVIEWED_MAX_BILLED_SECONDS);
 if(bound===null)return unavailable('budget_bound_unverified');
 const config=await privatePilotConfig();if(!config)return unavailable('disabled',404);
 if(new URL(request.url).origin!==config.trustedOrigin||request.headers.get('origin')!==config.trustedOrigin)return unavailable('forbidden',403);
 const actorId=await verifiedPrivateActor(config);
 const authorize=async()=>{
  try{const user=await requireActor();return !!actorId&&user.id===actorId&&user.email?.trim().toLowerCase()===config.email&&await verifiedPrivateActor(config)===actorId}
  catch{return false}
 };
 if(!await authorize())return unavailable('authentication_required',401);
 const reserve=async()=>{
  const id=randomUUID();
  const r=await config.database.query(
   "with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+$2 where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd >= $2 returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',$2 from claimed returning id",
   [id,bound]);
  if(r.rowCount!==1)return null;
  return {async settle(result:{kind:string}){
   // Accepted peer setup is not a finalized bill; retain the full reservation.
   const outcome=result.kind==='not_dispatched'?'not_dispatched':'unknown';
   const resultRow=await config.database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null returning id",[id,outcome]);
   if(resultRow.rowCount!==1)throw Error('Accounting unavailable');
  }};
 };
 return createNativeLiveEntry({
  trustedOrigin:config.trustedOrigin,authorize,
  readExcerpt:async()=>{
   const snapshots=await loadAgentXPilotSources(config.database);
   const source=resolveApprovedAgentXSession('introduction',snapshots.sources);
   const passage=preparedIntroductionCatalog(source,splitVoiceChunks).slice(1).find(p=>p.text.length>=45&&p.text.length<=100);
   if(!passage)throw Error('Approved excerpt unavailable');
   return passage.text;
  },
  create:input=>createNativeLiveSession(input,{
   apiKey:config.apiKey,authorize,reserve,
   watchdog:sessionId=>armNativeLiveSideband(sessionId,{
    connect:id=>nativeLiveSidebandTransport(id,config.apiKey,WebSocket),
    hold:waitUntil,report:(result)=>console.info('SAI_NATIVE_LIVE_FINAL',result.kind,'seconds' in result?result.seconds:null)
   })
  })
 })(request);
}
