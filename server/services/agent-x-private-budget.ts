import type pg from 'pg';
import type { createAgentXTextSession } from './agent-x-text-session';
import type { VoiceDependencies } from './agent-x-voice/private-voice-session.mjs';

type GuideBudget=Parameters<typeof createAgentXTextSession>[0]['budget'];
type VoiceBudget=VoiceDependencies['budget'];
type Database=Pick<pg.Pool,'query'>;
type Config={enabled:boolean;deployment:string;voiceProfile:string};
type Lane='guide'|'voice'|'transcription';
export type PrivateTranscriptionBudget = {reserve(input:{model:string;inputBytes:number;durationMs:number}):Promise<{settle(result:{kind:string;usage:unknown}):Promise<void>}|null>};
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;

// Only the private preview operator policy and per-request validation authorize calls.
// OpenAI billing is authoritative; no cumulative reservation counter or ledger mutation.
export function createPrivatePilotBudgets(database:Database,config:Config):{guideBudget:GuideBudget;voiceBudget:VoiceBudget;transcriptionBudget:PrivateTranscriptionBudget}{
  const enabled=config.enabled===true&&config.deployment==='preview';
  const voiceProfile=config.voiceProfile;
  async function reserve(lane:Lane,profile:string,amount:number,output:number){
    if(!enabled||process.env.VERCEL_ENV==='production'||typeof profile!=='string'||!profile.trim()||
      profile.length>128||!positive(amount)||(lane==='guide'&&(!positive(output)||output>16384))||
      (lane==='transcription'&&(amount>524288||!positive(output)||output>20000)))return null;
    try{
      const result=await database.query(
        `select 1 from rts_agent_x.pilot_budget
          where budget_key='private-pilot' and enabled and expires_at>clock_timestamp()
            and (($1='guide' and guide_model=$2 and guide_max_input_bytes >= $3 and guide_max_output_tokens >= $4)
              or ($1='voice' and voice_profile=$2 and voice_max_characters >= $3)
              or ($1='transcription' and transcription_model=$2 and transcription_max_bytes >= $3 and transcription_max_duration_ms >= $4))`,
        [lane,profile,amount,output]);
      if(result.rowCount!==1)return null;
    }catch{return null;}
    return {async settle(_result:{kind:string;usage:unknown}){}};
  }
  return {
    guideBudget:{reserve:input=>reserve('guide',input.model,input.inputBytes,input.maxOutputTokens)},
    voiceBudget:{reserve:(_binding,input)=>reserve('voice',voiceProfile,input.inputCharacters,0)},
    transcriptionBudget:{reserve:input=>reserve('transcription',input.model,input.inputBytes,input.durationMs)}
  };
}
