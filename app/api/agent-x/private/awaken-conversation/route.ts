import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { loadAgentXPilotSources } from '../../../../../server/ai/agent-x-vault-sources';
import { resolveApprovedAgentXSession } from '../../../../../server/ai/agent-x-approved-source';
import { buildAgentXGuideRequest, openAiAgentXGuideProvider, readGuideGovernance, type GuideRequest } from '../../../../../server/ai/agent-x-guide';
import { appendAuthoredOpening } from '../../../../../server/ai/agent-x-guide-opening';
import { connectLiveProvider } from '../../../../../server/services/agent-x-live-provider.mjs';
import { blocks, eligible, PARTICIPANT, streamStoneTurn, TEST_UNTIL } from '../../../../../server/services/awaken-conversation.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
type Turn={role:'assistant'|'user';content:string};
type Signed={history:Turn[];token:string};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const sign=(key:string,actor:string,history:Turn[])=>createHmac('sha256',createHmac('sha256',key).update('awaken-full-private-20261223').digest()).update(JSON.stringify([actor,TEST_UNTIL,history])).digest('hex');
const valid=(key:string,actor:string,x:unknown):x is Signed=>{
 if(!x||typeof x!=='object')return false;const s=x as Signed;
 if(!Array.isArray(s.history)||s.history.length>7||!s.history.every((h,i)=>h.role===(i%2?'user':'assistant')&&typeof h.content==='string'&&h.content.length>0&&h.content.length<=6500)||typeof s.token!=='string'||!/^[0-9a-f]{64}$/.test(s.token))return false;
 return timingSafeEqual(Buffer.from(s.token,'hex'),Buffer.from(sign(key,actor,s.history),'hex'));
};
export async function POST(request:Request){
 if(!eligible())return reply({kind:'diagnostic_expired'},404);
 const config=await privatePilotConfig();if(!config)return reply({kind:'disabled'},404);
 if(new URL(request.url).origin!==config.trustedOrigin||request.headers.get('origin')!==config.trustedOrigin||request.headers.get('sec-fetch-site')==='cross-site')return reply({kind:'forbidden'},403);
 const actor=await verifiedPrivateActor(config);if(!actor)return reply({kind:'authentication_required'},401);
 let input:any;try{const raw=await request.text();if(raw.length>45000)return reply({kind:'input_limit'},413);input=JSON.parse(raw)}catch{return reply({kind:'invalid_input'},400)}
 if(!input||typeof input!=='object')return reply({kind:'invalid_input'},400);
 const stillAllowed=async()=>eligible()&&(await verifiedPrivateActor(config))===actor;
 try{
 if(input.action==='turn'){
  let history:Turn[]=[];
  if(input.previous!==undefined){if(!valid(config.apiKey,actor,input.previous))return reply({kind:'invalid_history'},403);history=input.previous.history}
  if(history.length>=7)return reply({kind:'complete'});
  let payload:GuideRequest;
  if(history.length%2===1){
   // Separate independent participant: no RTS curriculum/governance or future teaching in its context.
   payload={model:config.model,store:false,max_output_tokens:512,input:[{role:'developer',content:PARTICIPANT},...history.map(h=>({role:h.role==='assistant'?'user' as const:'assistant' as const,content:h.content})),{role:'developer',content:'It is now your turn as Daniel. Respond to the last guide message, in your own voice, as one brief spoken reply only.'}]};
  }else{
   const saved=await loadAgentXPilotSources(config.database),full=resolveApprovedAgentXSession('awaken',saved.sources),parts=blocks(full.paragraphs),i=history.length/2;
   const source={...full,paragraphs:parts[i]??[]};
   payload=buildAgentXGuideRequest({source,mode:'begin',governance:readGuideGovernance(saved.governance),model:config.model,maxOutputTokens:config.maxOutputTokens,history});
   if(i===0)payload=appendAuthoredOpening(payload);
   const instruction=i===0?'Begin with your approved SAI introduction, then deliver every paragraph of this active authored block verbatim through the check-in. Stop for the participant.':i===1?'Respond naturally to the participant’s actual question or observation, then continue into the supplied active block verbatim through its final reflection question. Stop for the participant.':i===2?'Acknowledge their actual answer and connect the experience to the teaching without pressuring disclosure. Continue with every supplied paragraph verbatim through the final invitation. Preserve the authored 24-hour practice boundary. Stop for the participant.':'Respond to their final question or observation in light of the Awaken conversation. If they are ready, close graciously for the practice break. Never advance into See Clearly or claim that time has passed.';
   // Insert before dialogue, so participant history remains actual user/assistant turns.
   const n=payload.input.findIndex(x=>x.role!=='developer');payload.input.splice(n<0?payload.input.length:n,0,{role:'developer',content:instruction+' This is private recording-only. Keep headings and guide-only material silent. Do not invent participant dialogue. Do not modify the curriculum.'});
  }
  const reserve=await config.guideBudget.reserve({actorId:actor,model:payload.model,inputBytes:Buffer.byteLength(JSON.stringify(payload)),maxOutputTokens:payload.max_output_tokens});if(!reserve)return reply({kind:'budget_blocked'},429);
  if(!await stillAllowed()){await reserve.settle({kind:'unavailable',usage:null});return reply({kind:'authentication_required'},401)}
  const out=await openAiAgentXGuideProvider({apiKey:config.apiKey,enabled:true}).respond(payload);await reserve.settle({kind:out.kind,usage:out.kind==='success'?out.usage:null});
  if(!await stillAllowed())return reply({kind:'authentication_required'},401);
  if(out.kind!=='success'||out.text.length>(history.length%2?300:6500))return reply({kind:out.kind==='success'?'turn_too_long':out.kind},502);
  const turn:Turn={role:history.length%2?'user':'assistant',content:out.text.trim()};if(!turn.content)return reply({kind:'empty_turn'},502);
  history=[...history,turn];return reply({kind:'turn',history,token:sign(config.apiKey,actor,history)});
 }
 if(input.action==='speak'){
  if(!valid(config.apiKey,actor,input.turn)||!input.turn.history.length)return reply({kind:'invalid_turn'},403);
  const turn=input.turn.history.at(-1) as Turn;
  if(turn.role==='user'){
   const reserve=await config.voiceBudget.reserve({actorId:actor,revision:0,handle:'awaken-conversation'},{turnId:randomUUID(),index:0,inputCharacters:turn.content.length});if(!reserve)return reply({kind:'budget_blocked'},429);
   if(!await stillAllowed()){await reserve.settle({kind:'not_dispatched',usage:null});return reply({kind:'authentication_required'},401)}
   let audio:Uint8Array|null=null;
   try{const r=await fetch('https://api.openai.com/v1/audio/speech',{method:'POST',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'cedar',input:turn.content,response_format:'mp3',instructions:'Speak as Daniel, a midwestern American man having a real one-to-one conversation. Engaged, curious, ordinary everyday pace; no narration or embellishment. Speak only the supplied words.'})});if(r.ok)audio=new Uint8Array(await r.arrayBuffer())}catch{}
   await reserve.settle({kind:audio?.length?'success':'provider_error',usage:audio?.length?{inputCharacters:turn.content.length,outputBytes:audio.length}:null});
   if(!audio?.length||!await stillAllowed())return reply({kind:'voice_unavailable'},502);
   return new Response(audio as BodyInit,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store'}});
  }
  // Reserve $1 per full live speech turn, conservatively above the existing 5-minute audio-session bound.
  // Atomic ledger charge, no refund, no extra provider calls or transcription.
  const id=randomUUID(),cost=1000000;
  const claimed=await config.database.query("with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+$2 where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd >= $2 returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',$2 from claimed returning id",[id,cost]);
  if(claimed.rowCount!==1)return reply({kind:'budget_blocked'},429);
  const settle=async(outcome:string)=>{await config.database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null",[id,outcome])};
  if(!await stillAllowed()){await settle('not_dispatched');return reply({kind:'authentication_required'},401)}
  const enc=new TextEncoder(),cancel=new AbortController();
  let authTimer:ReturnType<typeof setInterval>|undefined,settled=false;
  const stream=new ReadableStream<Uint8Array>({start(controller){
   const send=(obj:unknown)=>controller.enqueue(enc.encode(JSON.stringify(obj)+'\n'));
   request.signal.addEventListener('abort',()=>cancel.abort(),{once:true});
   authTimer=setInterval(()=>void stillAllowed().then(allowed=>{if(!allowed)cancel.abort()}).catch(()=>cancel.abort()),15000);
   void streamStoneTurn(turn.content,{connect:()=>connectLiveProvider(config.apiKey),onAudio:pcm=>send({type:'pcm',delta:pcm.toString('base64')}),signal:cancel.signal}).then(async r=>{
    await settle(r.usage?'success':'unknown');settled=true;send({type:'end',bytes:r.bytes});controller.close();
   }).catch(async(error:unknown)=>{const detail=error instanceof Error?error.message:'';const known=['provider_error','provider_closed_early','audio_bound','turn_timeout','close_timeout','input_overflow','invalid_event','unexpected_delegation','socket_error','socket_closed','cancelled','turn_size'];console.warn('Awaken continuous Stone turn stopped:',known.includes(detail)?detail:'other');if(!settled)try{await settle('unknown')}catch{};try{send({type:'error',kind:'voice_unavailable'});controller.close()}catch{}}).finally(()=>clearInterval(authTimer));
  },cancel(){cancel.abort();clearInterval(authTimer)}});
  return new Response(stream,{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Accel-Buffering':'no'}});
 }
 return reply({kind:'invalid_action'},400);
 }catch{console.warn('Private full Awaken diagnostic failed');return reply({kind:'unavailable'},502)}
}
