// Display-only pagination of the live transcript. The recording and the complete
// recent transcript for Founder Correction remain independent.
const wordCount=text=>text.trim().match(/\S+/g)?.length??0;
const soft=48,hard=90;
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('en',{granularity:'sentence'}):null;
function sentenceEnds(text){
 if(segmenter)return Array.from(segmenter.segment(text),s=>s.index+s.segment.length).slice(0,-1);
 return Array.from(text.matchAll(/[.!?]["'”’)]*\s+(?=\S)/g),m=>m.index+m[0].length);
}
function nextBreak(text){
 // A real paragraph delimiter wins, but keep the old page until new speech arrives.
 const paragraphs=Array.from(text.matchAll(/\n[\t ]*\n[\t \r\n]*(?=\S)/g),m=>m.index+m[0].length);
 const sentences=sentenceEnds(text).filter(i=>wordCount(text.slice(0,i))>=soft&&text.slice(i).trim());
 const natural=[...paragraphs,...sentences].sort((a,b)=>a-b)[0];
 if(natural&&wordCount(text.slice(0,natural))<=hard)return natural;
 if(wordCount(text)<=hard)return null;
 // Exceptionally long uninterrupted sentences: prefer a clause boundary, so the
 // page cannot turn into an unbounded scrolling wall of text.
 const clauses=Array.from(text.matchAll(/[,;:—]\s+(?=\S)/g),m=>m.index+m[0].length).filter(i=>{const n=wordCount(text.slice(0,i));return n>=soft&&n<=hard});
 if(clauses.length)return clauses[0];
 const words=Array.from(text.matchAll(/\S+\s+/g));
 return words[hard-1]?words[hard-1].index+words[hard-1][0].length:null;
}
export function advanceGuidePage(previous,delta){
 if(typeof delta!=='string'||!delta)return previous;
 let text=(previous??'')+delta,boundary;
 while((boundary=nextBreak(text))!==null&&boundary>0&&text.slice(boundary).trim())text=text.slice(boundary).trimStart();
 return text;
}
