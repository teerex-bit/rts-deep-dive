import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openPrivateVoiceSession } from '../../server/services/agent-x-voice/private-voice-session.mjs';
function fixture(extra={}) {
  let actor = {actorId:'a',revision:1}, reservations=0, settlements=0, renders=0, prepares=[];
  const commits=[];
  const deps={enabled:true,deployment:'preview',
    authorize:async handle => handle==='owned'?actor:null,
    guide:{
      async prepare(identity,event) {
        prepares.push({identity,event});
        return {kind:'prepared',turnId:'t'+prepares.length,text:'First. Second.',chunks:['First. ','Second.']};
      },
      async commitDelivery(identity,delivery) { commits.push({identity,delivery}); }
    },
    budget:{async reserve(){reservations++; return {async settle(){settlements++;}};}},
    renderer:{async render(text){renders++;return {kind:'success',verified:true,transcript:text,usage:{x:1},bytes:Uint8Array.from([1,2])};}},
    ...extra
  };
  return {deps,commits,prepares, counts:()=>({reservations,settlements,renders}), switchActor:a=>{actor=a;}};
}
async function ready(f) {return openPrivateVoiceSession({handle:'owned',consent:true},f.deps);}
test('production/private disabled, no consent or missing owner fails before guide/provider',async()=>{
  for(const f of [fixture({deployment:'production'}),fixture({enabled:false})]) assert.deepEqual(await ready(f),{kind:'disabled'});
  const f=fixture();
  assert.deepEqual(await openPrivateVoiceSession({handle:'owned',consent:false},f.deps),{kind:'consent_required'});
  assert.deepEqual(await openPrivateVoiceSession({handle:'foreign',consent:true},f.deps),{kind:'authentication_required'});
  assert.deepEqual(f.counts(),{reservations:0,settlements:0,renders:0});
  assert.equal(f.prepares.length,0);
});
test('guide-owned opening, no fake input, render and ack exact sequential chunks',async()=>{
  const f=fixture(), s=await ready(f); assert.equal(s.kind,'ready');
  assert.deepEqual(await s.begin('opening-1'),{kind:'ready',turnId:'t1'});
  assert.deepEqual(f.prepares[0].event,{kind:'opening',inputId:'opening-1'});
  assert.deepEqual(await s.acknowledge({turnId:'t1',index:0}),{kind:'invalid_ack'});
  assert.equal((await s.render({turnId:'t1',index:0})).kind,'audio');
  assert.equal((await s.render({turnId:'t1',index:0})).kind,'audio');
  assert.deepEqual(f.counts(),{reservations:1,settlements:1,renders:1});
  assert.deepEqual(await s.acknowledge({turnId:'t1',index:0}),{kind:'acknowledged'});
  assert.equal((await s.render({turnId:'t1',index:1})).kind,'audio');
  assert.deepEqual(await s.acknowledge({turnId:'t1',index:1}),{kind:'delivered'});
  assert.equal(f.commits[0].delivery.deliveredText,'First. Second.');
  assert.equal(f.commits[0].delivery.undeliveredText,'');
});
test('interrupt, reject late ack, pass only heard prefix back to guide before participant next turn',async()=>{
  const f=fixture(), s=await ready(f);
  await s.begin('opening-1'); await s.render({turnId:'t1',index:0}); await s.acknowledge({turnId:'t1',index:0});
  await s.render({turnId:'t1',index:1});
  assert.deepEqual(await s.interrupt(),{kind:'interrupted'});
  assert.deepEqual(await s.acknowledge({turnId:'t1',index:1}),{kind:'invalid_ack'});
  assert.deepEqual(f.commits[0].delivery,{turnId:'t1',state:'interrupted',deliveredText:'First. ',undeliveredText:'Second.'});
  assert.deepEqual(await s.submit({inputId:'speech-2',transcript:'What does first mean?'}),{kind:'ready',turnId:'t2'});
  assert.equal(f.prepares[1].event.transcript,'What does first mean?');
  assert.deepEqual(await s.submit({inputId:'speech-3',transcript:'another'}),{kind:'pending_delivery'});
});
test('wrong account or stale revision sees no clip and no further spend',async()=>{
  for(const changed of [{actorId:'b',revision:1},{actorId:'a',revision:2}]){
    const f=fixture(),s=await ready(f);await s.begin('opening-1');f.switchActor(changed);
    assert.deepEqual(await s.render({turnId:'t1',index:0}),{kind:'authentication_required'});assert.equal(f.counts().renders,0);
  }
});
test('budget refused before render; unknown provider still settles, no false playback',async()=>{
  let attempts=0, settled=[];
  const f=fixture({budget:{async reserve(){attempts++;return attempts===1?null:{async settle(x){settled.push(x)}};}},renderer:{async render(){throw new Error('unknown')}}});
  const s=await ready(f);await s.begin('opening-1');
  assert.deepEqual(await s.render({turnId:'t1',index:0}),{kind:'budget_blocked'});
  assert.deepEqual(await s.render({turnId:'t1',index:0}),{kind:'voice_unavailable'});
  assert.deepEqual(settled,[{kind:'provider_error',usage:null}]);assert.equal(f.commits[0].delivery.deliveredText,'');
});
test('paraphrased or unverified rendering refused rather than spoken',async()=>{
  for(const rendering of [{verified:true,transcript:'reworded'},{verified:false,transcript:'First. '}]){
    const f=fixture({renderer:{async render(){return {...rendering,kind:'success',bytes:Uint8Array.from([1])}}}});
    const s=await ready(f);await s.begin('opening-1');
    assert.deepEqual(await s.render({turnId:'t1',index:0}),{kind:'voice_unavailable'});
    assert.equal(f.commits[0].delivery.deliveredText,'');
  }
});
test('interruption while provider renders does not leak clip or avoid settlement',async()=>{
  let release, called=false;
  const f=fixture({renderer:{async render(text){called=true; await new Promise(r=>release=r);return{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([1])}}}});
  const s=await ready(f);await s.begin('opening-1');
  const pending=s.render({turnId:'t1',index:0});
  while(!called) await new Promise(r=>setImmediate(r));
  assert.deepEqual(await s.interrupt(),{kind:'interrupt_pending'});release();
  assert.deepEqual(await pending,{kind:'interrupted'});
  assert.equal(f.counts().settlements,1);assert.equal(f.commits[0].delivery.deliveredText,'');
});
test('duplicate participant input rejected after delivery without model repeat, close erases live session',async()=>{
  const f=fixture(),s=await ready(f);await s.submit({inputId:'u1',transcript:'Hello'});await s.interrupt();
  assert.deepEqual(await s.submit({inputId:'u1',transcript:'Hello'}),{kind:'duplicate'});
  assert.equal(f.prepares.length,1);assert.deepEqual(await s.close(),{kind:'closed'});
  assert.deepEqual(await s.begin('another'),{kind:'authentication_required'});
});
test('interrupt during budget reservation prevents provider dispatch yet settles unused reservation',async()=>{
  let release,called=false;const settled=[];
  const f=fixture({budget:{async reserve(){called=true;await new Promise(r=>release=r);return{async settle(x){settled.push(x)}}}}});
  const s=await ready(f);await s.begin('opening-1');const pending=s.render({turnId:'t1',index:0});
  while(!called) await new Promise(r=>setImmediate(r));
  assert.deepEqual(await s.interrupt(),{kind:'interrupt_pending'});release();
  assert.deepEqual(await pending,{kind:'interrupted'});assert.equal(f.counts().renders,0);
  assert.deepEqual(settled,[{kind:'not_dispatched',usage:null}]);
});
test('repeated opening rejected, close during in-flight rendering cannot claim closed',async()=>{
  let release,called=false;const f=fixture({renderer:{async render(text){called=true;await new Promise(r=>release=r);return{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([1])}}}});
  const s=await ready(f);await s.begin('opening-1');
  assert.deepEqual(await s.begin('opening-2'),{kind:'opening_not_available'});
  const pending=s.render({turnId:'t1',index:0});
  while(!called)await new Promise(r=>setImmediate(r));
  assert.deepEqual(await s.close(),{kind:'busy'});await s.interrupt();release();await pending;
  assert.deepEqual(await s.close(),{kind:'closed'});assert.equal(f.commits.length,1);
});

test('standalone interruption commands stop playback without becoming guide input; resume is distinct',async()=>{
 const f=fixture(),s=await ready(f);
 await s.begin('opening-1');
 const first=await s.render({turnId:'t1',index:0});
 assert.equal(first.text,'First. ');
 await s.acknowledge({turnId:'t1',index:0});
 const second=await s.render({turnId:'t1',index:1});
 assert.equal(second.text,'Second.');
 assert.deepEqual(await s.submit({inputId:'pause-1',transcript:'Hold on!'}),{kind:'interrupted'});
 assert.equal(f.prepares.length,1);
 assert.equal(f.commits[0].delivery.undeliveredText,'Second.');
 assert.deepEqual(await s.acknowledge({turnId:'t1',index:1}),{kind:'invalid_ack'});
 assert.deepEqual(await s.submit({inputId:'resume-1',transcript:'Continue.'}),{kind:'ready',turnId:'t2'});
 assert.deepEqual(f.prepares[1].event,{kind:'resume',inputId:'resume-1'});
 assert.deepEqual(await s.submit({inputId:'pause-2',transcript:'Pause'}),{kind:'interrupted'});
 assert.deepEqual(await s.submit({inputId:'question',transcript:'Why should I pause before reacting?'}),{kind:'ready',turnId:'t3'});
 assert.deepEqual(f.prepares[2].event,{kind:'participant',inputId:'question',transcript:'Why should I pause before reacting?'});
});

test('bounded lookahead overlaps playback, permits current ack, never acknowledges future clip early',async()=>{
 let release,called=false;
 const f=fixture({renderer:{async render(text){if(text==='Second.'){called=true;await new Promise(r=>release=r);}return{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([1])};}}});
 const s=await ready(f);await s.begin('opening-1');
 assert.equal((await s.render({turnId:'t1',index:1})).kind,'stale_chunk');
 const first=await s.render({turnId:'t1',index:0});assert.equal(first.hasNext,true);
 const pending=s.render({turnId:'t1',index:1});
 while(!called)await new Promise(r=>setImmediate(r));
 assert.deepEqual(await s.acknowledge({turnId:'t1',index:1}),{kind:'invalid_ack'});
 assert.deepEqual(await s.acknowledge({turnId:'t1',index:0}),{kind:'acknowledged'});
 release();const second=await pending;assert.equal(second.hasNext,false);
 assert.deepEqual(await s.acknowledge({turnId:'t1',index:1}),{kind:'delivered'});
 assert.equal(f.commits[0].delivery.deliveredText,'First. Second.');
});
test('interrupt during lookahead retains only acknowledged prefix and settles reserved spend',async()=>{
 let release,called=false;
 const f=fixture({renderer:{async render(text){if(text==='Second.'){called=true;await new Promise(r=>release=r);}return{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([1])};}}});
 const s=await ready(f);await s.begin('opening-1');await s.render({turnId:'t1',index:0});
 const pending=s.render({turnId:'t1',index:1});while(!called)await new Promise(r=>setImmediate(r));
 await s.acknowledge({turnId:'t1',index:0});
 assert.deepEqual(await s.interrupt(),{kind:'interrupt_pending'});release();
 assert.deepEqual(await pending,{kind:'interrupted'});assert.equal(f.commits[0].delivery.deliveredText,'First. ');
 assert.equal(f.counts().settlements,2);
});

test('failed lookahead never invalidates still-playing verified predecessor',async()=>{
 const f=fixture({renderer:{async render(text){return text==='Second.'?{kind:'provider_error'}:{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([1])};}}});
 const s=await ready(f);await s.begin('opening-1');await s.render({turnId:'t1',index:0});
 assert.deepEqual(await s.render({turnId:'t1',index:1}),{kind:'voice_unavailable'});
 assert.deepEqual(await s.acknowledge({turnId:'t1',index:0}),{kind:'acknowledged'});
 assert.deepEqual(await s.interrupt(),{kind:'interrupted'});
 assert.equal(f.commits[0].delivery.deliveredText,'First. ');
});


test('explicit private diagnostic only plays unverified captured audio inside its bounded window',async()=>{
  for(const [until,marked,expected] of [[Date.now()+60_000,true,'audio'],[Date.now()-1,true,'voice_unavailable'],[Date.now()+7_200_000,true,'voice_unavailable'],[Date.now()+60_000,false,'voice_unavailable'],[undefined,true,'voice_unavailable']]){
    const f=fixture({renderer:{diagnosticUntil:until,async render(text){return {kind:'success',verified:false,diagnostic:marked,transcript:text,bytes:Uint8Array.from([1,2])};}}});
    const s=await ready(f);await s.begin('diagnostic');
    assert.equal((await s.render({turnId:'t1',index:0})).kind,expected);
  }
});

test('retryable voice mismatch receives exactly one separately reserved and settled retry',async()=>{
  const events=[];let attempts=0;
  const f=fixture({
    budget:{async reserve(){events.push('reserve');return{async settle(x){events.push(x.kind)}}}},
    renderer:{async render(text){events.push('render');return ++attempts===1?{kind:'provider_error',retryable:true}:{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([1]),usage:{x:1}}}}
  });
  const s=await ready(f);await s.begin('open');
  const clip=await s.render({turnId:'t1',index:0});assert.equal(clip.kind,'audio');
  assert.deepEqual(events,['reserve','render','provider_error','reserve','render','success']);
  assert.equal((await s.acknowledge({turnId:'t1',index:0})).kind,'acknowledged');
});
test('repeated wording failure exhausts one retry, never delivers or acknowledges the failed clip',async()=>{
  let attempts=0;const f=fixture({renderer:{async render(){attempts++;return {kind:'provider_error',retryable:true};}}});
  const s=await ready(f);await s.begin('open');assert.equal((await s.render({turnId:'t1',index:0})).kind,'voice_unavailable');
  assert.equal(attempts,2);assert.equal(f.counts().reservations,2);assert.equal(f.counts().settlements,2);assert.equal(f.commits[0].delivery.deliveredText,'');
});
test('retry does not dispatch without another budget reservation',async()=>{
  let attempts=0,reserved=0;const settlement=[];
  const f=fixture({budget:{async reserve(){return ++reserved===1?{async settle(x){settlement.push(x.kind)}}:null}},renderer:{async render(){attempts++;return {kind:'provider_error',retryable:true};}}});
  const s=await ready(f);await s.begin('open');assert.equal((await s.render({turnId:'t1',index:0})).kind,'budget_blocked');
  assert.equal(attempts,1);assert.equal(reserved,2);assert.deepEqual(settlement,['provider_error']);
  assert.equal((await s.interrupt()).kind,'interrupted');assert.equal(f.commits[0].delivery.deliveredText,'');
});
test('participant interrupt during second reservation prevents the retry dispatch',async()=>{
  let attempts=0,reserved=0,release;const settlement=[];
  const f=fixture({budget:{async reserve(){if(++reserved===2)await new Promise(r=>release=r);return {async settle(x){settlement.push(x.kind)}}}},renderer:{async render(){attempts++;return {kind:'provider_error',retryable:true};}}});
  const s=await ready(f);await s.begin('open');const pending=s.render({turnId:'t1',index:0});
  while(!release)await new Promise(r=>setImmediate(r));
  assert.equal((await s.interrupt()).kind,'interrupt_pending');release();
  assert.equal((await pending).kind,'interrupted');assert.equal(attempts,1);assert.deepEqual(settlement,['provider_error','not_dispatched']);assert.equal(f.commits[0].delivery.deliveredText,'');
});


test('actual word mismatch recovers with independently verified exact half passages and three settled reservations',async()=>{
 const text='Notice the ordinary moments of your morning. Invite God into those moments with you.';
 const left='Notice the ordinary moments of your morning. ',right='Invite God into those moments with you.';
 const {pcmWav}=await import('../../server/services/agent-x-live-stone.mjs');
 const parts=[Uint8Array.from([1,2,3,4]),Uint8Array.from([5,6,7,8])];
 const events=[];
 const f=fixture({
  guide:{async prepare(){return{kind:'prepared',turnId:'split',text,chunks:[text]}},async commitDelivery(_i,d){events.push(d.deliveredText)}},
  budget:{async reserve(_i,q){events.push(['reserve',q.inputCharacters]);return{async settle(r){events.push(['settle',r.kind])}}}},
  renderer:{async render(t){events.push(['render',t]);if(t===text)return{kind:'provider_error',retryable:true,splitWavRetry:true}; const i=t===left?0:t===right?1:-1;if(i<0)throw Error('Unexpected split');return{kind:'success',verified:true,transcript:t,bytes:pcmWav([parts[i]])}}}
 });
 const s=await ready(f);await s.begin('begin');
 const result=await s.render({turnId:'split',index:0});assert.equal(result.kind,'audio');
 assert.deepEqual(Array.from(result.bytes),Array.from(pcmWav(parts)));assert.equal(result.text,text);
 assert.deepEqual(events,[['reserve',text.length],['render',text],['settle','provider_error'],['reserve',left.length],['render',left],['settle','success'],['reserve',right.length],['render',right],['settle','success']]);
 assert.equal((await s.acknowledge({turnId:'split',index:0})).kind,'delivered');assert.equal(events.at(-1),text);
});
test('a split recovery cannot release the first half if the other half fails independent verification',async()=>{
 const text='Notice the ordinary moments of your morning. Invite God into those moments with you.';
 const {pcmWav}=await import('../../server/services/agent-x-live-stone.mjs');
 let attempts=0;const f=fixture({guide:{async prepare(){return{kind:'prepared',turnId:'split',text,chunks:[text]}},async commitDelivery(_i,d){assert.equal(d.deliveredText,'');}},renderer:{async render(t){attempts++;return attempts===1?{kind:'provider_error',retryable:true,splitWavRetry:true}:attempts===2?{kind:'success',verified:true,transcript:t,bytes:pcmWav([Uint8Array.from([1,2])])}:{kind:'success',verified:false,transcript:t,bytes:pcmWav([Uint8Array.from([3,4])])};}}});
 const s=await ready(f);await s.begin('begin');assert.equal((await s.render({turnId:'split',index:0})).kind,'voice_unavailable');assert.equal(attempts,3);assert.equal(f.counts().settlements,3);assert.equal((await s.acknowledge({turnId:'split',index:0})).kind,'invalid_ack');
});
test('split recovery never dispatches the second fragment without a separate reservation',async()=>{
 const text='Notice the ordinary moments of your morning. Invite God into those moments with you.';
 const {pcmWav}=await import('../../server/services/agent-x-live-stone.mjs');
 let attempts=0,reservations=0,settlements=0;const f=fixture({guide:{async prepare(){return{kind:'prepared',turnId:'split',text,chunks:[text]}},async commitDelivery(_i,d){assert.equal(d.deliveredText,'');}},budget:{async reserve(){return ++reservations===3?null:{async settle(){settlements++}}}},renderer:{async render(t){attempts++;return attempts===1?{kind:'provider_error',retryable:true,splitWavRetry:true}: {kind:'success',verified:true,transcript:t,bytes:pcmWav([Uint8Array.from([1,2])])};}}});
 const s=await ready(f);await s.begin('begin');assert.equal((await s.render({turnId:'split',index:0})).kind,'budget_blocked');assert.equal(attempts,2);assert.equal(settlements,2);assert.equal((await s.acknowledge({turnId:'split',index:0})).kind,'invalid_ack');
});

test('verified prepared opening audio plays without another provider reservation; participant reply stays live',async()=>{
  const bytes=Uint8Array.from([9,8,7,6]);
  const f=fixture({preparedAudio:async text=>({kind:'success',verified:true,transcript:text,bytes})});
  const s=await ready(f);await s.begin('opening');
  const clip=await s.render({turnId:'t1',index:0});
  assert.deepEqual(clip.bytes,bytes);
  assert.deepEqual(f.counts(),{reservations:0,settlements:0,renders:0});
  assert.deepEqual(await s.acknowledge({turnId:'t1',index:0}),{kind:'acknowledged'});
  assert.deepEqual(await s.interrupt(),{kind:'interrupted'});
  await s.submit({inputId:'question',transcript:'What does first mean?'});
  assert.deepEqual((await s.render({turnId:'t2',index:0})).bytes,Uint8Array.from([1,2]));
  assert.deepEqual(f.counts(),{reservations:1,settlements:1,renders:1});
});
test('a missing, altered or unverified prepared clip falls back to live verified rendering',async()=>{
  for(const clip of [null,{kind:'success',verified:false,transcript:'First. ',bytes:Uint8Array.from([9])},{kind:'success',verified:true,transcript:'Wrong',bytes:Uint8Array.from([9])},{kind:'success',verified:true,diagnostic:true,transcript:'First. ',bytes:Uint8Array.from([9])}]){
    const f=fixture({preparedAudio:async()=>clip});const s=await ready(f);await s.begin('opening');
    assert.deepEqual((await s.render({turnId:'t1',index:0})).bytes,Uint8Array.from([1,2]));
    assert.deepEqual(f.counts(),{reservations:1,settlements:1,renders:1});
  }
});
test('interrupt during prepared audio retrieval prevents delivery and any new paid call',async()=>{
  let release;const f=fixture({preparedAudio:async text=>{await new Promise(r=>release=r);return{kind:'success',verified:true,transcript:text,bytes:Uint8Array.from([9])};}});
  const s=await ready(f);await s.begin('opening');
  const pending=s.render({turnId:'t1',index:0});
  for(let i=0;i<10&&!release;i++)await new Promise(r=>setImmediate(r));
  assert.ok(release,'prepared lookup started');
  assert.deepEqual(await s.interrupt(),{kind:'interrupt_pending'});release();
  assert.deepEqual(await pending,{kind:'interrupted'});
  assert.deepEqual(f.counts(),{reservations:0,settlements:0,renders:0});
  assert.equal(f.commits[0].delivery.deliveredText,'');
});
