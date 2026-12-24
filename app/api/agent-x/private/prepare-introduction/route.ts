import {privatePilotConfig,verifiedPrivateActor} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {loadAgentXPilotSources} from '../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../server/ai/agent-x-approved-source';
import {configuredLiveGuideVoice} from '../../../../../server/services/agent-x-live-stone.mjs';
import {createLiveStoneRenderer} from '../../../../../server/ai/agent-x-live-stone-renderer';
import {createLiveStoneBudget} from '../../../../../server/services/agent-x-live-stone-budget';
import {preparedIntroductionStore} from '../../../../../server/services/agent-x-prepared-introduction';
import {prepareNextIntroductionClip,diagnoseNextIntroductionClip,type FixedVerificationEvidence} from '../../../../../server/services/agent-x-voice/prepared-introduction.mjs';
import {splitVoiceChunks} from '../../../../../server/services/agent-x-voice-chunks';
export const runtime='nodejs';
export const dynamic='force-dynamic';
// The bounded whole-plus-two-fragment recovery may outlast one render.
export const maxDuration=180;
const reply=(kind:string,status=200)=>Response.json({kind},{status,headers:{'cache-control':'no-store'}});
export async function POST(request:Request){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||configuredLiveGuideVoice()!=='vesper')return reply('disabled',404);
  const config=await privatePilotConfig();if(!config)return reply('disabled',404);
  if(new URL(request.url).origin!==config.trustedOrigin||request.headers.get('origin')!==config.trustedOrigin)return reply('forbidden',403);
  const actorId=await verifiedPrivateActor(config);
  const authorize=async()=>{
    try{const user=await requireActor();return !!actorId&&user.id===actorId&&user.email?.trim().toLowerCase()===config.email&&await verifiedPrivateActor(config)===actorId;}
    catch{return false;}
  };
  if(!actorId||!await authorize())return reply('authentication_required',401);
  const diagnostic=new URL(request.url).searchParams.get('diagnose')==='1';
  let evidence:FixedVerificationEvidence|undefined;
  const renderer=createLiveStoneRenderer(config.apiKey,fetch,diagnostic?sample=>{evidence=sample;}:undefined);
  if(Number.isFinite(renderer.diagnosticUntil)&&Number(renderer.diagnosticUntil)>Date.now())return reply('disabled',404);
  // One operator prefill at a time across instances; never hold a database
  // transaction open during a provider call.
  const client=await config.database.connect();
  let locked=false;
  try{
    const lock=await client.query<{locked:boolean}>('select pg_try_advisory_lock(1467217741) as locked');
    locked=lock.rows[0]?.locked===true;
    if(!locked)return reply('busy',409);
    const snapshots=await loadAgentXPilotSources(config.database);
    const source=resolveApprovedAgentXSession('introduction',snapshots.sources);
    const store=preparedIntroductionStore(config.database);
    const budget=createLiveStoneBudget(config.database);
    const operation={source,splitChunks:splitVoiceChunks,
      listHashes:()=>store.listHashes(source.scriptVersion),authorize,
      reserve:(text:string)=>budget.reserve({actorId,revision:0,handle:'prepared-introduction-operator'}, {turnId:'prepared-introduction',index:0,inputCharacters:text.length}),
      render:(text:string)=>renderer.render(text)};
    if(diagnostic){
      const result=await diagnoseNextIntroductionClip({...operation,readEvidence:()=>evidence});
      // Fixed diagnostic status only. Never log authored or transcribed text or audio.
      console.info('SAI_PREPARED_INTRO_DIAGNOSTIC',result.kind);
      return Response.json(result,{headers:{'cache-control':'no-store'}});
    }
    const result=await prepareNextIntroductionClip({...operation,store:row=>store.write(row)});
    console.info('SAI_PREPARED_INTRO',JSON.stringify(result));
    return Response.json(result,{headers:{'cache-control':'no-store'}});
  }catch{return reply('unavailable',503);}
  finally{
    // Destroy the dedicated client if unlock fails so the lock cannot leak.
    if(locked){try{await client.query('select pg_advisory_unlock(1467217741)');client.release();}catch{client.release(true);}}
    else client.release();
  }
}
