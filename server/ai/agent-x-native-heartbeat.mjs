// A bounded callback on each independent incoming heartbeat, not a self-call.
export const HEARTBEAT_GRACE_MS=100000;
export function guardCheckDelay(deadline,now){return Math.max(0,Math.min(HEARTBEAT_GRACE_MS+5000,deadline-now+1000));}
export function guardShouldClose({deadline,heartbeat,now,closed=false,complete=false}){return !closed&&!complete&&(now>=deadline||now-heartbeat>=HEARTBEAT_GRACE_MS);}
