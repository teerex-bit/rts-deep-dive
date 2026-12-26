// Teaching-clock safeguard, not a new session or an automatic completion gate.
// Measure closely spaced output-transcript deltas; silence and participant dialogue do not count.
export const CHECK_IN_MS=225000;
export const CHECK_IN_INSTRUCTION='Teaching-time check-in is due. At the next natural sentence or paragraph break, ask one brief, open conversational check-in (for example, Is this making sense, or is there anything you would like to talk about?), then pause and listen. If a natural check-in or participant exchange is already underway, do not repeat it. Respect participant agency; resume the same approved passage after the exchange. Do not interrupt a participant, advance sessions, or claim progress.';
const checkIn=/\b(?:is (?:this|that|everything) making sense|does (?:this|that) make sense|how (?:is this landing|does that land)|any questions|anything (?:you(?:'d| would) like to (?:ask|discuss|talk about)|you want to (?:ask|discuss))|what (?:are your thoughts|stands out to you)|would you care to share)\b/i;
export function createTeachingCadence(){
 let elapsed=0,lastOutput=null,recent='';
 return {
  observe(kind,delta,now){
   if(!Number.isFinite(now)||typeof delta!=='string'||!/\p{L}|\p{N}/u.test(delta)&&!/[?]/.test(delta))return false;
   if(kind==='input'){elapsed=0;lastOutput=null;recent='';return false;}
   if(kind!=='output')return false;
   recent=(recent+delta).slice(-280);
   if(/\?\s*$/.test(recent)&&checkIn.test(recent)){elapsed=0;lastOutput=null;recent='';return false;}
   if(lastOutput!==null){const gap=now-lastOutput;if(gap>=0&&gap<=5000)elapsed+=gap;}
   lastOutput=now;
   if(elapsed<CHECK_IN_MS)return false;
   elapsed=0;recent='';return true;
  }
 };
}
