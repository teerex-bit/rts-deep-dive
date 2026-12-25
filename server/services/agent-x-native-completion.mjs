// Server-only: source-bound evidence of a spoken closing passage. This is
// a completion guard, not proof of all earlier teaching or audible clarity.
const normalized=text=>text.normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function approvedClosing(source){
 const paragraphs=source.paragraphs.map(p=>p.trim()).filter(Boolean);
 const note=source.sessionKey==='become-second'?paragraphs.reduce((last,p,i)=>/^\[Guide only:/i.test(p)?i:last,-1):-1;
 const spoken=(source.sessionKey==='become-second'?(note<0?[]:paragraphs.slice(0,note)):paragraphs).filter(p=>!p.startsWith('['));
 return normalized(spoken.at(-1)??'');
}
export function recordingReachedClosing(source,trace){
 if(!Array.isArray(trace)||trace.length>20000)return false;
 const lesson=trace.find(e=>e?.kind==='walkthrough_session');
 if(lesson?.detail?.lesson!==source.sessionKey||lesson.detail.voice!=='gleam')return false;
 const ready=trace.findIndex(e=>e?.kind==='buffer'&&e.detail?.kind==='complete session preloaded'&&e.detail.lesson===source.sessionKey&&Number.isInteger(e.detail.acknowledged)&&e.detail.acknowledged>0);
 if(ready<0||trace.some(e=>e?.kind==='terminal'))return false;
 const ending=approvedClosing(source);
 const delivered=normalized(trace.slice(ready+1).filter(e=>e?.kind==='session.output_transcript.delta'&&typeof e.detail==='string').map(e=>e.detail).join(''));
 return !!ending&&(' '+delivered+' ').includes(' '+ending+' ');
}
