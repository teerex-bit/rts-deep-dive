// Server-only: source-bound evidence of a spoken closing passage. This is
// a completion guard, not proof of all earlier teaching or audible clarity.
const normalized=text=>text.normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function approvedClosingText(source){
 const paragraphs=source.paragraphs.map(p=>p.trim()).filter(Boolean);
 const note=source.sessionKey==='become-second'?paragraphs.reduce((last,p,i)=>/^\[Guide only:/i.test(p)?i:last,-1):-1;
 const spoken=(source.sessionKey==='become-second'?(note<0?[]:paragraphs.slice(0,note)):paragraphs).filter(p=>!p.startsWith('['));
 return spoken.at(-1)??'';
}
export function approvedClosing(source){return normalized(approvedClosingText(source));}
function closingEvidence(source,trace){
 if(!Array.isArray(trace)||trace.length>20000)return null;
 const lesson=trace.find(e=>e?.kind==='walkthrough_session');
 if(lesson?.detail?.lesson!==source.sessionKey||lesson.detail.voice!=='gleam')return null;
 const ready=trace.findIndex(e=>e?.kind==='buffer'&&e.detail?.kind==='complete session preloaded'&&e.detail.lesson===source.sessionKey&&Number.isInteger(e.detail.acknowledged)&&e.detail.acknowledged>0);
 if(ready<0||trace.some(e=>e?.kind==='terminal'))return null;
 const ending=approvedClosing(source);
 const delivered=trace.slice(ready+1).filter(e=>e?.kind==='session.output_transcript.delta'&&typeof e.detail==='string').map(e=>e.detail).join('');
 return ending&&delivered.trim()?{ending,delivered}:null;
}

export function recordingReachedClosing(source,trace){
 const evidence=closingEvidence(source,trace);
 return !!evidence&&(' '+normalized(evidence.delivered)+' ').includes(' '+evidence.ending+' ');
}
// Contextual comparison is a fallback only. It cannot authorize completion
// for an invalid recording, participant utterance, or missing source.
export async function recordingContextuallyReachedClosing(source,trace,judge){
 const evidence=closingEvidence(source,trace);
 if(!evidence)return false;
 if(recordingReachedClosing(source,trace))return true;
 // Recency bound limits transmitted guide output. A missing match is a safe
 // false negative; the guide can return to the approved closing passage.
 const delivered=evidence.delivered.slice(-24000);
 const closing=approvedClosingText(source);
 if(!closing||closing.length>4000)return false;
 try{
  const result=await judge({closing,delivered});
  if(!result||result.match!==true||typeof result.evidence!=='string')return false;
  const quote=normalized(result.evidence);
  return quote.length>=20&&(' '+normalized(delivered)+' ').includes(' '+quote+' ');
 }catch{return false}
}
