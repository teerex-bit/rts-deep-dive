import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceDelivery } from '../../server/services/agent-x-voice/voice-delivery.mjs';
const make = () => createVoiceDelivery({turnId:'a',text:'First. Second.',chunks:['First. ','Second.']});
test('only exact source-preserving chunks may be played', () => {
  assert.throws(() => createVoiceDelivery({turnId:'a',text:'First. Second.',chunks:['First.','Changed.']}));
});
test('in-order acknowledged playback commits the exact text', () => {
  const d=make();
  assert.deepEqual(d.nextChunk(),{turnId:'a',index:0,text:'First. '});
  assert.equal(d.acknowledge({turnId:'a',index:0}), true);
  assert.deepEqual(d.nextChunk(),{turnId:'a',index:1,text:'Second.'});
  assert.equal(d.acknowledge({turnId:'a',index:1}), true);
  assert.equal(d.nextChunk(),null);
  assert.deepEqual(d.getResult(), {turnId:'a',state:'complete',acknowledgedChunks:2,deliveredText:'First. Second.',undeliveredText:''});
});
test('foreign turn, future index, duplicate or fractional event cannot advance', () => {
  const d=make();
  for (const e of [{turnId:'b',index:0},{turnId:'a',index:1},{turnId:'a',index:0.5}]) assert.equal(d.acknowledge(e),false);
  assert.equal(d.acknowledge({turnId:'a',index:0}),true);
  assert.equal(d.acknowledge({turnId:'a',index:0}),false);
  assert.equal(d.getResult().deliveredText,'First. ');
});
test('interruption reports only fully acknowledged chunks, rejects late events', () => {
  const d=make(); d.acknowledge({turnId:'a',index:0}); d.interrupt();
  assert.equal(d.acknowledge({turnId:'a',index:1}),false);
  assert.equal(d.nextChunk(),null);
  assert.deepEqual(d.getResult(),{turnId:'a',state:'interrupted',acknowledgedChunks:1,deliveredText:'First. ',undeliveredText:'Second.'});
});
test('interruption before playback acknowledges no teaching', () => {
  const d=make(); d.interrupt();
  assert.equal(d.getResult().deliveredText,'');
  assert.equal(d.getResult().undeliveredText,'First. Second.');
});
test('source chunks cannot be changed while live', () => {
  const chunks=['First. ','Second.']; const d=createVoiceDelivery({turnId:'a',text:chunks.join(''),chunks});
  chunks[0]='Changed.';
  assert.equal(d.nextChunk().text,'First. ');
});
