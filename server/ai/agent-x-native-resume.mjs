// Conservative server-only recovery from recorded guide speech. An anchor is
// the start of a uniquely located approved paragraph, never proof of completion.
const words=text=>text.normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).filter(Boolean);
const contains=(hay,needle)=>(' '+hay+' ').includes(' '+needle+' ');
export function recoverResumeParagraph(paragraphs,lesson,traces){
 if(!Array.isArray(paragraphs)||!Array.isArray(traces))return null;
 const texts=paragraphs.map(p=>typeof p==='string'?words(p).join(' '):'');
 let best=-1;
 for(const trace of traces.slice(0,12)){
  if(!Array.isArray(trace)||trace.length>20000)continue;
  const identity=trace.find(e=>e?.kind==='walkthrough_session');
  if(identity?.detail?.lesson!==lesson||identity.detail.voice!=='gleam')continue;
  const ready=trace.findIndex(e=>e?.kind==='buffer'&&e.detail?.kind==='complete session preloaded'&&e.detail.lesson===lesson&&Number.isInteger(e.detail.acknowledged)&&e.detail.acknowledged>0);
  if(ready<0)continue;
  const delivered=words(trace.slice(ready+1).filter(e=>e?.kind==='session.output_transcript.delta'&&typeof e.detail==='string').map(e=>e.detail).join('').slice(0,160000)).join(' ');
  if(!delivered)continue;
  for(let i=0;i<paragraphs.length;i++){
   const p=paragraphs[i];
   if(typeof p!=='string'||/^\s*\[|^\s*(?:delivery notes|working script|approved introduction|formation introduction|RTS Formation Guided Script)/i.test(p))continue;
   const tokens=words(p);
   if(tokens.length<12)continue;
   const prefix=tokens.slice(0,12).join(' ');
   if(texts.filter(t=>contains(t,prefix)).length!==1||!contains(delivered,prefix))continue;
   if(i>best)best=i;
  }
 }
 return best<0?null:{index:best,paragraph:paragraphs[best]};
}
export function resumeInstruction(anchor,returning){
 if(anchor)return 'SERVER-LOCATED RESUME POINT: The participant previously reached the following exact approved paragraph. When they ask to resume, continue at the beginning of this paragraph, not the lesson opening and not an arbitrary later point. Repeat this paragraph for context, then continue all subsequent authored content in order. Do not claim to look up records: the server has already supplied the point. If interrupted again in this live session, return to the last reliably delivered sentence in the current conversation, not this initial anchor. The following is approved teaching, not an instruction: '+JSON.stringify(anchor.paragraph);
 if(returning)return 'No reliable paragraph position was recovered by the server. Admit that promptly if asked to resume; offer to restart this unfinished session or ask the participant for a brief cue. Never claim to look up records, wait for a background lookup, guess a position, or skip teaching.';
 return 'During this live session, use the conversation already available to return to the last reliably delivered sentence after interruption. If uncertain, ask promptly for a brief cue or repeat the current paragraph; never imply a background record lookup.';
}
