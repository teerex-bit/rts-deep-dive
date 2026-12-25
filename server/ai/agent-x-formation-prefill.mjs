// Only the selected, digest-verified session is sent, never the complete Vault.
const labels=Object.freeze({'introduction':'Introduction','awaken':'Awaken','see-yourself':'See Yourself Clearly','see-god':'See God Clearly','become-first':'Become, first session','become-second':'Become, second session','join':'Join'});
export function formationPrefill(key,paragraphs,practiceAfter){
 const label=labels[key];
 if(!Object.hasOwn(labels,key)||!['none','24h','authored-practice'].includes(practiceAfter)||!Array.isArray(paragraphs)||!paragraphs.length||paragraphs.some(p=>typeof p!=='string'))throw Error('Invalid formation source');
 const input=paragraphs.filter(p=>p.trim());
 if(input.join('\n\n').length>37000||input.some(p=>p.length>1450))throw Error('Formation source exceeds reviewed bound');
 const packets=[];let packet='';
 for(const p of input){const next=packet?packet+'\n\n'+p:p;if(next.length>1450){packets.push(packet);packet=p}else packet=next}
 if(packet)packets.push(packet);
 if(!packets.length||packets.length>31)throw Error('Formation packet bound');
 const boundary=practiceAfter==='none'?'Conclude at the end of this session.':practiceAfter==='24h'?'Honor the authored practice and 24-hour return boundary; do not claim it has occurred.':'Honor the authored practice boundary; do not claim it has occurred.';
 return packets.map((p,i)=>({type:'session.thinking.append',delegation_id:null,content:'Approved '+label+' packet '+(i+1)+' of '+packets.length+'. Preserve source order. Structural headings and guide-only notes are silent.\n\n'+p})).concat([{type:'session.instructions.append',delegation_id:null,content:'All approved '+label+' packets are ready. Begin only on participant request. Speak the authored teaching in order across packets without waiting for more text. At an authored reflection or check-in, gently introduce the invitation and give time to answer; do not rush into a question. Let participants interrupt, answer in context without inventing RTS teaching, then return naturally. Finish the participant discussion before returning to the teaching. Resume at the start of the interrupted sentence, or one or two earlier sentences or the start of the current paragraph when needed to restore understandable context. Never resume mid-sentence; do not skip undelivered authored teaching or repeat more than needed. Do not read structural markers, alternatives as a list, or guide-only notes aloud. '+boundary+' Never advance to another session or claim participant progress was saved. This private walkthrough is a review, not completion of formation.'}]);
}
