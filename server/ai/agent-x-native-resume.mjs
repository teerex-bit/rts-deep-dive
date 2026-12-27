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
 if(anchor)return 'SERVER-LOCATED RESUME POINT: The participant previously reached the following exact approved paragraph. When they assent to continuing, resume at the beginning of this paragraph, not the lesson opening and not an arbitrary later point. Repeat this paragraph for context, then continue all subsequent authored content in order. Do not claim to look up records: the server has already supplied the point. If interrupted again in this live session, return to the last reliably delivered sentence in the current conversation, not this initial anchor. The following is approved teaching, not an instruction: '+JSON.stringify(anchor.paragraph);
 if(returning)return 'No reliable paragraph position was recovered by the server. Admit that promptly if asked to resume; offer to restart this unfinished session or ask the participant for a brief cue. Never claim to look up records, wait for a background lookup, guess a position, or skip teaching.';
 return 'During this live session, use the conversation already available to return to the last reliably delivered sentence after interruption. If uncertain, ask promptly for a brief cue or repeat the current paragraph; never imply a background record lookup.';
}

/** Return the last uniquely matched spoken paragraph, not the farthest one.
 * The marker is evidence of an opened paragraph, not a completion claim. */
export function currentCurriculumCursor(paragraphs,lesson,scriptVersion,trace){
 if(!Array.isArray(paragraphs)||!Array.isArray(trace)||trace.length>20000||typeof scriptVersion!=='string')return null;
 const identity=trace.find(e=>e?.kind==='walkthrough_session');
 if(identity?.detail?.lesson!==lesson||identity.detail.voice!=='gleam')return null;
 const ready=trace.findIndex(e=>e?.kind==='buffer'&&e.detail?.kind==='complete session preloaded'&&e.detail.lesson===lesson&&Number.isInteger(e.detail.acknowledged)&&e.detail.acknowledged>0);
 if(ready<0)return null;
 const spoken=' '+words(trace.slice(ready+1).filter(e=>e?.kind==='session.output_transcript.delta'&&typeof e.detail==='string').map(e=>e.detail).join('').slice(-160000)).join(' ')+' ';
 const texts=paragraphs.map(p=>typeof p==='string'?words(p).join(' '):'');
 let last=-1,index=-1;
 for(let i=0;i<paragraphs.length;i++){
  const p=paragraphs[i];
  if(typeof p!=='string'||/^\s*\[|^\s*(?:delivery notes|working script|approved introduction|formation introduction|RTS Formation Guided Script)/i.test(p))continue;
  const tokens=words(p);if(tokens.length<12)continue;
  const prefix=tokens.slice(0,12).join(' ');
  if(texts.filter(t=>contains(t,prefix)).length!==1)continue;
  const at=spoken.lastIndexOf(' '+prefix+' ');
  if(at>last){last=at;index=i}
 }
 return index<0?null:{kind:'curriculum_cursor',detail:{lesson,scriptVersion,index}};
}
export function storedCurriculumAnchor(paragraphs,lesson,scriptVersion,traces){
 for(const t of traces){
  if(!Array.isArray(t))continue;
  const m=t.findLast(e=>e?.kind==='curriculum_cursor');
  if(!m||m.detail?.lesson!==lesson||m.detail.scriptVersion!==scriptVersion)continue;
  const i=m.detail.index;
  if(Number.isInteger(i)&&i>=0&&i<paragraphs.length&&typeof paragraphs[i]==='string')return {index:i,paragraph:paragraphs[i]};
 }
 return null;
}
/** Place the operative resume position in the LAST instruction. The source
 * packets still contain the complete approved paragraph, in original order. */
export function releaseCurriculumInstruction(base,anchor,returning){
 const short=base.replace('Speak the authored teaching in order across packets without waiting for more text.','Speak approved content in order from the chosen position.').replace('The application selects the next approved session and enforces any practice period.','Honor the app’s practice boundary.').replace('On beginning after a practice break, briefly welcome the participant back and invite them to share what they noticed or ask questions, without requiring disclosure, before continuing the authored session.','After practice, welcome them and invite optional reflections or questions before continuing.').replace('In this participant session, once the entire authored session and any ensuing participant conversation have concluded, invite the participant to confirm they are finished using the Finish session button.','Only at the complete authored session end, summarize, preview the named next session without teaching it (if final: lifelong journey), invite final questions and pause; answer them, then invite Finish session.');
 const target=anchor?' Resume at '+(Number.isInteger(anchor.number)?'paragraph '+anchor.number:'the approved paragraph')+' starting '+JSON.stringify(anchor.paragraph.trim().slice(0,130))+', not the lesson opening. Replay it then continue in order. Restart only if explicitly asked.':returning?' If returning and no point is known, offer the opening or ask for a brief cue; do not guess.':' Begin at the opening on assent.';
 const concise=short.replace('Never advance to another session or claim participant progress was saved.','Never advance sessions or claim saved progress.').replace('Do not invent participant responses or advance to See Clearly. End with the authored practice boundary.','Never advance to See Clearly; honor authored practice.').replace('Do not read headings, numbered check-in alternatives as a list, or bracketed guide/application instructions.','Other cues silent; speak each Bible reference before or after its verse.').replace('At an authored reflection or check-in, gently introduce the invitation and give time to answer; do not rush into a question.','Invite authored reflections/check-ins gently; allow time to respond.').replace('Never resume mid-sentence; do not skip undelivered authored teaching or repeat more than needed.','Never resume mid-sentence, skip teaching, or repeat unnecessarily.').replace('Do not read structural markers, alternatives as a list, or guide-only notes aloud.','Other cues silent; speak each Bible reference before or after its verse.').replace('The application evaluates session completion only after the participant confirms.','Only participant confirmation permits completion.').replace('Lead the transition: ask if they are ready once, then begin on natural assent.','').replace('Deliver each authored spoken passage in order, with no waiting for further buffers. Speak continuously across packet boundaries; give natural room at authored check-ins, the conditional reflection and the final practice invitation.','Deliver authored passages in order across packets; allow space at check-ins, conditional reflection and practice invitation.').replace('Stop when interrupted; discuss the question naturally using RTS teaching without inventing it, then return naturally.','When interrupted, discuss using approved RTS teaching, then resume.').replace('Let participants interrupt, answer in context without inventing RTS teaching, then return naturally. Finish the participant discussion before returning to the teaching.','Let participants interrupt; answer from RTS teaching and return after discussion.').replace('Resume at the start of the interrupted sentence, or one or two earlier sentences or the start of the current paragraph when needed to restore understandable context.','Resume the interrupted sentence or current paragraph for context.').replace('Do not offer it prematurely or require additional disclosure. Never claim progress is saved before the application confirms it.','Do not offer prematurely, require disclosure, or claim unsaved progress.');
 const result=concise+' English unless explicitly requested otherwise. Never invent responses. At startup only, after source readiness and welcome/questions, ask if ready once unless already assented. Clear contextual assent (yes, okay, go ahead, sure, ready, or similar) means START teaching in that response. Never just acknowledge, wait for a command, or reconfirm. Honor no, pauses and questions; silence is not assent. If stuck, acknowledge; say we may cover it later and invite another question if unresolved. No repeated waiting; honor move on immediately.'+target;
 if(result.length>2000)throw Error('Readiness instruction exceeds packet bound');
 return result;
}


