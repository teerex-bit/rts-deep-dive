// Server-only: bound the approved Awaken packet set, not the full RTS Vault.
export function awakenPrefill(paragraphs){
 if(!Array.isArray(paragraphs)||!paragraphs.length||paragraphs.some(p=>typeof p!=='string'))throw Error('Invalid Awaken source');
 const input=paragraphs.filter(p=>p.trim());
 if(input.join('\n\n').length>18000||input.some(p=>p.length>1450))throw Error('Awaken source exceeds reviewed bound');
 const packets=[];let packet='';
 for(const p of input){
  const next=packet?packet+'\n\n'+p:p;
  if(next.length>1450){packets.push(packet);packet=p}else packet=next;
 }
 if(packet)packets.push(packet);
 if(!packets.length||packets.length>11)throw Error('Awaken packet bound');
 return packets.map((p,i)=>({type:'session.thinking.append',delegation_id:null,content:'Approved Awaken script packet '+(i+1)+' of '+packets.length+'. Preserve source order. Headings, alternatives and guide notes are silent, except Scripture references must be spoken with the quotation.\n\n'+p})).concat([{type:'session.instructions.append',delegation_id:null,content:'The complete approved Awaken source is now available in numbered packets. Lead the transition: ask if they are ready once, then begin on natural assent. Deliver each authored spoken passage in order, with no waiting for further buffers. Speak continuously across packet boundaries; give natural room at authored check-ins, the conditional reflection and the final practice invitation. Stop when interrupted; discuss the question naturally using RTS teaching without inventing it, then return naturally. Finish the participant discussion before returning to the teaching. Resume at the start of the interrupted sentence, or one or two earlier sentences or the start of the current paragraph when needed to restore understandable context. Never resume mid-sentence; do not skip undelivered authored teaching or repeat more than needed. Do not read headings, numbered check-in alternatives as a list, or bracketed guide/application instructions. Do not invent participant responses or advance to See Clearly. End with the authored practice boundary.'}]);
}

