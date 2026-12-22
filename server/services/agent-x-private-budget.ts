import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { createAgentXTextSession } from './agent-x-text-session';
import type { VoiceDependencies } from './agent-x-voice/private-voice-session.mjs';

type GuideBudget=Parameters<typeof createAgentXTextSession>[0]['budget'];
type VoiceBudget=VoiceDependencies['budget'];
type Database=Pick<pg.Pool,'query'>;
type Config={enabled:boolean;deployment:string;voiceProfile:string};
type Lane='guide'|'voice';
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;

// A single shared, durable reservation ceiling for both providers. Each
// accepted request is charged its reviewed maximum, not an estimated actual
// cost. Failed or abandoned requests never restore the reservation balance.
// The private operator must provision upper bounds for the exact provider
// configuration and enforce that binding when composing the runtime.
// This is not a provider invoice or an independently verified tariff.
export function createPrivatePilotBudgets(database:Database,config:Config):{guideBudget:GuideBudget;voiceBudget:VoiceBudget}{
  const enabled=config.enabled===true&&config.deployment==='preview';
  const voiceProfile=config.voiceProfile;
  async function reserve(lane:Lane,profile:string,amount:number,output:number){
    if(!enabled||process.env.VERCEL_ENV==='production'||typeof profile!=='string'||!profile.trim()||
      profile.length>128||!positive(amount)||(lane==='guide'&&(!positive(output)||output>16384)))return null;
    const id=randomUUID();
    try{
      // UPDATE row locking serializes independent workers. The ledger INSERT
      // is in the same statement, so either both writes commit or neither.
      const result=await database.query(
        `with claimed as (
          update rts_agent_x.pilot_budget
          set reserved_microusd=reserved_microusd+
            case when $2='guide' then guide_call_microusd else voice_call_microusd end
          where budget_key='private-pilot' and enabled and expires_at>clock_timestamp()
            and (($2='guide' and guide_model=$3 and guide_max_input_bytes >= $4 and guide_max_output_tokens >= $5)
              or ($2='voice' and voice_profile=$3 and voice_max_characters >= $4))
            and cap_microusd-reserved_microusd >=
              case when $2='guide' then guide_call_microusd else voice_call_microusd end
          returning budget_key,case when $2='guide' then guide_call_microusd else voice_call_microusd end as cost
        )
        insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd)
          select $1::uuid,budget_key,$2,cost from claimed returning id`,
        [id,lane,profile,amount,output]);
      if(result.rowCount!==1)return null;
    }catch{return null;}
    return {
      async settle(result:{kind:string;usage:unknown}){
        const outcome=result.kind==='not_dispatched'?'not_dispatched':
          result.kind==='success'&&result.usage!==null?'success':'unknown';
        // No refund, even on known non-dispatch. Reconciliation is a
        // separate private operator process. Repeated settlement cannot
        // change an already recorded outcome or free budget.
        const recorded=await database.query(
          `update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp()
            where id=$1::uuid and settled_at is null returning id`,[id,outcome]);
        if(recorded.rowCount!==1)throw new Error('Private pilot budget settlement unavailable.');
      }
    };
  }
  return {
    guideBudget:{reserve:input=>reserve('guide',input.model,input.inputBytes,input.maxOutputTokens)},
    voiceBudget:{reserve:(_binding,input)=>reserve('voice',voiceProfile,input.inputCharacters,0)}
  };
}
