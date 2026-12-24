import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeLiveEntry,NATIVE_LIVE_PROOF_RESERVATION_MICROUSD} from '../../server/services/agent-x-native-live-entry.mjs';
const origin='https://private.example';
const sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const request=(body={sdp},from=origin)=>new Request(origin+'/api/agent-x/private/native-live',{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)});
function fixture(overrides={}){
 let calls=[];const deps={trustedOrigin:origin,authorize:async()=>true,readExcerpt:async()=>{calls.push('excerpt');return 'Approved passage.'},
  create:async config=>{calls.push(config);return {sessionId:'live_test',sdp}},...overrides};
 return {calls,deps,handle:createNativeLiveEntry(deps)};
}
test('native entry denies cross-origin, missing auth, and client-supplied curriculum before source access',async()=>{
 for(const [req,override,status] of [[request({},'https://bad.example'),{},403],[request(),{authorize:async()=>false},401],[request({sdp,approvedExcerpt:'invented'}),{},400]]){
   const f=fixture(override);assert.equal((await f.handle(req)).status,status);assert.deepEqual(f.calls,[]);
 }
});
test('authorized route uses server excerpt and model defaults; returns only SDP answer',async()=>{
 const f=fixture();const response=await f.handle(request());
 assert.equal(response.status,201);assert.deepEqual(await response.json(),{sdp});
 assert.deepEqual(f.calls,['excerpt',{sdp,approvedExcerpt:'Approved passage.'}]);
});
test('short operator test reserves five active minutes in the existing ledger',()=>{
 assert.equal(NATIVE_LIVE_PROOF_RESERVATION_MICROUSD,250000);
});
test('provider failure produces safe status without exposing exception text',async()=>{
 const f=fixture({create:async()=>{throw Error('secret error message')}});
 const response=await f.handle(request());assert.equal(response.status,503);assert.deepEqual(await response.json(),{kind:'unavailable'});
});

test('approved source failure has a distinct safe diagnostic before session creation',async()=>{
 const f=fixture({readExcerpt:async()=>{throw Error('secret source details')}});
 const response=await f.handle(request());assert.equal(response.status,503);assert.deepEqual(await response.json(),{kind:'source_unavailable'});assert.deepEqual(f.calls,[]);
});
