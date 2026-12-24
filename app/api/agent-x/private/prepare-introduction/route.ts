import {privatePilotConfig,verifiedPrivateActor} from '../../../../../server/services/agent-x-private-config';
import {requireActor} from '../../../../../server/auth/require-actor';
import {loadAgentXPilotSources} from '../../../../../server/ai/agent-x-vault-sources';
import {resolveApprovedAgentXSession} from '../../../../../server/ai/agent-x-approved-source';
import {configuredLiveGuideVoice} from '../../../../../server/services/agent-x-live-stone.mjs';
import {createLiveStoneRenderer} from '../../../../../server/ai/agent-x-live-stone-renderer';
import {createLiveStoneBudget} from '../../../../../server/services/agent-x-live-stone-budget';
import {preparedIntroductionStore} from '../../../../../server/services/agent-x-prepared-introduction';
import {prepareNextIntroductionClip,diagnoseNextIntroductionClip,preparedIntroductionCatalog,type FixedVerificationEvidence} from '../../../../../server/services/agent-x-voice/prepared-introduction.mjs';
import {splitVoiceChunks} from '../../../../../server/services/agent-x-voice-chunks';
import {probePersistentLive} from '../../../../../server/services/agent-x-live-persistent-probe.mjs';
import {connectLiveProvider} from '../../../../../server/services/agent-x-live-provider.mjs';
import {sameSpokenWords} from '../../../../../server/ai/agent-x-private-renderer';
import {requestPrivateTranscription} from '../../../../../server/ai/agent-x-transcription-provider';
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
  const persistent=new URL(request.url).searchParams.get('persistent')==='1';
  if(persistent&&diagnostic)return reply('unavailable',400);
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
    if(persistent){
      // The experiment is isolated to two approved fixed passages. No live
      // participant identity, dialogue, formation data, or cache writes.
      const catalog=preparedIntroductionCatalog(source,splitVoiceChunks);
      const second=catalog.slice(1).find(p=>p.text.length>=45&&p.text.length<=100);
      if(!catalog[0]||!second)return reply('unavailable',503);
      const texts=[catalog[0].text,second.text];
      const reservations:NonNullable<Awaited<ReturnType<typeof operation.reserve>>>[]=[];
      let dispatched=false,completed=false,accountingFailed=false;
      let result:Record<string,unknown>={kind:'unavailable'};
      try{
        for(let index=0;index<texts.length;index++){
          const reservation=await budget.reserve({actorId,revision:0,handle:'persistent-live-proof'}, {turnId:'persistent-live-proof',index,inputCharacters:texts[index].length});
          if(!reservation){result={kind:'budget_blocked'};break;}
          reservations.push(reservation);
        }
        if(reservations.length===2){
          if(!await authorize())result={kind:'authentication_required'};
          else{
            dispatched=true;
            const proof=await probePersistentLive(texts,{voice:'vesper',connect:()=>connectLiveProvider(config.apiKey),match:sameSpokenWords});
            const form=new FormData();
            form.append('model','gpt-transcribe');form.append('response_format','json');
            form.append('prompt','Vocabulary includes SAI (pronounced sigh), RTS, Reforming the Soul, and AI. Transcribe every spoken word faithfully.');
            form.append('file',new Blob([new Uint8Array(proof.bytes).buffer],{type:'audio/wav'}),'probe.wav');
            const verify=await requestPrivateTranscription(fetch,config.apiKey,form,AbortSignal.timeout(20000));
            if(!verify.ok)result={kind:'verification_unavailable'};
            else{
              const heard=await verify.json() as {text?:unknown};
              if(typeof heard.text!=='string'||heard.text.length>3000)result={kind:'verification_unavailable'};
              else if(!await authorize())result={kind:'authentication_required'};
              else{
                const verified=sameSpokenWords(texts.join(' '),heard.text);
                completed=verified;
                result={kind:'persistent_probe',connectionCount:1,passages:proof.passages,connectionMs:proof.connectToSessionMs,boundaryGapMs:proof.boundaryGapMs,independentTranscript:heard.text,verified,audioBase64:Buffer.from(proof.bytes).toString('base64')};
              }
            }
          }
        }
      }catch{result={kind:'voice_unavailable'};}
      finally{
        for(const reservation of reservations){
          try{await reservation.settle({kind:!dispatched?'not_dispatched':completed?'success':'provider_error',usage:completed?{probe:1}:null});}
          catch{accountingFailed=true;}
        }
      }
      if(accountingFailed)return reply('accounting_error',503);
      if(!await authorize())return reply('authentication_required',401);
      console.info('SAI_PERSISTENT_LIVE_PROBE',result.kind);
      return Response.json(result,{headers:{'cache-control':'no-store'}});
    }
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
