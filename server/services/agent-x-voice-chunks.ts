// Deterministic exact-text splitting; preserve authored characters and paragraph boundaries.
export function splitVoiceChunks(text:string,maxLength=300):string[]{
  if(typeof text!=='string'||!text.trim()||!Number.isSafeInteger(maxLength)||maxLength<2)throw new Error('Invalid voice reply.');
  const chunks:string[]=[];
  // A clip must not cross a blank-line paragraph boundary. Preserve all
  // separators in the preceding paragraph; do not rewrite spoken text.
  const ends=[...text.matchAll(/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/g)].map(m=>(m.index??0)+m[0].length);
  ends.push(text.length);
  let boundary=0;
  for(let start=0;start<text.length;){
    while(ends[boundary]<=start)boundary++;
    const paragraphEnd=ends[boundary]??text.length;
    let end=Math.min(start+maxLength,paragraphEnd);
    if(end<paragraphEnd){
      const window=text.slice(start,end);
      const boundaries=[...window.matchAll(/[.!?](?:["'”’])?\s+|\n+/g)];
      const last=boundaries.at(-1);
      if(last&&last.index!==undefined&&last.index>maxLength/4)end=start+last.index+last[0].length;
      else{
        const space=window.search(/\s+\S*$/);
        if(space>maxLength/4)end=start+space+1;
      }
      // A paragraph separator may straddle the exact clip limit. Avoid a
      // separate whitespace-only audio request by leaving the final spoken
      // word with that separator instead, while retaining every character.
      if(end<paragraphEnd&&!text.slice(end,paragraphEnd).trim()){
        const incomplete=text.slice(start,end).match(/\s+(\S+)\s*$/);
        const lastWord=incomplete?.[1];
        if(lastWord&&incomplete.index!==undefined){
          const beforeWord=start+incomplete.index+incomplete[0].indexOf(lastWord);
          if(beforeWord>start&&paragraphEnd-beforeWord<=maxLength)end=beforeWord;
        }
      }
      if(end<text.length){
        const before=text.charCodeAt(end-1),after=text.charCodeAt(end);
        if(before>=0xd800&&before<=0xdbff&&after>=0xdc00&&after<=0xdfff)end--;
      }
    }
    chunks.push(text.slice(start,end));start=end;
  }
  return chunks;
}
