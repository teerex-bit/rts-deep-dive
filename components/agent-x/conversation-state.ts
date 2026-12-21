// Pure, ephemeral participant screen state. Never persist handle, drafts or messages.
export type SessionKey = 'introduction'|'awaken'|'see-yourself'|'see-god'|'become-first'|'become-second'|'join';
export type Opening = {kind:'ready'; handle:string; mode:'begin'|'welcome-back-and-restart'; sessionKey:SessionKey}
 | {kind:'practice_pending'; unlockAt:string|null}
 | {kind:'complete'|'conflict'|'disabled'|'consent_required'|'authentication_required'|'unavailable'|'busy'|'capacity'};
export type SendResult = {kind:'success'; text:string} | {kind:'invalid_message'|'restart_required'|'authentication_required'|'busy'|'accounting_error'|'budget_blocked'|'context_limit'|'unavailable'|'provider_error'|'incomplete'|'refusal'|'timeout'};
export type BeginResult = {kind:'success';text:string}|{kind:'authentication_required'|'restart_required'|'busy'|'accounting_error'|'budget_blocked'|'context_limit'|'unavailable'|'provider_error'|'incomplete'|'refusal'|'timeout'};
export type PauseResult = {kind:'paused'|'conflict'|'restart_required'|'authentication_required'|'busy'};
export interface ParticipantTransport {
  open(consent:true): Promise<Opening>;
  begin(handle:string): Promise<BeginResult>;
  send(handle:string,message:string): Promise<SendResult>;
  pause(handle:string): Promise<PauseResult>;
}
type Message = { role:'participant'|'guide'; text:string };
export type ConversationState = {
  phase:'consent'|'active'|'paused'|'practice'|'complete'|'reauth'|'restart';
  session: Extract<Opening,{kind:'ready'}>|null;
  messages:Message[];
  guideStarted:boolean;
  draft:string;
  error:string|null;
  notice:string|null;
  pending:'open'|'begin'|'send'|'pause'|null;
};
export const initialConversationState:ConversationState = {phase:'consent',session:null,messages:[],guideStarted:false,draft:'',error:null,notice:null,pending:null};
export type Action =
  | {type:'edit'; text:string}
  | {type:'request'; operation:NonNullable<ConversationState['pending']>}
  | {type:'open'; result:Opening}
  | {type:'begun';result:BeginResult}
  | {type:'sent'; result:SendResult; text:string}
  | {type:'paused'; result:PauseResult}
  | {type:'network-error'};
const reset = (phase:ConversationState['phase'],notice:string|null=null,error:string|null=null):ConversationState =>
  ({...initialConversationState,phase,notice,error});
const restart = () => reset('restart', 'Your live session is no longer available. Return to the beginning of the unfinished session to continue.');
const reauth = () => reset('reauth', 'Please sign in again to continue.');
function openingMessage(result:Exclude<Opening,{kind:'ready'|'practice_pending'|'complete'|'authentication_required'}>):string {
  switch(result.kind){
    case 'disabled': return 'The private guide is not available here.';
    case 'consent_required': return 'Please confirm that you want to begin this private conversation.';
    case 'capacity': return 'The guide is currently at capacity. Please try again later.';
    case 'busy': return 'Your previous request is still being processed.';
    case 'conflict': return 'Your session changed. Please try opening it again.';
    default: return 'The guide is unavailable. Please try again later.';
  }
}
function sendError(result:Exclude<SendResult,{kind:'success'}>):string {
  switch(result.kind){
    case 'invalid_message': return 'Enter a message of 12,000 characters or fewer.';
    case 'busy': return 'Your previous request is still being processed.';
    case 'budget_blocked': return 'The private guide is temporarily unavailable. Your message was not submitted.';
    case 'context_limit': return 'This live conversation has reached its limit. Your message was not submitted.';
    case 'timeout': return 'The guide took too long to respond. Your message is still here.';
    default: return 'The guide could not respond. Your message is still here.';
  }
}
export function conversationReducer(state:ConversationState,action:Action):ConversationState {
 switch(action.type){
  case 'edit':return state.phase==='active'&&state.guideStarted&&!state.pending?{...state,draft:action.text,error:null}:state;
  case 'request':
    if(state.pending) return state;
    if(action.operation==='open' && !['consent','paused','restart','practice'].includes(state.phase))return state;
    if(action.operation!=='open' && state.phase!=='active')return state;
    if(action.operation==='begin' && state.guideStarted)return state;
    if(action.operation==='send' && !state.guideStarted)return state;
    return {...state,pending:action.operation,error:null};
  case 'network-error':
    // An ambiguous mutation may have reached the server. Do not allow a
    // blind resend or announce a saved pause; reopen explicitly.
    if(state.pending==='begin'||state.pending==='send'||state.pending==='pause')return reset('restart',null,'The connection was interrupted, and your last request was not confirmed. Return to your unfinished session to continue. Nothing will be resent automatically.');
    return {...state,pending:null,error:'The connection was interrupted. Your request was not confirmed.'};
  case 'open':{
    if(state.pending!=='open')return state;
    const r=action.result;
    switch(r.kind){
      case 'ready':return {...reset('active'),session:r,notice:r.mode==='welcome-back-and-restart'?'Welcome back. We will begin this unfinished session again.':null};
      case 'practice_pending':return reset('practice',r.unlockAt?'Your current practice period is still underway. You can return when it ends.':'Continue with the practice you were given before beginning the next session.');
      case 'complete':return reset('complete','You have completed the guided sessions.');
      case 'authentication_required':return reauth();
      default:return {...state,pending:null,error:openingMessage(r)};
    }
  }
  case 'begun':{
    if(state.pending!=='begin')return state;
    const r=action.result;
    if(r.kind==='authentication_required')return reauth();
    if(r.kind==='restart_required'||r.kind==='accounting_error')return restart();
    if(r.kind!=='success')return {...state,pending:null,error:'The guide could not begin. You may try again or pause the session.'};
    return {...state,pending:null,error:null,guideStarted:true,messages:[{role:'guide',text:r.text}]};
  }
  case 'sent':{
    if(state.pending!=='send')return state;
    const r=action.result;
    if(r.kind==='authentication_required')return reauth();
    if(r.kind==='restart_required'||r.kind==='accounting_error')return restart();
    if(r.kind!=='success')return {...state,pending:null,error:sendError(r)};
    return {...state,pending:null,error:null,draft:'',messages:[...state.messages,{role:'participant',text:action.text},{role:'guide',text:r.text}]};
  }
  case 'paused':{
    if(state.pending!=='pause')return state;
    const r=action.result;
    if(r.kind==='authentication_required')return reauth();
    if(r.kind==='restart_required'||r.kind==='conflict')return restart();
    if(r.kind==='busy')return {...state,pending:null,error:'Wait for your current request to finish before pausing.'};
    return reset('paused','Your session was paused. When you return, we will restart this unfinished session from its beginning.');
  }
 }
}
