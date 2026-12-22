// Convert native browser recording to bounded 16kHz mono PCM16 WAV; server
// independently validates the canonical header and duration.
export function encodePrivatePcm(audio){
  const channels=audio.numberOfChannels,rate=audio.sampleRate;
  if(!Number.isSafeInteger(channels)||channels<1||channels>8||!Number.isFinite(rate)||rate<8000||rate>192000||!Number.isSafeInteger(audio.length)||audio.length<1)throw new Error('Invalid audio');
  const count=Math.floor(audio.length*16000/rate);
  if(count<1||count>262122)throw new Error('Audio too long');
  const tracks=Array.from({length:channels},(_,i)=>audio.getChannelData(i));
  const buffer=new ArrayBuffer(44+count*2),view=new DataView(buffer);
  const str=(offset,s)=>{for(let i=0;i<s.length;i++)view.setUint8(offset+i,s.charCodeAt(i));};
  str(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);str(36,'data');view.setUint32(40,count*2,true);
  for(let n=0;n<count;n++){
    const at=n*rate/16000,lo=Math.floor(at),hi=Math.min(lo+1,audio.length-1),f=at-lo;
    let sample=0;for(const track of tracks){sample+=(track[lo]*(1-f)+track[hi]*f)/channels;}
    if(!Number.isFinite(sample))throw new Error('Invalid sample');
    sample=Math.max(-1,Math.min(1,sample));view.setInt16(44+2*n,Math.round(sample*(sample<0?32768:32767)),true);
  }
  return buffer;
}
