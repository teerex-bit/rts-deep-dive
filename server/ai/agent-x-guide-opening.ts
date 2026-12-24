// Draft integration utility, intentionally not connected to a live provider.
// This developer event marks an application action, not a participant quote.
import { savedContextPrefix } from './agent-x-guide';
type Turn={role:'developer'|'user'|'assistant';content:string};
export type GuideRequest={model:string;store:false;max_output_tokens:number;input:Turn[]};
export function appendAuthoredOpening(request:GuideRequest, mode:'begin'|'welcome-back-and-restart'='begin'):GuideRequest {
 if(!request.input.length||request.input.some(t=>t.role!=='developer'&&!(t.role==='user'&&t.content.startsWith(savedContextPrefix+'\n'))))throw new Error('An opening requires an empty participant conversation.');
 const greeting=mode==='welcome-back-and-restart'
  ? 'The application will deliver the words Welcome back before your authored opening. Do not reintroduce yourself or repeat the welcome; restart the active unfinished session at its authored beginning, retaining relevant saved context and participant agency.'
  : 'Before the first authored opening introduce yourself as SAI, a live AI guide thoroughly prepared in the fixed human-authored RTS curriculum; explicitly say you do not write or change that curriculum and invite the participant to speak up at any time, for example by saying Hold on or Pause.';
 return {...request,input:[...request.input,{role:'developer',content:'The participant has opened this private guided session. Begin the active authored session now using its supplied opening mode. Do not invent anything the participant has said, disclosed, believed, felt, or done. '+greeting+' Then deliver the actual authored opening and guide naturally to its next conversational boundary. Keep guide notes and structural labels silent.'}]};
}
type ProviderResult = {kind:'success';text:string}|{kind:'unavailable'|'provider_error'|'incomplete'|'refusal'|'timeout'|'budget_blocked'|'accounting_error'|'context_limit'|'restart_required'|'authentication_required'};
type GateDeps={
 // Existing engine must retain its shared busy lock, verify actor and revision
 // before/after the call and reserve/settle budget. appendGuide is local memory only.
 verifyActive:()=>Promise<void>;
 execute:()=>Promise<ProviderResult>;
 appendGuide:(text:string)=>void;
 close:()=>void;
};
/** Proposed opening-state helper; no provider secrets, no fake user text. */
export function createGuideOpeningGate(deps:GateDeps) {
 let opening:string|null=null,busy=false,closed=false,uncertain=false;
 return {
  isOpened(){return !closed&&opening!==null;},
  async begin():Promise<ProviderResult|{kind:'busy'}>{
   if(closed||uncertain)return {kind:'restart_required'};
   if(busy)return {kind:'busy'};
   busy=true;
   try{
    await deps.verifyActive();
    // Idempotent replay only while same live session is owner/revision verified.
    if(opening!==null)return {kind:'success',text:opening};
    const result=await deps.execute();
    if(result.kind==='accounting_error'){closed=true;deps.close();return result;}
    if(result.kind==='restart_required'||result.kind==='authentication_required'){closed=true;deps.close();return result;}
    if(result.kind==='timeout'||result.kind==='provider_error'){uncertain=true;deps.close();return {kind:'restart_required'};}
    if(result.kind!=='success')return result;
    // A changed actor/checkpoint must never see the response or append it.
    await deps.verifyActive();
    if(!result.text.trim()){uncertain=true;deps.close();return {kind:'restart_required'};}
    deps.appendGuide(result.text);opening=result.text;return result;
   }catch{closed=true;deps.close();return {kind:'restart_required'};}
   finally{busy=false;}
  },
  close(){closed=true;opening=null;deps.close();},
 };
}

