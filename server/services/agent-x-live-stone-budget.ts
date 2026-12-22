import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { VoiceDependencies } from './agent-x-voice/private-voice-session.mjs';

// Reserve a conservative $0.10 before each bounded 35-second Live render
// plus its independent transcription check. Use the existing private ceiling;
// no reset or refund, even on an uncertain provider outcome.
export function createLiveStoneBudget(database:Pick<pg.Pool,'query'>):VoiceDependencies['budget']{
  return {async reserve(_binding,input){
    if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1'||!Number.isSafeInteger(input.inputCharacters)||input.inputCharacters<1||input.inputCharacters>300)return null;
    const id=randomUUID();
    try{
      const r=await database.query(
        "with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+$2 where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd >= $2 returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',$2 from claimed returning id",
        [id,100000]);
      if(r.rowCount!==1)return null;
    }catch{return null;}
    return {async settle(result){
      const outcome=result.kind==='not_dispatched'?'not_dispatched':result.kind==='success'&&result.usage!==null?'success':'unknown';
      const r=await database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null returning id",[id,outcome]);
      if(r.rowCount!==1)throw new Error('Private candidate accounting unavailable.');
    }};
  }};
}
