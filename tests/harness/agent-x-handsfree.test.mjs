import test from 'node:test';
import assert from 'node:assert/strict';
import {createUtteranceSegmenter,createPrivateHandsFree} from '../../components/agent-x/private-handsfree.mjs';
const frame=(value=0)=>new Int16Array(960).fill(value).buffer;
const push=(s,n,value=0)=>{for(let i=0;i<n;i++)s.push(frame(value));};
test('idle silence and a brief sound never request speech or transcription',()=>{
  let starts=0,utterances=0;
  const s=createUtteranceSegmenter({onStart:()=>{starts++;return true;},onAudio:()=>utterances++});
  s.setEnabled(true);push(s,100);push(s,2,1000);push(s,30);
  assert.equal(starts,0);assert.equal(utterances,0);
});
test('sustained speech triggers immediate local interruption before a single bounded canonical WAV',async()=>{
  let starts=0;const audio=[];
  const s=createUtteranceSegmenter({onStart:()=>{starts++;return true;},onAudio:a=>audio.push(a)});
  s.setEnabled(true);push(s,5);push(s,3,1000);
  assert.equal(starts,1);assert.equal(audio.length,0);
  push(s,10,1000);push(s,18);
  assert.equal(audio.length,1);const buffer=await audio[0].arrayBuffer(),v=new DataView(buffer);
  assert.equal(v.getUint32(24,true),16000);assert.equal(v.getUint16(22,true),1);assert.equal(v.getUint32(40,true),buffer.byteLength-44);
  push(s,90,2000);assert.equal(starts,1);assert.equal(audio.length,1);
  s.setEnabled(true);push(s,3,2000);assert.equal(starts,2);
});
test('long utterance ends at existing transcription byte allowance, without repeated billing',async()=>{
  let clip;const s=createUtteranceSegmenter({onStart:()=>true,onAudio:a=>{assert.equal(clip,undefined);clip=a;}});
  s.setEnabled(true);push(s,500,1000);
  assert.ok(clip.size<=524288);assert.ok(clip.size>400000);
});
test('declined onset does not release audio',()=>{
  let clips=0;const s=createUtteranceSegmenter({onStart:()=>false,onAudio:()=>clips++});
  s.setEnabled(true);push(s,40,1000);push(s,25);assert.equal(clips,0);
});
test('permission resolved after disposal releases tracks without enabling audio',async()=>{
  let resolve,stops=0;const stream=new Promise(r=>resolve=r);
  const c=createPrivateHandsFree({onStart:()=>true,onAudio:()=>assert.fail(),onUnavailable:()=>assert.fail(),
    contextFactory:()=>({resume:async()=>{},close:async()=>{}}),getStream:()=>stream});
  const pending=c.start();await Promise.resolve();c.dispose();
  resolve({getTracks:()=>[{stop(){stops++;}}]});
  assert.equal(await pending,false);assert.equal(stops,1);
});
