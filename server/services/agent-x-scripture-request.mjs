// A bounded, deterministic reference lane. Never pass a participant utterance
// through to a developer instruction, a model, or an external search.
const names='Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation'.split('|');
const aliases=new Map(names.map(n=>[n.toLowerCase(),n]));
for(const [a,b] of Object.entries({gen:'Genesis',exod:'Exodus',psalm:'Psalms',ps:'Psalms',prov:'Proverbs',matt:'Matthew',jn:'John',rom:'Romans',rev:'Revelation',heb:'Hebrews',eph:'Ephesians',phil:'Philippians',gal:'Galatians',col:'Colossians','1 cor':'1 Corinthians','2 cor':'2 Corinthians'}))aliases.set(a,b);
const books=[...aliases.keys()].sort((a,b)=>b.length-a.length).join('|');
const ones='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const numberWords=new RegExp('\\b(?:one hundred(?: and)?(?: '+tens.slice(2).join('| ')+')?(?: '+ones.slice(1).join('| ')+')?|(?:'+tens.slice(2).join('|')+')(?:[ -](?:'+ones.slice(1,10).join('|')+'))?|'+ones.slice(1).join('|')+')\\b','gi');
function normalize(s){
 return s.toLowerCase().replace(/\b(first|second|third)\b/g,x=>({first:'1',second:'2',third:'3'})[x])
 .replace(numberWords,x=>{const w=x.split(/[ -]+/);let n=0;for(const word of w){if(word==='hundred')n*=100;else if(tens.indexOf(word)>=2)n+=tens.indexOf(word)*10;else if(ones.includes(word))n+=ones.indexOf(word);}return String(n);})
 .replace(/\bchapters?\s+/g,'').replace(/\s*(?:verses?|colon)\s+/g,':').replace(/\s+(?:through|to)\s+(?=\d)/g,'-');
}
const pattern=new RegExp('\\b('+books+')\\.?\\s*(\\d{1,3})\\s*(?::|\\s)\\s*(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?\\b','gi');
export function references(s){return [...normalize(s).matchAll(pattern)].map(m=>({book:aliases.get(m[1]),chapter:+m[2],first:+m[3],last:m[4]?+m[4]:+m[3]}));}
const kjv=/\b(?:k\s*\.?\s*j\s*\.?\s*v|king james(?: version)?)\b/i;
const bsb=/\b(?:b\s*\.?\s*s\s*\.?\s*b|berean standard(?: bible)?|berean bible|the berean)\b/i;
const other=/\b(?:n\s*\.?\s*i\s*\.?\s*v|nlt|esv|nasb|nkjv|new king james|new international|new living|english standard|amplified|the message|new american standard|csb|nrsv|world english|tpt|passion translation|erv|easy.to.read|asv|cev|gnb|gnt|net bible|neb|reb|ylt|darby|rsv|hcsb|douay|geneva bible|berean literal|berean study|majority standard|new jerusalem|revised standard)\b/i;
const reading=/\b(?:read|quote|recite|say|wording|translation|what does|give me|look up|pull up)\b/i;
const contextual=/\b(?:that|this|same|it|verse|scripture|passage)\b/i;
const story=/\b(?:story|parable|account|person|event|biblical|bible|who (?:is|was|were)|what happened|tell me (?:about|more)|explain|why did|what did)\b/i;
// A bare follow-up has no identified Biblical event. Recent guide words alone
// must not convert an ordinary formation or session question into a story lookup.
const ambiguousContext=/^\s*(?:what happened(?: (?:just now|here|there|to you))?|tell me more(?: about (?:this|that|it))?|explain(?: (?:this|that|it))?|what (?:do|did) you mean)\s*[.!?]*\s*$/i;
const unrelated=/\b(?:pope|weather|stock price|sports score|current president|latest news|capital of|bitcoin price|who won the|election results|search the web|browse the (?:web|internet))\b/i;
export const TRANSLATION_NOTICE="Other Bible translations can carry licensing fees. Our use of the Berean Standard Bible and King James Version is not a theological choice.";
export const OUTSIDE_SCOPE_NOTICE="My access is limited to the RTS curriculum. I don’t have access to the web or information beyond that.";
export const SCRIPTURE_SCOPE_INSTRUCTION="Your role is only RTS Formation. Ground teaching and conversation exclusively in the approved RTS curriculum, not general knowledge or web access. Approved local BSB (default) and KJV (explicit request) Scripture references are available only to help explain formation. On participant-requested Scripture reading or a relevant Biblical story/person/event question, delegate once to the application for verified text, even if the participant does not know a verse citation. Do not invent a verse, use a requested version from memory, silently substitute, claim lookup before receiving verified text, or offer independent theology. If other versions are requested or asked about, say exactly: "+TRANSLATION_NOTICE+" Offer BSB or KJV and wait for their choice. For significantly outside-curriculum questions say exactly: "+OUTSIDE_SCOPE_NOTICE+" Gently offer to return to the lesson. Do not mention Bible versions in that response. For ordinary relevant formation questions use the authored source directly; if a bare follow-up is ambiguous, briefly clarify what the participant means instead of assuming a Bible story. Explain relevant Bible context only from retrieved passages and reconnect to the authored teaching. Resume the same interrupted complete sentence or paragraph when ready; do not advance or restart. Never simulate participant input.";
function selectedTranslation(input){
 // Detect unsupported translations first: 'New King James' contains 'King James'.
 if(other.test(input)&&(!/\bthe message\b/i.test(input)||/\b(?:in|from|using|version|translation|read|quote)\b/i.test(input)))return 'unsupported';
 const k=kjv.test(input),b=bsb.test(input);
 if(k&&b)return 'multiple';
 if(k)return 'KJV';if(b)return 'BSB';
 if(/\b(?:in|from|using)\s+(?:the\s+)?(?:[a-z]+\s+){0,5}(?:translation|version|bible)\b/i.test(input)&&!/\b(?:in|from|using)\s+(?:the\s+)?(?:same|this|that)\s+(?:translation|version|bible)\b/i.test(input))return 'unsupported';
 // Also catch a named, unrecognized acronym after a cited passage.
 if(/\d\s*(?:in|from|using)?\s*(?:the\s+)?[A-Z]{2,8}(?:\s+please)?[.!?]?\s*$/.test(input))return 'unsupported';
 return null;
}
export function resolveScriptureRequest(input,guide='',prior=''){
 if(typeof input!=='string'||input.length>1000||typeof guide!=='string'||guide.length>2200||typeof prior!=='string'||prior.length>1000)return {kind:'invalid'};
 if(unrelated.test(input))return {kind:'outside'};
 const refs=references(input),selection=selectedTranslation(input);
 if(!refs.length&&!selection&&ambiguousContext.test(input))return {kind:'formation'};
 const short=/^\s*(?:in\s+)?(?:the\s+)?(?:kjv|bsb|king james(?: version)?|berean standard(?: bible)?|berean bible)(?:\s+please)?\s*[.!?]?\s*$/i.test(input);
 // A supported full translation name can contain "Version" in an ordinary
 // contextual question. Reserve the licensing notice for availability/policy
 // questions (or an actually unsupported translation), not requested readings.
 const policy=/\b(?:other|only|available|unavailable|supported)\s+(?:bible\s+)?(?:versions?|translations?)\b/i.test(input)||/\b(?:versions?|translations?|bible|kjv|bsb)\s+(?:(?:are|is|can be|not)\s+)?(?:available|unavailable|supported|licensed|costs?)\b/i.test(input)||/\b(?:licen[cs]\w*|fees?)\s+(?:for|of)\s+(?:the\s+)?(?:bible|translations?|versions?|king james|berean|kjv|bsb)\b/i.test(input);
 const notice=/\b(?:why|which|what|how come)\b/i.test(input)&&((/\b(?:versions?|translations?|licen[cs]\w*)\b/i.test(input)&&(!selection||selection==='unsupported'))||policy);
 const isRequest=reading.test(input)||refs.length>0||short||story.test(input)||contextual.test(input);
 if(notice&&(!refs.length||selection==='unsupported'))return {kind:'unsupported_translation'};
 if(selection==='unsupported'&&(isRequest||/^\s*(?:in\s+)?[a-z.]{2,10}(?:\s+please)?[.!?]?\s*$/i.test(input)))return {kind:'unsupported_translation'};
 if(selection==='multiple'&&isRequest)return {kind:'choose_translation'};
 if(!selection&&refs.length&&reading.test(input)&&/\b(?:in|using|from)\s+(?:the\s+)?[a-z][a-z -]{1,45}[.!?]?\s*$/i.test(input)&&!/\b(?:in|from)\s+(?:this|that|our|the same)\b/i.test(input))return {kind:'unsupported_translation'};
 const translation=selection||'BSB';
 if(/\d+\s*:\s*\d+\s*[-–]\s*\d+\s*:/i.test(normalize(input))||refs.length>1)return {kind:'clarify',translation};
 if(refs.length===1){
  if(!reading.test(input)&&!selection&&!story.test(input)&&!/\?/.test(input))return {kind:'formation'};
  return {kind:'reference',translation,...refs[0]};
 }
 if((selection||reading.test(input))&&(contextual.test(input)||short)&&!(story.test(input)&&!reading.test(input)&&!short)){
  const prev=references(prior),recent=references(guide);
  // Explicit previous participant citation wins on version switching.
  if(selection&&prev.length===1)return {kind:'reference',translation,...prev[0]};
  if(recent.length)return {kind:'reference',translation,...recent.at(-1)};
  if(prev.length===1)return {kind:'reference',translation,...prev[0]};
  if(selection||/\b(?:verse|scripture|passage)\b/i.test(input))return {kind:'clarify',translation};
 }
 if(story.test(input)||reading.test(input)&&/\b(?:bible|scripture|story|parable)\b/i.test(input))return {kind:'context',translation};
 if(selection&&isRequest)return {kind:'clarify',translation};
 return {kind:'formation'};
}
function directRequest(result){return ['reference','unsupported_translation','choose_translation','outside','clarify'].includes(result.kind);}
export function validDelegationId(id){return typeof id==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(id);}
export function createScriptureObserver({send,active=()=>true,clock=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout}){
 let input='',prior='',guide='',lastInput=-Infinity,lastOutput=-Infinity,delegation=null,delegatedAt=-Infinity,timer=null,dispatched=false;
 const seen=new Set();
 function clear(){if(timer!==null)clearTimer(timer);timer=null;}
 function reset(){clear();input='';prior='';guide='';lastInput=lastOutput=-Infinity;delegation=null;delegatedAt=-Infinity;dispatched=false;seen.clear();}
 function flush(){
  timer=null;if(!active()||dispatched)return;
  const recentGuide=clock()-lastOutput<90000?guide:'';
  const result=resolveScriptureRequest(input,recentGuide,prior);
  // A direct transcript-driven lookup also covers a missing delegation event.
  // Do not dispatch routine formation talk unless the provider delegates.
  if(!delegation&&!directRequest(result)&&result.kind!=='context')return;
  if(!input.trim()||clock()-lastInput>12000)return;
  dispatched=true;send({input:input.trim(),guide:recentGuide,prior,delegationId:delegation});
 }
 function schedule(){clear();timer=setTimer(flush,900);}
 return {reset,observe(e){
  if(!active()){clear();return;}
  const now=clock();
  if(e.type==='session.input_transcript.delta'&&typeof e.delta==='string'&&e.delta.length){
   if(now-lastInput>2200||dispatched||lastOutput>lastInput&&now-lastInput>900){
    prior=now-lastInput<90000?(references(input).length?input:prior||input):'';input='';if(now-delegatedAt>1500||dispatched)delegation=null;dispatched=false;
   }
   input=(input+e.delta).slice(-1000);lastInput=now;
   if(delegation||directRequest(resolveScriptureRequest(input,guide,prior))||story.test(input))schedule();
  }else if(e.type==='session.output_transcript.delta'&&typeof e.delta==='string'){
   if(now-lastOutput>20000)guide='';
   guide=(guide+e.delta).slice(-2200);lastOutput=now;
  }else if(e.type==='session.delegation.created'&&validDelegationId(e.delegationId)&&!seen.has(e.delegationId)){
   seen.add(e.delegationId);if(seen.size>128)seen.delete(seen.values().next().value);
   if(dispatched&&now-lastInput<=2200)return;
   if(now-lastInput>12000){input='';dispatched=false;}
   delegation=e.delegationId;delegatedAt=now;schedule();
  }
 }};
}
