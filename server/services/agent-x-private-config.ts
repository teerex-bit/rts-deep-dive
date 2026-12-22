import pg from 'pg';
import { X509Certificate } from 'node:crypto';
import { requireActor } from '../auth/require-actor';
import { agentXCheckpointRepository } from '../data/agent-x-checkpoint-repository';
import { createPrivatePilotBudgets } from './agent-x-private-budget';
import { loadAgentXPilotSources } from '../ai/agent-x-vault-sources';
import { createPrivateRenderer } from '../ai/agent-x-private-renderer';

const privateRef='lceftebcoodtjvswxmfs';
let pool:pg.Pool|undefined;
let rootCertificate:Promise<string>|undefined;
function supabaseRoot(){
  rootCertificate??=(async()=>{
    // Official vendor download linked by the Supabase database connection docs.
    const response=await fetch('https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('Supabase CA unavailable');
    const pem=await response.text();
    if(pem.length>8192)throw new Error('Unexpected Supabase CA');
    const certificate=new X509Certificate(pem);
    if(!certificate.ca||certificate.fingerprint256!=='80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA')throw new Error('Unexpected Supabase CA');
    return pem;
  })().catch(error=>{rootCertificate=undefined;throw error;});
  return rootCertificate;
}
export async function privatePilotConfig(){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_PRIVATE_PILOT_ENABLED!=='1'||process.env.RTS_AGENT_X_VAULT_ENABLED!=='1'||process.env.RTS_AGENT_X_LIVE_MODEL_ENABLED!=='1')return null;
  try{
    const url=new URL(process.env.RTS_AGENT_X_PILOT_DATABASE_URL??'');
    const authUrl=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'');
    if(url.protocol!=='postgresql:'||url.hostname!=='aws-0-ca-central-1.pooler.supabase.com'||url.port!=='5432'||url.username!=='rts_agent_x_pilot.'+privateRef||!url.password||authUrl.hostname!==privateRef+'.supabase.co')return null;
    const origin=new URL(process.env.RTS_AGENT_X_PRIVATE_ORIGIN??'');
    if(origin.protocol!=='https:'||origin.origin!==process.env.RTS_AGENT_X_PRIVATE_ORIGIN)return null;
    const email=process.env.RTS_AGENT_X_PRIVATE_EMAIL?.trim().toLowerCase();
    const apiKey=process.env.OPENAI_API_KEY;
    const model=process.env.RTS_AGENT_X_PRIVATE_MODEL;
    const maxOutputTokens=Number(process.env.RTS_AGENT_X_PRIVATE_MAX_OUTPUT_TOKENS);
    const voiceProfile=process.env.RTS_AGENT_X_PRIVATE_VOICE_PROFILE;
    if(!email||!apiKey||model!=='gpt-5.2'||maxOutputTokens!==4096||voiceProfile!=='gpt-4o-mini-tts:cedar:verified-v1'){console.warn('SAI config: required runtime flags or provider missing');return null;}
    if(!pool){const ca=await supabaseRoot();url.searchParams.delete('sslmode');pool??=new pg.Pool({connectionString:url.toString(),ssl:{ca,rejectUnauthorized:true,servername:url.hostname},max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});}
    const database=pool;
    const budgets=createPrivatePilotBudgets(database,{enabled:true,deployment:'preview',voiceProfile});
    return {database,repository:agentXCheckpointRepository(database),model,maxOutputTokens,apiKey,email,trustedOrigin:origin.origin,...budgets,renderer:createPrivateRenderer(apiKey)};
  }catch{console.warn('SAI config: invalid runtime fields');return null;}
}
export type PrivatePilotConfig=NonNullable<Awaited<ReturnType<typeof privatePilotConfig>>>;
export async function verifiedPrivateActor(config:PrivatePilotConfig){
  try{
    const actor=await requireActor();
    if(actor.email?.toLowerCase()!==config.email)return null;
    const confirmed=await config.database.query('select id from rts_agent_x.pilot_confirmed_accounts where id=$1 and lower(email)=$2',[actor.id,config.email]);
    return confirmed.rowCount===1?actor.id:null;
  }catch{return null;}
}

export async function privatePilotReady(config:PrivatePilotConfig){
  let stage='database connection';
  try{
    await config.database.query('select 1');
    stage='protected source validation';
    await loadAgentXPilotSources(config.database);
    stage='budget policy';
    const policy=await config.database.query("select 1 from rts_agent_x.pilot_budget where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and reserved_microusd<cap_microusd");
    return policy.rowCount===1;
  }catch(error){const code=(error as {code?:unknown})?.code;console.warn('SAI readiness:',stage,typeof code==='string'&&/^[A-Z0-9_]{2,32}$/.test(code)?code:'failed');return false;}
}
