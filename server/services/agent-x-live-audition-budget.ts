import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { LIVE_RESERVATION_MICROUSD } from './agent-x-live-audition.mjs';

// One bounded 120-second audio-only GPT-Live trial, including conservative
// startup/close margin. Reuse the existing private ceiling and voice ledger;
// never reset or refund the remaining allowance. Backend model calls are not
// enabled on this audition. $0.20 covers four active minutes at $0.05/minute.
export async function reserveLiveAudition(database:Pick<pg.Pool,'query'>){
  if(process.env.VERCEL_ENV!=='preview'||process.env.RTS_AGENT_X_GPT_LIVE_ENABLED!=='1')return null;
  const id=randomUUID();
  try{
    const r=await database.query(
      "with claimed as (update rts_agent_x.pilot_budget set reserved_microusd=reserved_microusd+$2 where budget_key='private-pilot' and enabled and expires_at>clock_timestamp() and cap_microusd-reserved_microusd >= $2 returning budget_key) insert into rts_agent_x.pilot_budget_reservations(id,budget_key,lane,reserved_microusd) select $1::uuid,budget_key,'voice',$2 from claimed returning id",
      [id,LIVE_RESERVATION_MICROUSD]);
    if(r.rowCount!==1)return null;
  }catch{return null;}
  return {async settle(result:{kind:string;usage:unknown}){
    const outcome=result.kind==='not_dispatched'?'not_dispatched':result.kind==='success'&&result.usage!==null?'success':'unknown';
    const r=await database.query("update rts_agent_x.pilot_budget_reservations set outcome=$2,settled_at=clock_timestamp() where id=$1::uuid and settled_at is null returning id",[id,outcome]);
    if(r.rowCount!==1)throw Error('Live reservation settlement unavailable');
  }};
}
