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
function references(s){return [...normalize(s).matchAll(pattern)].map(m=>({book:aliases.get(m[1]),chapter:+m[2],first:+m[3],last:m[4]?+m[4]:+m[3]}));}
const kjv=/\b(?:k\s*\.?\s*j\s*\.?\s*v|king james(?: version)?)\b/i;
const other=/\b(?:n\s*\.?\s*i\s*\.?\s*v|nlt|esv|nasb|nkjv|new king james|new international|new living|english standard|amplified|the message|new american standard|csb|nrsv|world english|tpt|passion translation|erv|easy.to.read|asv|cev|gnb|gnt|net bible|neb|reb|ylt|darby|rsv|hcsb|douay|geneva bible)\b/i;
const reading=/\b(?:read|quote|recite|say|wording|translation|what does|give me|look up)\b/i;
const contextual=/\b(?:that|this|same|it|verse|scripture|passage)\b/i;
const unrelated=/\b(?:pope|weather|stock price|sports score|current president|latest news)\b/i;
export const SCRIPTURE_SCOPE_INSTRUCTION="Bible references are a limited exception to RTS source access: the application has a local King James Version (KJV) Bible reference. For an explicit request to read or quote a Bible verse, delegate to the application once; it returns verified text. Never quote a requested translation from memory, invent a lookup result, or promise later retrieval. If a translation other than KJV is requested, acknowledge it is not available for exact reference here; do not substitute without consent. A Scripture reference is separate from approved RTS teaching. Answer within RTS formation scope, then when the participant is ready return to the same interrupted authored sentence or paragraph, not another session. Politely redirect unrelated factual questions to Formation instead of answering or delegating them. Do not delegate routine teaching, contextual discussion, or readiness. For unrelated or unsupported requests, give a brief honest reply and offer to continue. Never claim a general internet capability.";
export function resolveScriptureRequest(input,guide='',prior=''){
 if(typeof input!=='string'||input.length>1000||typeof guide!=='string'||guide.length>2200||typeof prior!=='string'||prior.length>1000)return {kind:'invalid'};
 if(unrelated.test(input))return {kind:'outside'};
 const refs=references(input),askedKjv=kjv.test(input);
 const shortKjv=/^\s*(?:in\s+)?(?:the\s+)?(?:kjv|king james(?: version)?)(?:\s+please)?\s*[.!?]?\s*$/i.test(input);
 if((other.test(input)||!askedKjv&&/\b(?:in|from|using)\s+(?:the\s+)?(?:[a-z]+\s+){0,4}(?:translation|version)\b/i.test(input))&&(reading.test(input)||askedKjv||refs.length||contextual.test(input)))return {kind:'unsupported_translation'};
 if(!askedKjv&&!reading.test(input))return {kind:'outside'};
 if(askedKjv&&!refs.length&&!reading.test(input)&&!shortKjv&&!/\b(?:that|this|same)\s+(?:verse|scripture|passage)\b/i.test(input))return {kind:'outside'};
 if(/\d+\s*:\s*\d+\s*[-–]\s*\d+\s*:/i.test(normalize(input)))return {kind:'clarify'};
 if(refs.length===1)return {kind:'reference',...refs[0]};
 if(refs.length>1)return {kind:'clarify'};
 if(askedKjv&&(contextual.test(input)||shortKjv)){
  // Prefer the most recent explicitly named guide reference, or the
  // preceding participant reference; never guess from a topic alone.
  const prev=references(prior),recent=references(guide);
  if(recent.length)return {kind:'reference',...recent.at(-1)};
  if(prev.length===1)return {kind:'reference',...prev[0]};
  return {kind:'clarify'};
 }
 return askedKjv?{kind:'clarify'}:{kind:'outside'};
}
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
  // A direct transcript-driven lookup also covers the case when the model
  // acknowledges a KJV request but never emits a delegation event.
  if(!delegation&&!(kjv.test(input)&&['reference','clarify','unsupported_translation'].includes(result.kind)))return;
  if(!input.trim()||clock()-lastInput>12000)return;
  dispatched=true;send({input:input.trim(),guide:recentGuide,prior,delegationId:delegation});
 }
 function schedule(){clear();timer=setTimer(flush,900);}
 return {reset,observe(e){
  if(!active()){clear();return;}
  const now=clock();
  if(e.type==='session.input_transcript.delta'&&typeof e.delta==='string'&&e.delta.length){
   if(now-lastInput>2200||dispatched||lastOutput>lastInput&&now-lastInput>900){
    prior=now-lastInput<90000?input:'';input='';if(now-delegatedAt>1500||dispatched)delegation=null;dispatched=false;
   }
   input=(input+e.delta).slice(-1000);lastInput=now;
   if(delegation||kjv.test(input))schedule();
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
