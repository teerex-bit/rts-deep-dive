import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { loadAgentXPilotSources } from '../../../../../server/ai/agent-x-vault-sources';
import { resolveApprovedAgentXSession } from '../../../../../server/ai/agent-x-approved-source';
import { buildAgentXGuideRequest, openAiAgentXGuideProvider, readGuideGovernance } from '../../../../../server/ai/agent-x-guide';
import { appendAuthoredOpening } from '../../../../../server/ai/agent-x-guide-opening';
import { splitVoiceChunks } from '../../../../../server/services/agent-x-voice-chunks';
import { createLiveStoneRenderer } from '../../../../../server/ai/agent-x-live-stone-renderer';
import { createLiveStoneBudget } from '../../../../../server/services/agent-x-live-stone-budget';
import { diagnosticDeadline, firstAwakenBlock } from '../../../../../server/services/stone-awaken-recording.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const failure=(kind:string,status=400)=>response({kind},status);
const validText=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=20000;
function signature(key:string,actor:string,until:number,text:string){
  const derived=createHmac('sha256',key).update('rts-awaken-recording-diagnostic-v1').digest();
  return createHmac('sha256',derived).update(JSON.stringify([actor,until,createHash('sha256').update(text).digest('hex')])).digest('hex');
}
function matches(expected:string,provided:unknown){return typeof provided==='string'&&/^[\da-f]{64}$/.test(provided)&&timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(provided,'hex'));}
// A recording-only experiment, not a participant session or a checkpoint writer.
// Each guide turn and voice clip receives its own bounded request and reservation;
// the former five-minute persistent socket cannot terminate the whole recording.
export async function POST(request:Request){
  const until=diagnosticDeadline();if(!until||until-Date.now()<120000)return failure('diagnostic_expired',404);
  const config=await privatePilotConfig();if(!config)return failure('disabled',404);
  if(new URL(request.url).origin!==config.trustedOrigin||request.headers.get('origin')!==config.trustedOrigin||request.headers.get('sec-fetch-site')==='cross-site')return failure('forbidden',403);
  const actor=await verifiedPrivateActor(config);if(!actor)return failure('authentication_required',401);
  let input:Record<string,unknown>;
  try{const raw=await request.text();if(raw.length>45000)return failure('input_too_large',413);input=JSON.parse(raw);if(!input||typeof input!=='object'||Array.isArray(input))return failure('invalid_input');}catch{return failure('invalid_input');}
  try{
    if(input.action==='guide'){
      const previous=input.previous, participant=input.participant;
      let history:{role:'assistant';content:string}[]=[];
      if(previous!==undefined||participant!==undefined){
        if(!previous||typeof previous!=='object'||!validText(participant)||participant.length>2000)return failure('invalid_input');
        const prior=previous as Record<string,unknown>;
        if(!validText(prior.text)||!matches(signature(config.apiKey,actor,until,prior.text),prior.token))return failure('invalid_turn',403);
        history=[{role:'assistant',content:prior.text}];
      }
      const snapshots=await loadAgentXPilotSources(config.database);
      const full=resolveApprovedAgentXSession('awaken',snapshots.sources);
      const source={...full,paragraphs:firstAwakenBlock(full.paragraphs)};
      const base=buildAgentXGuideRequest({source,mode:'begin',governance:readGuideGovernance(snapshots.governance),model:config.model,maxOutputTokens:config.maxOutputTokens,history,participantText:typeof participant==='string'?participant:undefined});
      const payload=history.length?base:appendAuthoredOpening(base);
      // Keep this diagnostic within the first actual authored check-in; do not simulate passage of time.
      payload.input.splice(payload.input.findIndex(t=>t.role!=='developer')<0?payload.input.length:payload.input.findIndex(t=>t.role!=='developer'),0,{role:'developer',content:history.length?'For this private first-block recording only, answer the test participant naturally in light of the active authored block, then stop; do not advance the curriculum.':'For this private first-block recording only, speak the supplied authored teaching through its first check-in in full, preserving its exact words and all Scripture; then stop so the independent test participant can answer. Do not invent an answer for them.'});
      const reserve=await config.guideBudget.reserve({actorId:actor,model:payload.model,inputBytes:Buffer.byteLength(JSON.stringify(payload)),maxOutputTokens:payload.max_output_tokens});
      if(!reserve)return failure('budget_blocked',429);
      if(await verifiedPrivateActor(config)!==actor||diagnosticDeadline()!==until){await reserve.settle({kind:'unavailable',usage:null});return failure('authentication_required',401);}
      const result=await openAiAgentXGuideProvider({apiKey:config.apiKey,enabled:true}).respond(payload);
      await reserve.settle({kind:result.kind,usage:result.kind==='success'?result.usage:null});
      if(await verifiedPrivateActor(config)!==actor||diagnosticDeadline()!==until)return failure('authentication_required',401);
      if(result.kind!=='success'||!validText(result.text))return failure(result.kind==='success'?'output_too_large':result.kind,502);
      return response({kind:'ready',text:result.text,token:signature(config.apiKey,actor,until,result.text),count:splitVoiceChunks(result.text).length});
    }
    if(input.action==='render'){
      if(!validText(input.text)||!matches(signature(config.apiKey,actor,until,input.text),input.token)||typeof input.index!=='number'||!Number.isSafeInteger(input.index))return failure('invalid_turn',403);
      const chunks=splitVoiceChunks(input.text),index=input.index,chunk=chunks[index];if(!chunk)return failure('invalid_index');
      const budget=createLiveStoneBudget(config.database),turnId=randomUUID();
      const reserve=await budget.reserve({actorId:actor,revision:0,handle:'private-recording-diagnostic'},{turnId,index,inputCharacters:chunk.length});if(!reserve)return failure('budget_blocked',429);
      if(await verifiedPrivateActor(config)!==actor||diagnosticDeadline()!==until){await reserve.settle({kind:'not_dispatched',usage:null});return failure('authentication_required',401);}
      const rendered=await createLiveStoneRenderer(config.apiKey).render(chunk);
      await reserve.settle({kind:rendered.kind,usage:rendered.usage??null});
      if(await verifiedPrivateActor(config)!==actor||diagnosticDeadline()!==until)return failure('authentication_required',401);
      if(rendered.kind!=='success'||rendered.diagnostic!==true||!rendered.bytes.length||rendered.transcript!==chunk)return failure('voice_unavailable',502);
      return response({kind:'audio',index,text:chunk,wav:Buffer.from(rendered.bytes).toString('base64')});
    }
    return failure('invalid_action');
  }catch{console.warn('Private Awaken recording diagnostic failed');return failure('unavailable',502);}
}
