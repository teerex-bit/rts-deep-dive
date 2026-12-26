import pg from 'pg';
import { privatePilotPoolOptions } from '../data/private-pilot-tls';
import { requireActor } from '../auth/require-actor';
import { saiHistoryRepository } from '../data/history-repository';
import { agentXCheckpointRepository } from '../data/agent-x-checkpoint-repository';
import { createPrivatePilotBudgets } from './agent-x-private-budget';
import { loadAgentXPilotSources } from '../ai/agent-x-vault-sources';
import { createPrivateRenderer } from '../ai/agent-x-private-renderer';

const privateRef='lceftebcoodtjvswxmfs';
let pool:pg.Pool|undefined;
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
    pool??=new pg.Pool({...privatePilotPoolOptions(url.toString()),max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});
    const database=pool;
    const budgets=createPrivatePilotBudgets(database,{enabled:true,deployment:'preview',voiceProfile});
    return {database,participantHistory:saiHistoryRepository(database),repository:agentXCheckpointRepository(database),model,maxOutputTokens,apiKey,email,trustedOrigin:origin.origin,...budgets,renderer:createPrivateRenderer(apiKey)};
  }catch{console.warn('SAI config: invalid runtime fields');return null;}
}
export type PrivatePilotConfig=NonNullable<Awaited<ReturnType<typeof privatePilotConfig>>>;
export async function verifiedPrivateActor(config:PrivatePilotConfig){
  try{
    const actor=await requireActor();
    const email=actor.email?.trim().toLowerCase();
    if(!email)return null;
    const confirmed=await config.database.query('select id from rts_agent_x.pilot_confirmed_accounts where id=$1 and lower(email)=$2',[actor.id,email]);
    return confirmed.rowCount===1?actor.id:null;
  }catch{return null;}
}

export async function privatePilotPolicyEnabled(config:PrivatePilotConfig){
  try{
    const policy=await config.database.query("select 1 from rts_agent_x.pilot_budget where budget_key='private-pilot' and enabled and expires_at>clock_timestamp()");
    return policy.rowCount===1;
  }catch{return false;}
}

export async function privatePilotReady(config:PrivatePilotConfig){
  let stage='database connection';
  try{
    await config.database.query('select 1');
    stage='protected source validation';
    await loadAgentXPilotSources(config.database);
    stage='budget policy';
    return privatePilotPolicyEnabled(config);
  }catch(error){const code=(error as {code?:unknown})?.code;console.warn('SAI readiness:',stage,typeof code==='string'&&/^[A-Z0-9_]{2,32}$/.test(code)?code:'failed');return false;}
}
