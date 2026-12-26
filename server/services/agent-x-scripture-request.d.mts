type Reference={kind:'reference';book:string;chapter:number;first:number;last:number};
type Request={input:string;guide:string;prior:string;delegationId:string|null};
export const SCRIPTURE_SCOPE_INSTRUCTION:string;
export function resolveScriptureRequest(input:unknown,guide?:unknown,prior?:unknown):Reference|{kind:'invalid'|'outside'|'clarify'|'unsupported_translation'};
export function validDelegationId(id:unknown):id is string;
export function createScriptureObserver(options:{send:(request:Request)=>void;active?:()=>boolean}):{reset:()=>void;observe:(event:object)=>void};
