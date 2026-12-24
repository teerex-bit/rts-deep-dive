// Private pilot only. Source must be the already digest-validated approved
// snapshot from the authenticated server; no authored content or user data
// is embedded in this repository.
import {createHash} from 'node:crypto';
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
