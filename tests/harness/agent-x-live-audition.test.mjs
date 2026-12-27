import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachLiveAudition, liveStartMessage, containsSample,LIVE_SAMPLE,LIVE_RESERVATION_MICROUSD } from '../../server/services/agent-x-live-audition.mjs';
class Socket extends EventEmitter{
  readyState=1;bufferedAmount=0;sent=[];
  send(data,options){this.sent.push(options?.binary?Buffer.from(data):String(data));}
  close(){this.readyState=3;this.emit('close');}
  terminate(){this.close();}
  message(value,binary=false){this.emit('message',binary?Buffer.from(value):Buffer.from(typeof value==='string'?value:JSON.stringify(value)),binary);}
}
function fixture({allowed=true,budget=true}={}){
 const client=new Socket(),provider=new Socket();let reserved=0,connected=0;const settled=[],timers=new Map();
 let num=0;
 const stop=attachLiveAudition(client,{apiKey:'test',authorize:async()=>allowed,reserve:async()=>{reserved++;return budget?{settle:async x=>settled.push(x)}:null;},connectProvider:()=>{connected++;return provider;},setTimer:(fn,ms)=>{timers.set(++num,{fn,ms});return num;},clearTimer:id=>timers.delete(id)});
 const parsed=s=>s.sent.filter(x=>typeof x==='string').map(x=>JSON.parse(x));
 return {client,provider,stop,timers,settled,get reserved(){return reserved},get connected(){return connected},clientMessages:()=>parsed(client),providerMessages:()=>parsed(provider)};
}
async function tick(){for(let i=0;i<15;i++)await Promise.resolve();}
async function start(f){f.client.message('begin');await tick();f.provider.emit('open');f.provider.message({type:'session.started'});}
test('founder-approved Gleam GPT-Live 1.1 voice, duration reservation, private no-storage/no managed backend',()=>{
 const start=liveStartMessage();assert.equal(start.session.model,'gpt-live-1.1');assert.equal(start.session.audio.output.voice,'gleam');assert.equal(start.session.store,false);assert.equal(start.session.delegation.type,'client');assert.equal(LIVE_RESERVATION_MICROUSD,200000);
 assert.equal(containsSample(LIVE_SAMPLE.replace('SAI','Sigh')),true);assert.equal(containsSample(LIVE_SAMPLE.replace('SAI','Say')),false);
});
test('no provider connection before consent and authorization/budget',async()=>{
 for(const f of [fixture({allowed:false}),fixture({budget:false})]){
  assert.equal(f.connected,0);f.client.message('begin');await tick();assert.equal(f.connected,0);assert.equal(f.clientMessages().at(-1).type,'ended');
 }
 const f=fixture();f.client.message('{"type":"session.start"}');await tick();assert.equal(f.connected,0);
});
test('native mic stream, audio return, sample delegation, and graceful usage settlement',async()=>{
 const f=fixture();await start(f);assert.equal(f.connected,1);assert.equal(f.reserved,1);
 assert.equal(f.providerMessages()[0].type,'session.start');assert.equal(f.clientMessages().at(-1).type,'ready');
 f.client.message([1,2,3,4],true);assert.deepEqual(f.providerMessages().at(-1),{type:'session.input_audio.append',audio:'AQIDBA=='});
 f.provider.message({type:'session.output_audio.delta',delta:'AQIDBA=='});assert.deepEqual(f.client.sent.at(-1),Buffer.from([1,2,3,4]));
 f.provider.message({type:'session.delegation.created',delegation:{id:'sample',target:'client'}});
 assert.equal(f.providerMessages().at(-1).type,'session.instructions.append');assert.match(f.providerMessages().at(-1).content,/I'm Sigh/);
 f.provider.message({type:'session.output_transcript.delta',delta:LIVE_SAMPLE.replace('SAI','Sigh')});
 assert.equal(f.clientMessages().at(-1).type,'sample_match');
 f.client.message('end');assert.equal(f.providerMessages().at(-1).type,'session.close');
 f.provider.message({type:'session.closed',usage:{seconds:42}});await tick();
 assert.equal(f.settled.length,1);assert.deepEqual(f.settled[0],{kind:'success',usage:{seconds:42}});
});
test('server deadline and dropped browser close primary session and retain unknown reservation',async()=>{
 const f=fixture();await start(f);const deadline=[...f.timers.values()].find(v=>v.ms===120000);assert.ok(deadline);
 deadline.fn();assert.equal(f.providerMessages().at(-1).type,'session.close');
 const grace=[...f.timers.values()].find(v=>v.ms===5000);assert.ok(grace);grace.fn();await tick();assert.equal(f.provider.readyState,3);assert.equal(f.settled[0].kind,'provider_error');
 const g=fixture();await start(g);g.client.close();assert.equal(g.providerMessages().at(-1).type,'session.close');g.provider.message({type:'session.closed',usage:{seconds:1}});await tick();assert.equal(g.settled.length,1);
});
test('pre-ready audio and untrusted API commands are not forwarded',async()=>{
 const f=fixture();f.client.message('begin');await tick();f.provider.emit('open');f.client.message([1,2],true);assert.equal(f.providerMessages().length,1);
 f.provider.message({type:'session.started'});f.client.message('{"type":"session.instructions.append"}');assert.equal(f.providerMessages().at(-1).type,'session.close');
});
