import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RecordingBackup,recoverLatest,backupSetupMessage} from '../app/sai/native-live-buffer-probe/backup.ts';

const data=new Map(), ranges=[], headersRead=[];
let failures=0;
globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper})};
globalThis.indexedDB={open(){
 const request={result:{close(){},transaction(){
  let pending=0;
  const tx={error:null,objectStore(){return {
   put(row){return run(()=>{if(failures){failures--;throw new DOMException('failure','QuotaExceededError')}data.set(row.key,row);return row.key})},
   get(key){return run(()=>{headersRead.push(key);return data.get(key)})},
   getAll(range){return run(()=>{ranges.push(range);return [...data.values()].filter(r=>r.key>=range.lower&&r.key<=range.upper)})},
   index(){return {getAllKeys(owner){return run(()=>[...data.values()].filter(r=>r.owner===owner).map(r=>r.key))}}}
  }}};
  function run(fn){pending++;const req={};queueMicrotask(()=>{try{req.result=fn();req.onsuccess?.()}catch(e){tx.error=e;tx.onabort?.();return}if(!--pending)tx.oncomplete?.()});return req}
  return tx;
 }}};
 queueMicrotask(()=>request.onsuccess?.());return request;
}};
const row=(owner,id,at,seq,audio)=>({key:owner+':'+id+':'+seq,owner,id,at,seq,mime:'audio/webm',...(audio?{audio:new Blob([audio]),trace:'[]'}:{})});

test('recovery ignores empty restart, isolates owner and recording, and avoids unnecessary audio assembly',async()=>{
 for(const r of [row('a','old',1,-1),row('a','old',1,0,'old'),row('b','other',99,-1),row('b','other',99,0,'private'),row('a','saved',2,-1),row('a','saved',2,0,'saved'),row('a','failed',3,-1)])data.set(r.key,r);
 const result=await recoverLatest('a',false,false);
 assert.equal(result.id,'saved');assert.equal(result.audio.size,0);assert.equal(result.rows.length,2);
 assert.deepEqual(ranges.map(r=>r.lower),['a:failed:','a:saved:']);
 assert.ok(headersRead.every(k=>k.startsWith('a:')&&k.endsWith(':-1')));
 assert.equal(await (await recoverLatest('a')).audio.text(),'saved');
 assert.equal(data.size,7);
});
test('device initialization transient failure retries; permanent failure identifies device; server failure identifies HTTP status',async()=>{
 const prior=globalThis.fetch;
 try{
  globalThis.fetch=async()=>new Response('{}',{status:200});
  failures=1;await new RecordingBackup('a','audio/webm',()=>{}).begin();
  failures=2;await assert.rejects(new RecordingBackup('a','audio/webm',()=>{}).begin(),e=>backupSetupMessage(e)==='device backup: QuotaExceededError');
  globalThis.fetch=async()=>new Response(JSON.stringify({kind:'authentication_required'}),{status:401});
  await assert.rejects(new RecordingBackup('a','audio/webm',()=>{}).begin(),e=>backupSetupMessage(e)==='server backup: HTTP 401 (authentication_required)');
 }finally{globalThis.fetch=prior}
});
test('sync reads only the current recording',async()=>{
 const prior=globalThis.fetch;const start=ranges.length;
 try{
  globalThis.fetch=async()=>new Response(JSON.stringify({nextSeq:0}),{status:200});
  const b=new RecordingBackup('a','audio/webm',()=>{});await b.begin();await b.sync();
  assert.deepEqual(ranges.slice(start).map(r=>r.lower),['a:'+b.id+':']);
 }finally{globalThis.fetch=prior}
});
