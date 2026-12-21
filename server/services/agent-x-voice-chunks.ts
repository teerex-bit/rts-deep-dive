// Deterministic exact-text splitting. Prefer punctuation/whitespace boundaries;
// never rewrite source, inject filler, strip punctuation or drop whitespace.
export function splitVoiceChunks(text:string,maxLength=300):string[] {
  if(typeof text!=='string'||!text.trim()||!Number.isSafeInteger(maxLength)||maxLength<2)throw new Error('Invalid voice reply.');
  const chunks:string[]=[];
  for(let start=0;start<text.length;){
    let end=Math.min(start+maxLength,text.length);
    if(end<text.length){
      const window=text.slice(start,end);
      const boundaries=[...window.matchAll(/[.!?](?:["'”’])?\s+|\n+/g)];
      const last=boundaries.at(-1);
      if(last&&last.index!==undefined&&last.index>maxLength/4)end=start+last.index+last[0].length;
      else{
        const space=window.search(/\s+\S*$/);
        if(space>maxLength/4)end=start+space+1;
      }
      // Avoid splitting a Unicode surrogate pair between clips.
      if(end<text.length){const before=text.charCodeAt(end-1),after=text.charCodeAt(end);if(before>=0xd800&&before<=0xdbff&&after>=0xdc00&&after<=0xdfff)end--;}
    }
    chunks.push(text.slice(start,end));start=end;
  }
  return chunks;
}
