import {describe,it,expect} from 'vitest';
import {verifyPrivatePcmAudio} from '../../server/services/agent-x-private-audio-validation';

function wav(samples=16000){
  const bytes=new Uint8Array(44+samples*2), v=new DataView(bytes.buffer);
  const tag=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
  tag(0,'RIFF');v.setUint32(4,bytes.length-8,true);tag(8,'WAVE');tag(12,'fmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  tag(36,'data');v.setUint32(40,samples*2,true);
  return bytes;
}
const signal=()=>new AbortController().signal;
describe('private server canonical PCM verification',()=>{
  it('derives duration from samples, rounds conservatively and copies bytes',async()=>{
    const input=wav(16001);input[44]=77;
    const result=await verifyPrivatePcmAudio(input,signal());
    expect(result?.mime).toBe('audio/wav');expect(result?.durationMs).toBe(1001);
    input[44]=0;expect(result?.bytes[44]).toBe(77);
  });
  it('handles a bounded subarray without reading adjacent bytes',async()=>{
    const input=wav(8),storage=new Uint8Array(input.length+8);storage.set(input,4);
    expect(await verifyPrivatePcmAudio(storage.subarray(4,-4),signal())).toEqual({bytes:input,mime:'audio/wav',durationMs:1});
  });
  it('rejects truncated or padded bodies and forged sizes',async()=>{
    const input=wav();
    expect(await verifyPrivatePcmAudio(input.subarray(0,-1),signal())).toBeNull();
    const padded=new Uint8Array(input.length+2);padded.set(input);
    expect(await verifyPrivatePcmAudio(padded,signal())).toBeNull();
    new DataView(input.buffer).setUint32(40,2,true);
    expect(await verifyPrivatePcmAudio(input,signal())).toBeNull();
  });
  it('rejects noncanonical formats, rates and extra chunks',async()=>{
    for(const [offset,width,value] of [[16,32,18],[20,16,3],[22,16,2],[24,32,8000],[28,32,16000],[32,16,4],[34,16,8]] as const){
      const input=wav();const v=new DataView(input.buffer);
      if(width===32)v.setUint32(offset,value,true);else v.setUint16(offset,value,true);
      expect(await verifyPrivatePcmAudio(input,signal())).toBeNull();
    }
    const input=wav();input[36]=0x4a;
    expect(await verifyPrivatePcmAudio(input,signal())).toBeNull();
    expect(await verifyPrivatePcmAudio(new Uint8Array([0x1a,0x45,0xdf,0xa3]),signal())).toBeNull();
  });
  it('enforces the byte limit, nonempty samples and cancellation',async()=>{
    expect(await verifyPrivatePcmAudio(wav(262122),signal())).not.toBeNull();
    expect(await verifyPrivatePcmAudio(wav(262123),signal())).toBeNull();
    expect(await verifyPrivatePcmAudio(wav(0),signal())).toBeNull();
    const stop=new AbortController();stop.abort();
    expect(await verifyPrivatePcmAudio(wav(),stop.signal)).toBeNull();
  });
});
