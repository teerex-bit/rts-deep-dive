// Private pilot only. Source must be the already digest-validated approved
// snapshot from the authenticated server; no authored content or user data
// is embedded in this repository.
import {createHash} from 'node:crypto';
import {splitRetry,joinVerifiedWavs} from './private-voice-session.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');
const model='gpt-live-1.1',voice='vesper';
const headings=['Approved introduction — spoken text',
  "The Person We've Become — approved spoken text",
  'A Moment to Notice — approved spoken text'];
const endMarker='[End of approved Formation introduction. Continue with RTS Formation Guided Script — Awaken. Do not read this note aloud.]';
export function introSpokenText(source){
  if(source?.sessionKey!=='introduction'||!/^[a-f0-9]{64}$/.test(source.scriptVersion)||
     !Array.isArray(source.paragraphs)||!source.paragraphs.every(p=>typeof p==='string'))return null;
  const paragraphs=source.paragraphs.map(p=>p.trim());
  const markers=[...headings,endMarker].map(marker=>{
    const indices=paragraphs.flatMap((p,i)=>p===marker?[i]:[]);
    return indices.length===1?indices[0]:-1;
  });
  if(markers.some((i,n)=>i<0||(n&&i<=markers[n-1]))||paragraphs.slice(markers.at(-1)+1).some(Boolean))return null;
  const spoken=[];
  for(let i=0;i<headings.length;i++){
    const section=paragraphs.slice(markers[i]+1,markers[i+1]).filter(p=>p&&!p.startsWith('['));
    if(!section.length)return null;
    spoken.push(...section);
  }
  return spoken.join('\n\n');
}
function validWav(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<46||bytes.length>1_700_044)return false;
  const b=Buffer.from(bytes);
  return b.toString('ascii',0,4)==='RIFF'&&b.readUInt32LE(4)===b.length-8&&
    b.toString('ascii',8,16)==='WAVEfmt '&&b.readUInt32LE(16)===16&&b.readUInt16LE(20)===1&&
    b.readUInt16LE(22)===1&&b.readUInt32LE(24)===24000&&b.readUInt32LE(28)===48000&&
    b.readUInt16LE(32)===2&&b.readUInt16LE(34)===16&&b.toString('ascii',36,40)==='data'&&
    b.readUInt32LE(40)===b.length-44&&(b.length-44)%2===0;
}
// readVerified is a server-only protected storage adapter. A lookup is
// allowed only by digest of an exact approved spoken chunk. Cache absence
// or mismatch never authorizes bytes; the ordinary live path handles misses.
export function createPreparedIntroductionAudio(source,splitChunks,readVerified){
  const text=introSpokenText(source);
  if(!text)return async()=>null;
  const allowed=new Set(splitChunks('Welcome back.\n\n'+text).map(chunk=>chunk.trim()));
  return async(expected)=>{
    if(typeof expected!=='string'||!allowed.has(expected.trim()))return null;
    const key={scriptVersion:source.scriptVersion,voice,model,textHash:digest(expected.trim())};
    try{
      const row=await readVerified(key);
      if(!row||row.verified!==true||Object.entries(key).some(([k,v])=>row[k]!==v)||
         !validWav(row.bytes)||digest(row.bytes)!==row.audioHash)return null;
      return {kind:'success',verified:true,transcript:expected,bytes:row.bytes.slice()};
    }catch{return null;}
  };
}

// Catalog is built at runtime from the exact protected approved snapshot.
// No visitor input may enter it. Trim separators for the spoken asset only.
export function preparedIntroductionCatalog(source,splitChunks){
  const text=introSpokenText(source);
  if(!text)return [];
  const unique=new Map();
  for(const chunk of splitChunks('Welcome back.\n\n'+text)){
    const spoken=chunk.trim(),textHash=digest(spoken);
    if(!spoken||spoken.length>300)return [];
    unique.set(textHash,{text:spoken,scriptVersion:source.scriptVersion,voice,model,textHash});
  }
  return [...unique.values()];
}
export async function preparedIntroductionOpening(source,splitChunks,mode,listHashes){
  if(mode!=='welcome-back-and-restart')return null;
  const catalog=preparedIntroductionCatalog(source,splitChunks);
  if(!catalog.length)return null;
  try{
    const present=new Set(await listHashes());
    if(catalog.every(item=>present.has(item.textHash)))return 'Welcome back.\n\n'+introSpokenText(source);
  }catch{}
  return null;
}
// One explicit operator operation prepares at most one missing exact clip.
// Each dispatch has a separate existing budget reservation; no client text,
// actor IDs or arbitrary render targets are accepted by this contract.
export async function prepareNextIntroductionClip({source,splitChunks,listHashes,authorize,reserve,render,store}){
  const catalog=preparedIntroductionCatalog(source,splitChunks);
  if(!catalog.length)return {kind:'unavailable'};
  if(!await authorize())return {kind:'authentication_required'};
  const present=new Set(await listHashes());
  const missing=catalog.filter(item=>!present.has(item.textHash));
  if(!missing.length)return {kind:'ready',total:catalog.length,remaining:0};
  const {text,...key}=missing[0];
  // Match the regular verified live recovery path: one whole attempt,
  // then only an explicitly retryable render may get a bounded recovery.
  // Each fragment is independently authorized, reserved and settled.
  const attempt=async expected=>{
    const reservation=await reserve(expected);
    if(!reservation)return {control:{kind:'budget_blocked'}};
    if(!await authorize()){
      try{await reservation.settle({kind:'not_dispatched',usage:null});}catch{return {control:{kind:'accounting_error'}};}
      return {control:{kind:'authentication_required'}};
    }
    let result;
    try{result=await render(expected);}catch{result={kind:'provider_error'};}
    try{await reservation.settle({kind:result.kind,usage:result.usage??null});}catch{return {control:{kind:'accounting_error'}};}
    if(!await authorize())return {control:{kind:'authentication_required'}};
    return {result};
  };
  const verified=(result,expected)=>result.kind==='success'&&result.verified===true&&
    result.diagnostic!==true&&result.transcript===expected&&validWav(result.bytes);
  const first=await attempt(text);
  if(first.control)return first.control;
  let result=first.result;
  if(result.kind==='provider_error'&&result.retryable===true){
    const fragments=result.splitWavRetry===true?splitRetry(text):null;
    if(fragments){
      const parts=[];
      for(const fragment of fragments){
        const recovered=await attempt(fragment);
        if(recovered.control)return recovered.control;
        if(!verified(recovered.result,fragment))return {kind:'voice_unavailable'};
        parts.push(recovered.result.bytes);
      }
      try{result={kind:'success',verified:true,transcript:text,bytes:joinVerifiedWavs(parts)};}
      catch{return {kind:'voice_unavailable'};}
    }else{
      const recovered=await attempt(text);
      if(recovered.control)return recovered.control;
      result=recovered.result;
    }
  }
  if(!verified(result,text))return {kind:'voice_unavailable'};
  if(!await authorize())return {kind:'authentication_required'};
  await store({...key,verified:true,audioHash:digest(result.bytes),bytes:result.bytes});
  return {kind:'prepared',total:catalog.length,remaining:missing.length-1};
}

// Operator-only diagnostic for the next missing fixed source clip. One
// reservation, no retry and no cache write. Return rejected evidence only
// after independent transcription and a fresh authorization check.
export async function diagnoseNextIntroductionClip({source,splitChunks,listHashes,authorize,reserve,render,readEvidence}){
  const catalog=preparedIntroductionCatalog(source,splitChunks);
  if(!catalog.length)return {kind:'unavailable'};
  if(!await authorize())return {kind:'authentication_required'};
  const present=new Set(await listHashes());
  const missing=catalog.find(item=>!present.has(item.textHash));
  if(!missing)return {kind:'ready',total:catalog.length,remaining:0};
  const {text}=missing;
  const reservation=await reserve(text);
  if(!reservation)return {kind:'budget_blocked'};
  if(!await authorize()){
    try{await reservation.settle({kind:'not_dispatched',usage:null});}catch{return {kind:'accounting_error'};}
    return {kind:'authentication_required'};
  }
  let result;
  try{result=await render(text);}catch{result={kind:'provider_error'};}
  try{await reservation.settle({kind:result.kind,usage:result.usage??null});}catch{return {kind:'accounting_error'};}
  if(!await authorize())return {kind:'authentication_required'};
  const evidence=readEvidence();
  if(!evidence||typeof evidence.transcript!=='string'||evidence.transcript.length>3000||
     typeof evidence.matches!=='boolean'||!validWav(evidence.bytes))return {kind:'voice_unavailable'};
  return {kind:'diagnostic',expected:text,transcribed:evidence.transcript,matched:evidence.matches,
    audioBase64:Buffer.from(evidence.bytes).toString('base64')};
}
