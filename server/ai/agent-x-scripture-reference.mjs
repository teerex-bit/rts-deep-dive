import part1 from './kjv-reference/part-1.mjs';
import part2 from './kjv-reference/part-2.mjs';
import part3 from './kjv-reference/part-3.mjs';
import part4 from './kjv-reference/part-4.mjs';
import part5 from './kjv-reference/part-5.mjs';
import part6 from './kjv-reference/part-6.mjs';
import part7 from './kjv-reference/part-7.mjs';
import part8 from './kjv-reference/part-8.mjs';
import part9 from './kjv-reference/part-9.mjs';
import part10 from './kjv-reference/part-10.mjs';
import part11 from './kjv-reference/part-11.mjs';
import {resolveScriptureRequest,validDelegationId} from "../services/agent-x-scripture-request.mjs";
const corpus=Object.freeze(Object.assign({},part1,part2,part3,part4,part5,part6,part7,part8,part9,part10,part11));
// Local public-domain reference only. No provider, network, participant
// database or arbitrary URL can be accessed by this lookup.
export function scriptureReferenceStats(){return {books:Object.keys(corpus).length,verses:Object.values(corpus).reduce((n,b)=>n+b.reduce((m,c)=>m+c.length,0),0)};}
export function lookupKjv(ref){
 const {book,chapter,first,last}=ref;
 if(!Object.hasOwn(corpus,book)||![chapter,first,last].every(Number.isSafeInteger)||chapter<1||first<1||last<first||last-first>3)return null;
 const verses=corpus[book][chapter-1];
 if(!verses||last>verses.length)return null;
 const text=verses.slice(first-1,last).join(' ');
 if(text.length>1100||/[<>]/.test(text))return null;
 return {reference:book+' '+chapter+':'+first+(last===first?'':'-'+last),text,translation:'KJV'};
}
const returnToPassage=" After addressing the participant's question, listen for any follow-up. When they are ready, resume the interrupted approved teaching at the last reliable complete sentence or paragraph, without skipping, restarting, changing the approved translation in authored teaching, or advancing. If they have since moved on or asked to stop, honor that instead of reading a stale request.";
export function scriptureInstruction(body){
 if(!body||!(body.delegationId===null||validDelegationId(body.delegationId)))return null;
 const parsed=resolveScriptureRequest(body.input,body.guide,body.prior);
 if(parsed.kind==='invalid')return null;
 // A null delegation is allowed only for a direct explicit KJV request.
 if(body.delegationId===null&&!/\b(?:k\s*\.?\s*j\s*\.?\s*v|king james(?: version)?)\b/i.test(body.input))return null;
 const found=parsed.kind==='reference'?lookupKjv(parsed):null;
 let content;
 if(found)content="Verified local King James Version reference, "+found.reference+". If the participant is still asking for this verse, identify it as King James Version and read its exact text aloud, without paraphrase, addition or omission: <say>"+found.text+"</say>. Do not confuse this reference with new RTS curriculum."+returnToPassage;
 else if(parsed.kind==='unsupported_translation')content="The requested translation is not available for verified reference. Say so honestly; offer the King James Version only if desired. Do not invent or recite the requested translation from memory."+returnToPassage;
 else if(parsed.kind==='reference'||parsed.kind==='clarify')content="No single verified bounded Bible passage could be resolved. Briefly ask for the book, chapter and verse (or a smaller range). Do not guess or promise retrieval."+returnToPassage;
 else content="No Bible lookup applies to this request. If it is about the current Formation material, respond directly using the already approved teaching and acknowledge any limits. If it is an unrelated factual question, politely say that it is outside your role as the RTS Formation guide and offer to return to the lesson. Do not claim to search the internet or promise further lookup."+returnToPassage;
 return {reference:found?.reference??null,kind:found?'found':parsed.kind==='reference'?'unavailable':parsed.kind,command:{type:'session.instructions.append',delegation_id:body.delegationId,content}};
}
