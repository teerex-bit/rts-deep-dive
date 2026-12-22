import { privatePilotConfig, verifiedPrivateActor } from '../../../../../server/services/agent-x-private-config';
import { createPrivateTranscriber } from '../../../../../server/services/agent-x-private-transcription';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const fail=(status:number)=>new Response(null,{status,headers:{'cache-control':'no-store'}});
export async function POST(request:Request){
  const config=await privatePilotConfig();
  if(!config)return fail(404);
  if(new URL(request.url).origin!==config.trustedOrigin||request.headers.get('origin')!==config.trustedOrigin||request.headers.get('sec-fetch-site')==='cross-site')return fail(403);
  const actor=await verifiedPrivateActor(config);
  if(!actor)return fail(401);
  if(request.headers.get('content-type')!=='audio/wav')return fail(415);
  const reader=request.body?.getReader();if(!reader)return fail(400);
  const parts:Uint8Array[]=[];let size=0;
  try{
    for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>524288){await reader.cancel();return fail(413);}parts.push(next.value);}
  }catch{return fail(400);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  const transcribe=createPrivateTranscriber({enabled:true,deployment:'preview',model:'gpt-transcribe',apiKey:config.apiKey,authorize:async()=>await verifiedPrivateActor(config)===actor,budget:config.transcriptionBudget});
  const result=await transcribe(bytes,request.signal);
  if(result.kind!=='ready')return fail(result.kind==='budget_blocked'?429:result.kind==='authentication_required'?401:422);
  return Response.json({text:result.text},{headers:{'cache-control':'no-store'}});
}
