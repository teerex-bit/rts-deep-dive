import test from 'node:test';
import assert from 'node:assert/strict';
import {encodePrivatePcm} from '../../components/agent-x/private-pcm.mjs';
test('native microphone samples produce canonical mono 16kHz PCM',()=>{
  const a=new Float32Array(48000).fill(.25);
  const bytes=encodePrivatePcm({numberOfChannels:2,sampleRate:48000,length:a.length,getChannelData:()=>a});
  const v=new DataView(bytes);
  assert.equal(bytes.byteLength,32044);assert.equal(v.getUint32(24,true),16000);assert.equal(v.getUint16(22,true),1);assert.equal(v.getUint32(40,true),32000);assert.equal(v.getInt16(44,true),8192);
});
test('oversized and malformed recordings are rejected',()=>{
  assert.throws(()=>encodePrivatePcm({numberOfChannels:1,sampleRate:16000,length:262123,getChannelData:()=>new Float32Array(1)}));
  assert.throws(()=>encodePrivatePcm({numberOfChannels:0,sampleRate:16000,length:100,getChannelData:()=>new Float32Array(100)}));
});
