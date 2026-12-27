// Server only. A version-bound index identifies an authored paragraph. These
// reviewed exclusions are structural text, Scripture reference headings
// (spoken reference policy remains separate), optional reflection/check-ins,
// or conversational recap. No protected source text is embedded here.
const specs={
 introduction:['a9c58445dc7912c475f9a0e9ce43a15bed36c5708f4498bc3ce698741f2223f6',36,0,[0,1,2,3,4,5,17,26,27,35]],
 awaken:['0d3335a7b1e6b98049ab648f4121655aa511c5534673e767c83e02788ca218e9',70,0,[0,1,2,17,21,22,23,24,25,26,27,28,29,30,31,32,33,34,39,44,45,46,47,53,58,66,67,68,69]],
 'see-yourself':['9366aab7fb4a9bac37a84c8d8b86904b33d45dee0bbc12bda2fb934bea984915',116,0,[0,1,2,3,4,5,6,7,8,9,10,17,18,23,27,30,31,32,33,45,51,52,53,56,61,64,65,66,70,71,78,79,87,88,89,90,91,94,98,99,100,102,106,111,112,113,114,115]],
 'see-god':['5b6e543b9085dd5a7f48c93ae3ab37c86582a9826905bf79cf241512c95aecb7',81,0,[0,1,2,3,4,5,6,7,9,10,16,20,21,22,25,28,31,32,33,39,44,45,46,48,53,55,58,59,66,68,71,72,79,80]],
 'become-first':['d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',142,0,[0,1,2,3,4,5,6,7,8,10,11,22,23,24,27,30,31,32,36,40,44,45,46,47,49,50,51,52,53,54,59,62,63,64,68,69,70,71,72,73,76,88,89,90,91,92,93,106,107,109,111,113,115,117,119,123,125,127,130,133,141]],
 'become-second':['d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',118,142,[142,143,144,145,159,163,166,169,172,175,176,180,181,182,185,190,191,192,196,200,201,202,205,206,207,208,213,215,217,227,232,234,235,236,239,242,246,249,250,251,257,258]],
 join:['e79c206668b85e206e3e911851ade253d931d6ca950c767da021a9a1a6cb5e2d',105,0,[0,1,2,10,11,12,15,18,22,23,24,25,26,27,28,30,36,40,41,42,49,53,57,65,66,67,70,77,80,83,88,89,90,92,97,100]]
};
const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/[’]/g,"'").replace(/\b(can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|couldn't|wouldn't|shouldn't)\b/g,m=>({ "can't":"cannot","won't":"will not","don't":"do not","doesn't":"does not","didn't":"did not","isn't":"is not","aren't":"are not","wasn't":"was not","weren't":"were not","hasn't":"has not","haven't":"have not","hadn't":"had not","couldn't":"could not","wouldn't":"would not","shouldn't":"should not"}[m])).replace(/\b(i'm|we're|you're|they're|it's|that's|there's|he's|she's|i've|we've|you've|they've|i'll|we'll|you'll|they'll)\b/g,m=>({"i'm":"i am","we're":"we are","you're":"you are","they're":"they are","it's":"it is","that's":"that is","there's":"there is","he's":"he is","she's":"she is","i've":"i have","we've":"we have","you've":"you have","they've":"they have","i'll":"i will","we'll":"we will","you'll":"you will","they'll":"they will"}[m])).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function requiredParagraphs(source){
 const spec=specs[source?.sessionKey];
 if(!spec||source.scriptVersion!==spec[0]||!Array.isArray(source.paragraphs)||source.paragraphs.length!==spec[1])return null;
 const excluded=new Set(spec[3]);
 const required=source.paragraphs.flatMap((paragraph,index)=>excluded.has(index+spec[2])?[]:[{index,paragraph,id:source.scriptVersion+':'+source.sessionKey+':'+index}]);
 if(!required.length||required.some(p=>typeof p.paragraph!=='string'||!p.paragraph.trim()||p.paragraph.trim().startsWith('[')))return null;
 return required;
}
// Provider output transcript is evidence of generated speech, not independent
// proof of what the listener heard. Never trust prior high-water cursor claims,
// participant speech, a source prefill ACK, or a spoken claim of completion.
function guideOutput(trace,lesson){
 if(!Array.isArray(trace)||trace.length>20000)return '';
 const identity=trace.find(e=>e?.kind==='walkthrough_session');
 if(identity?.detail?.lesson!==lesson||identity.detail.voice!=='gleam')return '';
 const ready=trace.findIndex(e=>e?.kind==='buffer'&&e.detail?.kind==='complete session preloaded'&&e.detail.lesson===lesson&&Number.isInteger(e.detail.acknowledged)&&e.detail.acknowledged>0);
 if(ready<0)return '';
 // A participant utterance interrupts the proof stream. Do not allow
 // a partial paragraph to be certified by joining across the interruption.
 const blocks=[];let output='',length=0;
 for(const e of trace.slice(ready+1)){
  if(e?.kind==='session.input_transcript.delta'&&typeof e.detail==='string'&&e.detail.trim()){
   if(output)blocks.push(output);output='';continue;
  }
  if(e?.kind==='session.output_transcript.delta'&&typeof e.detail==='string'){
   const remaining=160000-length;if(remaining<=0)break;
   output+=e.detail.slice(0,remaining);length+=Math.min(remaining,e.detail.length);
  }
 }
 if(output)blocks.push(output);
 return blocks.map(text=>' '+normalize(text)+' ').join('\u0000');
}
// Traces must be oldest first. Only a complete normalized paragraph match
// advances the ordered cursor; unknown / paraphrased material stays unconfirmed.
// Do not stitch incomplete text across recording boundaries.
export function orderedCoverage(source,traces){
 const required=requiredParagraphs(source);
 if(!required||!Array.isArray(traces))return {kind:'unavailable'};
 const streams=traces.map(t=>guideOutput(t,source.sessionKey));
 let recording=0,offset=0,confirmed=0;
 for(const p of required){
  const needle=' '+normalize(p.paragraph)+' ';
  let found=false;
  for(let i=recording;i<streams.length;i++){
   const at=streams[i].indexOf(needle,i===recording?offset:0);
   if(at<0)continue;
   recording=i;offset=at+needle.length-1;found=true;break;
  }
  if(!found){
   // A new corrective instruction is justified only by a complete later
   // paragraph in the CURRENT recording after the contiguous checkpoint.
   // Missing evidence or free discussion alone is not a demonstrated jump.
   const current=streams.length-1;
   const later=current>=recording?required.slice(confirmed+1).find(next=>streams[current].includes(' '+normalize(next.paragraph)+' ',current===recording?offset:0)):undefined;
   return {kind:'missing',confirmed,total:required.length,anchor:{index:p.index,paragraph:p.paragraph},id:p.id,...(later?{gap:{laterIndex:later.index}}:{})};
  }
  confirmed++;
 }
 return {kind:'complete',confirmed,total:required.length};
}
