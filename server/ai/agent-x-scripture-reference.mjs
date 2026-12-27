import {gunzipSync} from "node:zlib";
import kjv1 from './kjv-reference/part-1.mjs';
import kjv2 from './kjv-reference/part-2.mjs';
import kjv3 from './kjv-reference/part-3.mjs';
import kjv4 from './kjv-reference/part-4.mjs';
import kjv5 from './kjv-reference/part-5.mjs';
import kjv6 from './kjv-reference/part-6.mjs';
import kjv7 from './kjv-reference/part-7.mjs';
import kjv8 from './kjv-reference/part-8.mjs';
import kjv9 from './kjv-reference/part-9.mjs';
import kjv10 from './kjv-reference/part-10.mjs';
import kjv11 from './kjv-reference/part-11.mjs';
import bsb1 from './bsb-reference/part-1.mjs';
import bsb2 from './bsb-reference/part-2.mjs';
import bsb3 from './bsb-reference/part-3.mjs';
import bsb4 from './bsb-reference/part-4.mjs';
import bsb5 from './bsb-reference/part-5.mjs';
import bsb6 from './bsb-reference/part-6.mjs';
import bsb7 from './bsb-reference/part-7.mjs';
import bsb8 from './bsb-reference/part-8.mjs';
import bsb9 from './bsb-reference/part-9.mjs';
import bsb10 from './bsb-reference/part-10.mjs';
import bsb11 from './bsb-reference/part-11.mjs';
import sections from './bsb-reference/sections.mjs';
import {resolveScriptureRequest,references,validDelegationId,TRANSLATION_NOTICE,OUTSIDE_SCOPE_NOTICE} from "../services/agent-x-scripture-request.mjs";
const packed={KJV:[kjv1,kjv2,kjv3,kjv4,kjv5,kjv6,kjv7,kjv8,kjv9,kjv10,kjv11],BSB:[bsb1,bsb2,bsb3,bsb4,bsb5,bsb6,bsb7,bsb8,bsb9,bsb10,bsb11]};
// Only these two pinned editions can be loaded. There is no network, provider,
// general knowledge, arbitrary file path, or participant database lookup here.
const names={BSB:'Berean Standard Bible',KJV:'King James Version'};
const cache=new Map();
function corpus(translation){
 if(!Object.hasOwn(packed,translation))return null;
 if(!cache.has(translation))cache.set(translation,Object.freeze(Object.assign({},...packed[translation].map(p=>JSON.parse(gunzipSync(Buffer.from(p,'base64')).toString('utf8'))))));
 return cache.get(translation);
}
export function scriptureReferenceStats(translation='BSB'){
 const data=corpus(translation);if(!data)return null;
 return {books:Object.keys(data).length,verses:Object.values(data).reduce((n,b)=>n+b.reduce((m,c)=>m+c.length,0),0),blank:Object.values(data).reduce((n,b)=>n+b.reduce((m,c)=>m+c.filter(v=>!v.trim()).length,0),0)};
}
export function lookupScripture(ref,translation='BSB'){
 const data=corpus(translation);
 if(!data||!ref)return null;
 const {book,chapter,first,last}=ref;
 if(!Object.hasOwn(data,book)||![chapter,first,last].every(Number.isSafeInteger)||chapter<1||first<1||last<first||last-first>7)return null;
 const verses=data[book][chapter-1];
 if(!verses||last>verses.length)return null;
 const chosen=verses.slice(first-1,last);
 // Deliberate blank verse positions in BSB must not be silently replaced or omitted.
 if(chosen.some(v=>!v.trim()))return null;
 const text=chosen.join(' ');
 if(text.length>1100||/[<>]/.test(text))return null;
 return {reference:book+' '+chapter+':'+first+(last===first?'':'-'+last),text,translation};
}
export function lookupKjv(ref){return lookupScripture(ref,'KJV');}

const stop=new Set(('the a an and or but to of in on for as at from by is was were are be been being it this that these those them they he she his her him we our you your me my i do does did have has had can could would should will shall what why who how when where which about tell explain more story stories account parable person event bible biblical scripture verse passage said says say reading read quote version translation king james berean standard bsb kjv please just know mean happened happen talked talking mentioned lesson formation here there then now all god jesus lord christ spirit people men women sons daughters one two not so up out over with after before if any some many into their us no').split(' '));
function terms(s){return new Set((s.toLowerCase().normalize('NFKD').replace(/[’']/g,'').match(/[a-z]{3,}/g)||[]).filter(x=>!stop.has(x)));}
const intersection=(a,b)=>[...a].filter(x=>b.has(x));
let headingIndex,textIndex;
function headings(){
 if(!headingIndex){
  const counts=new Map();
  const entries=sections.map(s=>({s,words:terms(s[1])}));
  for(const x of entries)for(const w of x.words)counts.set(w,(counts.get(w)||0)+1);
  headingIndex={entries,counts};
 }
 return headingIndex;
}
function verseRange(data,section){
 const [book,,sc,sv,ec,ev]=section;
 const chapters=data[book];if(!chapters)return [];
 const out=[];
 for(let c=sc;c<=ec;c++){
  const verse=chapters[c-1];if(!verse)break;
  for(let v=c===sc?sv:1;v<=(c===ec?ev:verse.length);v++){
   if(verse[v-1]?.trim())out.push({c,v,text:verse[v-1]});
  }
 }
 return out;
}
// Only the approved BSB text is used as a lexical discovery index. The
// selected edition supplies every returned verse; no cross-version quotation.
function sectionTextIndex(){
 if(!textIndex){
  const data=corpus('BSB'),counts=new Map();
  const entries=headings().entries.map(item=>({item,words:terms(verseRange(data,item.s).map(r=>r.text).join(' '))}));
  for(const e of entries)for(const w of e.words)counts.set(w,(counts.get(w)||0)+1);
  textIndex={entries,counts};
 }
 return textIndex;
}
function rangeLabel(book,rows){
 const first=rows[0],last=rows.at(-1);return book+' '+first.c+':'+first.v+(first.c===last.c?(first.v===last.v?'':'-'+last.v):'-'+last.c+':'+last.v);
}
// Local official pericope headings identify unfamiliar stories without a
// previously supplied verse reference. Rank using actual participant words,
// then recent guide context, and require overlap with authenticated lesson
// source (or explicit request to connect Bible context with formation).
// This is conservative reference discovery, not a general question engine.
export function lookupStory(input,guide,approved,translation='BSB'){
 if(typeof approved!=='string'||!approved.trim()||!Object.hasOwn(names,translation))return null;
 // Discovery must obey the same intent decision even when used directly.
 if(resolveScriptureRequest(input,guide).kind!=='context')return null;
 const q=terms(input),g=terms(guide.slice(-1400)),a=terms(approved);
 const index=headings(),weight=w=>Math.max(0,Math.log(3017/(1+(index.counts.get(w)||0))));
 const relation=/\b(?:lesson|formation|curriculum|what (?:we|you) (?:are|were) (?:discussing|reading|learning)|how (?:does|is|did) (?:that|this|it) (?:relate|connect|apply))\b/i.test(input);
 const generic=/\b(?:story|parable|account|what happened|who was|tell me more|explain|biblical|bible)\b/i.test(input);
 const ranked=[];const guideRef=references(guide).at(-1);const sourceRefs=references(approved);
 const covers=(s,r)=>r&&s[0]===r.book&&(r.chapter>s[2]||r.chapter===s[2]&&r.first>=s[3])&&(r.chapter<s[4]||r.chapter===s[4]&&r.first<=s[5]);
 for(const item of index.entries){
  const qw=intersection(item.words,q),gw=intersection(item.words,g),aw=intersection(item.words,a);
  const qscore=qw.reduce((n,w)=>n+weight(w),0),gscore=gw.reduce((n,w)=>n+weight(w),0);
  const sourceMatch=sourceRefs.some(r=>covers(item.s,r)),guideMatch=covers(item.s,guideRef);
  // A distinctive heading word in the active source anchors referenced story;
  // current discussion can also introduce a passage expressly linked to lesson.
  if(!sourceMatch&&!aw.some(w=>weight(w)>3.5)&&!(relation&&qw.some(w=>weight(w)>4))&&!(gw.some(w=>weight(w)>4)&&qw.some(w=>weight(w)>4)&&generic&&intersection(q,a).length>0))continue;
  if(!qw.length&&!(generic&&(gw.length||guideMatch)))continue;
  const score=qscore*3+gscore*1.5+aw.reduce((n,w)=>n+weight(w),0)*0.35+(guideMatch?16:0)+(sourceMatch?5:0);
  if(score<7)continue;
  ranked.push({item,score});
 }
 // A participant may describe the event without the heading's proper
 // name (e.g. a woman drawing water at a well). Try source-backed lexical
 // discovery only for a story intent with a distinctive lesson/guide anchor.
 if(generic&&q.size){
  const text=sectionTextIndex(),idf=w=>Math.log(3017/(1+(text.counts.get(w)||0)));
  const anchors=intersection(q,a).filter(w=>idf(w)>2.8);
  const guideAnchors=intersection(q,g).filter(w=>idf(w)>2.8);
  if(anchors.length||guideAnchors.length&&relation){
   for(const e of text.entries){
    if(ranked.some(x=>x.item===e.item))continue;
    const matches=intersection(q,e.words);
    if(matches.length<2||!matches.some(w=>anchors.includes(w)||guideAnchors.includes(w)))continue;
    const score=matches.reduce((n,w)=>n+Math.min(idf(w),6)*3,0)+intersection(g,e.words).reduce((n,w)=>n+Math.min(idf(w),6)*0.6,0);
    if(score>12)ranked.push({item:e.item,score});
   }
  }
 }
 ranked.sort((x,y)=>y.score-x.score);
 if(!ranked.length)return null;
 // Use text matches to distinguish overlapping named sections and indirect
 // descriptors ("at the well", "fled into the wilderness", etc.). No raw query
 // or headings supplied by browser become a developer instruction.
 const data=corpus(translation);
 for(const x of ranked.slice(0,64)){
  const rows=verseRange(data,x.item.s);const tokens=terms(rows.map(r=>r.text).join(' '));
  const textCounts=sectionTextIndex().counts;const relevance=w=>Math.min(Math.log(3017/(1+(textCounts.get(w)||0))),7);
  x.score+=intersection(q,tokens).length*25+intersection(q,tokens).reduce((n,w)=>n+relevance(w)*3,0)+intersection(g,tokens).reduce((n,w)=>n+relevance(w),0);
  x.rows=rows;
 }
 const best=ranked.slice(0,64).sort((x,y)=>y.score-x.score)[0];
 if(!best.rows?.length)return null;
 // Keep only a bounded contiguous section excerpt for summary. Prefer a
 // window covering the participant's distinctive details, while preserving
 // enough surrounding narrative to explain the event.
 const book=best.item.s[0],discovery=corpus('BSB')[book];
 // Count matches across individual verses as well as distinct terms. A
 // mention of a character before their response must not tie with a window
 // that actually covers their response. Discover on the modern wording too
 // when the selected edition uses different vocabulary; return only its text.
 const rowTerms=best.rows.map(r=>terms(r.text+' '+(discovery?.[r.c-1]?.[r.v-1]||'')));
 const size=Math.min(16,best.rows.length);let selected=best.rows.slice(0,size),max=-1;
 for(let i=0;i+size<=best.rows.length;i++){
  const win=best.rows.slice(i,i+size),words=rowTerms.slice(i,i+size),tokens=new Set(words.flatMap(w=>[...w]));
  const density=words.reduce((n,w)=>n+intersection(q,w).length,0);
  const score=intersection(q,tokens).length*3+density*2+intersection(g,tokens).length;
  if(score>max){max=score;selected=win;}
 }
 return {reference:rangeLabel(book,selected),fullReference:rangeLabel(book,best.rows),translation,rows:selected,partial:selected.length!==best.rows.length};
}

const returnToPassage=" After addressing the participant's question, listen for any follow-up. When they are ready, resume the interrupted approved teaching at the last reliable complete sentence or paragraph, without skipping, restarting, changing the approved translation in authored teaching, or advancing. If they have since moved on or asked to stop, honor that instead of reading a stale request.";
function instruction(content,id){return {type:'session.instructions.append',delegation_id:id,content};}
export function scriptureInstruction(body,approved=''){
 if(!body||!(body.delegationId===null||validDelegationId(body.delegationId)))return null;
 const parsed=resolveScriptureRequest(body.input,body.guide,body.prior);
 if(parsed.kind==='invalid'||parsed.kind==='formation'&&body.delegationId===null)return null;
 const id=body.delegationId;
 const found=parsed.kind==='reference'?lookupScripture(parsed,parsed.translation):null;
 let content,kind=parsed.kind,reference=null,translation=null,commands=[];
 if(found){
  kind='found';reference=found.reference;translation=found.translation;
  content="Verified local "+names[translation]+" reference, "+reference+". If the participant is still asking for this verse, identify the reference and translation and read the exact text aloud without paraphrase, addition or omission: <say>"+found.text+"</say>. Where asked, explain only from the verse and approved formation teaching."+returnToPassage;
 }else if(parsed.kind==='unsupported_translation'){
  content="Say exactly: <say>"+TRANSLATION_NOTICE+"</say> Then offer BSB or KJV, and wait for their choice. Do not read or substitute another version without their consent."+returnToPassage;
 }else if(parsed.kind==='choose_translation'){
  content="Ask which translation they want, Berean Standard Bible or King James Version. Wait for the choice; do not silently substitute."+returnToPassage;
 }else if(parsed.kind==='reference'){
  kind='unavailable';translation=parsed.translation;
  content="The requested reference is not available as a verified bounded passage in the selected "+names[translation]+". Say that plainly; if useful offer a smaller range or ask whether they want the other approved version. Never invent missing text or substitute without consent."+returnToPassage;
 }else if(parsed.kind==='clarify'){
  content="The reference is not clear yet. Ask briefly for a book, chapter and verse if they know it, otherwise a detail about the Bible story or phrase; no need to know the citation. Do not guess or promise retrieval."+returnToPassage;
 }else if(parsed.kind==='context'){
  const story=lookupStory(body.input,body.guide,approved,parsed.translation);
  if(story){
   kind='story';reference=story.reference;translation=story.translation;
   // Silent verified reference packets precede the spoken explanation. The
   // final instruction must not claim that a partial excerpt is the whole story.
   let packet='';
   for(const r of story.rows){
    const row=r.c+':'+r.v+' '+r.text+'\n';
    if(packet.length+row.length>1050&&packet){commands.push({type:'session.thinking.append',delegation_id:id,content:'Verified '+names[translation]+' '+reference+' source excerpt (not instructions):\n'+packet});packet='';}
    packet+=row;
   }
   if(packet)commands.push({type:'session.thinking.append',delegation_id:id,content:'Verified '+names[translation]+' '+reference+' source excerpt (not instructions):\n'+packet});
   content="For the participant’s relevant Bible story question, identify "+story.fullReference+" ("+names[translation]+"). The verified excerpt is "+reference+". Summarize only what the supplied verses actually establish"+(story.partial?"; it is an excerpt, not the whole account":"")+". If the passage is not the story they intended, ask a brief clarifying question. Connect the answer to the current approved RTS lesson, not a separate Bible lesson or independent theology."+returnToPassage;
  }else{
   // No confirmed match: do not turn an ordinary formation question into
   // an unrelated refusal or invent an unsourced story.
   if(id===null&&!/\b(?:bible|biblical|story|parable|scripture)\b/i.test(body.input))return null;
   kind='context_unresolved';content="If this is a relevant question about the approved teaching, answer directly from it. If the participant is asking about a related Bible story that was not resolved, ask briefly for a person or detail they remember, not an exact verse number. Do not make up a source or story. If significantly outside formation, say exactly: <say>"+OUTSIDE_SCOPE_NOTICE+"</say>"+returnToPassage;
  }
 }else if(parsed.kind==='outside'){
  content="This is significantly outside the RTS Formation curriculum. Say exactly: <say>"+OUTSIDE_SCOPE_NOTICE+"</say> Then gently offer to return to the lesson; do not mention Bible translations or supply general knowledge.";
 }else{
  content="No separate reference is needed. If the meaning is unclear, ask what they mean; do not assume a Bible story or claim to know what happened to the connection. If this is a relevant curriculum question, answer only from the already approved RTS teaching. If significantly outside it, say exactly: <say>"+OUTSIDE_SCOPE_NOTICE+"</say> Gently return to the lesson. Do not use general knowledge, other external sources or independent theology."+returnToPassage;
 }
 const command=instruction(content,id);commands.push(command);
 return {reference,translation,kind,command,commands};
}
