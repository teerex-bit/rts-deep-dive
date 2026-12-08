import { NextResponse } from 'next/server';
import pg from 'pg';
import { generateWebsiteReply } from '../../../../server/ai/website-agent-engine';
import { requireActor, AuthenticationRequiredError } from '../../../../server/auth/require-actor';
import { isSameOriginRequest } from '../../../../server/http/same-origin';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=60;
const headers={'cache-control':'no-store'};
const VERSION='0.7';
type Turn={role:'user'|'assistant';content:string};
function validTurns(input:unknown):input is Turn[]{
 return Array.isArray(input)&&input.length>=1&&input.length<=19&&input.length%2===1&&input.every((t,i)=>t&&t.role===(i%2===0?'user':'assistant')&&typeof t.content==='string'&&t.content.trim().length>0&&t.content.length<=6000)&&input.reduce((n,t)=>n+t.content.length,0)<=24000;
}
let pool:pg.Pool|undefined;
function db(){const connectionString=process.env.RTS_DATABASE_URL??process.env.DATABASE_URL;if(!connectionString)throw new Error('database_unavailable');return pool??=new pg.Pool({connectionString,max:2,connectionTimeoutMillis:5000});}
function reply(body:object,status=200){return NextResponse.json(body,{status,headers});}
export async function POST(request:Request){
 if(process.env.VERCEL_ENV!=='preview')return reply({error:'preview_only'},404);
 try{
 const actor=await requireActor();
 if(!isSameOriginRequest(request))return reply({error:'forbidden'},403);
 const key=process.env.OPENAI_API_KEY;if(!key)return reply({error:'provider_unavailable'},503);
 const raw=await request.text();if(raw.length>30000)return reply({error:'conversation_too_long'},400);
 let body:{turns?:unknown};try{body=JSON.parse(raw);}catch{return reply({error:'invalid_request'},400);}
 if(!body||!validTurns(body.turns))return reply({error:'invalid_conversation'},400);
 const reserved=await db().query<{instructions:string;remaining:number}>('update rts_website_agent_review.baseline set used_calls=used_calls+1 where version=$1 and reviewer_id=$2 and used_calls<call_limit returning instructions, call_limit-used_calls as remaining',[VERSION,actor.id]);
 const baseline=reserved.rows[0];if(!baseline)return reply({error:'reviewer_not_authorized_or_test_limit_reached'},403);
 const result=await generateWebsiteReply(baseline,body.turns,key);
 return reply(result.body,result.status);
 }catch(e){if(e instanceof AuthenticationRequiredError)return reply({error:'sign_in_required'},401);return reply({error:'review_unavailable'},503);}
}
