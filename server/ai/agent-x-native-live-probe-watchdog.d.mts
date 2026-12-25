export const PROBE_DURATION_MS:number;
export const PROBE_GUARD_MS:number;
export const PROBE_STEP_MS:number;
export type ProbeClaim={sessionId:string;actorId:string;startedAt:number;deadline:number;recordingId?:string};
export function makeProbeClaim(claim:ProbeClaim,secret:string):string;
export function readProbeClaim(token:unknown,secret:string,now?:number):ProbeClaim|null;
export function runProbeGuard(claim:ProbeClaim,deps:{wait:(ms:number)=>Promise<unknown>;continueGuard:()=>Promise<boolean>;close:(sessionId:string)=>Promise<unknown>;now?:()=>number;report?:(status:string)=>void}):Promise<void>;
