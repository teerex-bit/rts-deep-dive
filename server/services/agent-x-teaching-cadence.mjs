// Teaching-clock safeguard, not a new session or an automatic completion gate.
// Measure closely spaced output-transcript deltas; silence and participant dialogue do not count.
export const CHECK_IN_MS=225000;
export const CHECK_IN_INSTRUCTION='One check-in authorization for the current teaching interval only. This is a one-use notice, not a standing or repeated command. Keep the conversation natural: finish the current thought at a natural sentence or paragraph boundary. If a genuine participant exchange, authored check-in, or natural check-in is already happening or intervenes, it satisfies this notice; do not interrupt, repeat a question, or impose another pause. Otherwise ask one brief open conversational check-in in natural language, then listen. This authorization expires as soon as the question is spoken (not when the participant answers), or an intervening natural exchange satisfies it. After that, never reuse this notice to ask again or pause silently; continue the same approved passage when the conversation permits. Only a new teaching-interval notice can authorize another timer-driven check-in. Honor participant pauses and authored practice/session boundaries. Never claim a check-in occurred unless you actually asked one or a natural exchange occurred. Do not advance sessions or claim progress.';
const checkIn=/\b(?:is (?:this|that|everything) making sense|does (?:this|that) make sense|how (?:is this landing|does that land)|any questions|anything (?:you(?:'d| would) like to (?:ask|discuss|talk about)|you want to (?:ask|discuss))|what (?:are your thoughts|stands out to you)|would you care to share)\b/i;
export function createTeachingCadence(){
 let elapsed=0,lastOutput=null,recent='',pending=false;
 return {
  observe(kind,delta,now){
   if(!Number.isFinite(now)||typeof delta!=='string'||!/\p{L}|\p{N}/u.test(delta)&&!/[?]/.test(delta))return false;
   if(kind==='input'){elapsed=0;lastOutput=null;recent='';pending=false;return false;}
   if(kind!=='output')return false;
   recent=(recent+delta).slice(-280);
   if(/\?\s*$/.test(recent)&&checkIn.test(recent)){elapsed=0;lastOutput=null;recent='';pending=false;return false;}
   // A due notice is single-use: never queue a second notice while the first
   // awaits a natural question or intervening participant exchange.
   if(pending)return false;
   if(lastOutput!==null){const gap=now-lastOutput;if(gap>=0&&gap<=5000)elapsed+=gap;}
   lastOutput=now;
   if(elapsed<CHECK_IN_MS)return false;
   elapsed=0;recent='';pending=true;return true;
  }
 };
}

