// Participant response deadline based on the native Live transcript stream.
// Do not count normal participant silence or pause requests; a bare acknowledgement
// is not a completed reply. No new session or curriculum advancement is implied.
export const RESPONSE_TIMEOUT_MS=10000;
export const RECOVERY_MESSAGE="I can't seem to put my hands on that right now. We can continue, and you can ask again later.";
export const RECOVERY_INSTRUCTION="The participant selected Continue lesson after an unanswered request. Briefly acknowledge that the request could not be answered right now; do not promise future retrieval. Immediately resume the same approved current passage at the last reliably located complete sentence or paragraph. Do not restart, skip, finish, advance sessions, or ask another readiness question. Stop and listen if the participant interrupts.";
const acknowledgement=/^(?:(?:sure|okay|ok|yes|yep|all right|right|great|absolutely|mm[ -]?hmm|um|uh|of course)[,.!\s]*)+$/i;
const waiting=/^(?:i(?:'m| am) (?:still here,? )?(?:just )?(?:checking|looking(?: at it)?(?: now)?|thinking)|let me (?:think|check|look)(?: for a second)?|give me (?:a second|a moment)|one moment|just a second|i(?:'ll| will) (?:check|look(?: for| at)?|find|retrieve)(?: [^.!?]+)?)[.!\s]*$/i;
const pause=/\b(?:pause|stop|wait|hold on|give me a (?:second|minute|moment))\b[.!\s]*$/i;
function meaningful(text){const s=text.trim().replace(/^(?:(?:sure|okay|ok|yes|yep|all right|right|great|absolutely|mm[ -]?hmm|um|uh|of course)[,.!\s]+)+/i,'').replace(/^[,.!\s]+/,'');return s.length>0&&!acknowledgement.test(s)&&!waiting.test(s)&&(/\s/.test(s)||/[.!?]$/.test(s));}
export function createResponseDeadline(){
 let deadline=null,input='',output='',lastInput=null,shown=false;
 return {
  input(delta,now){
   if(typeof delta!=='string'||!delta.trim()||!Number.isFinite(now))return;
   if(lastInput===null||now-lastInput>2200||output){input='';}
   lastInput=now;input=(input+delta).slice(-512);output='';shown=false;
   deadline=pause.test(input.trim())?null:now+RESPONSE_TIMEOUT_MS;
  },
  output(delta){
   if(deadline===null||typeof delta!=='string')return false;
   output=(output+delta).slice(-1024);
   // The transcript is streamed in fragments. Require sufficient wording
   // before treating an initial acknowledgement as a substantive answer.
   if(meaningful(output)&&(/[.!?]\s*$/.test(output)||output.trim().split(/\s+/).length>=8)){deadline=null;shown=false;return true;}
   return false;
  },
  check(now){if(deadline!==null&&!shown&&now>=deadline){shown=true;return true;}return false;},
  retry(now){deadline=now+RESPONSE_TIMEOUT_MS;shown=false;output='';input='';lastInput=null;},
  reset(){deadline=null;input='';output='';lastInput=null;shown=false;}
 };
}
