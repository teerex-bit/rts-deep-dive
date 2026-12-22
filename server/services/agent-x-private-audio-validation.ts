// Accept only a canonical mono PCM16 WAV. Unlike compressed containers this
// profile has no decoder expansion, metadata duration, embedded streams or
// ambiguous chunk boundaries. All samples are directly represented by bytes.
// Compressed MediaRecorder formats remain disabled until a bounded decoder
// is available or the browser produces this exact PCM profile.
export async function verifyPrivatePcmAudio(input:Uint8Array,signal:AbortSignal){
  if(signal.aborted||input.byteLength<46||input.byteLength>524288)return null;
  // Take ownership before inspecting or returning bytes.
  const bytes=new Uint8Array(input);
  const view=new DataView(bytes.buffer);
  const tag=(offset:number,value:string)=>[...value].every((c,i)=>bytes[offset+i]===c.charCodeAt(0));
  if(!tag(0,'RIFF')||!tag(8,'WAVE')||!tag(12,'fmt ')||!tag(36,'data'))return null;
  if(view.getUint32(4,true)!==bytes.length-8||
     view.getUint32(16,true)!==16||
     view.getUint16(20,true)!==1||
     view.getUint16(22,true)!==1||
     view.getUint32(24,true)!==16000||
     view.getUint32(28,true)!==32000||
     view.getUint16(32,true)!==2||
     view.getUint16(34,true)!==16)return null;
  const dataBytes=view.getUint32(40,true);
  if(dataBytes!==bytes.length-44||dataBytes<2||dataBytes%2!==0)return null;
  const durationMs=Math.ceil(dataBytes/32);
  if(durationMs>20000||signal.aborted)return null;
  return {bytes,mime:'audio/wav' as const,durationMs};
}
