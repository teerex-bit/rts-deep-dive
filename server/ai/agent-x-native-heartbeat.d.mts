export const HEARTBEAT_GRACE_MS:number;
export function guardCheckDelay(deadline:number,now:number):number;
export function guardShouldClose(input:{deadline:number;heartbeat:number;now:number;closed?:boolean;complete?:boolean}):boolean;
