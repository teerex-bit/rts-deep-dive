// Offline execution of the actual route after TypeScript stripping. Provider,
// storage, and actor services are mocked; real lookup and claim checks are used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {createHmac,randomUUID} from 'node:crypto';
import {scriptureInstruction} from '../../server/ai/agent-x-scripture-reference.mjs';
import {makeProbeClaim,readProbeClaim,PROBE_DURATION_MS,PROBE_GUARD_MS} from '../../server/ai/agent-x-native-live-probe-watchdog.mjs';
const origin='https://private.example.test',actor='actor-a',recordingId='a1111111-2222-4333-8444-555555555555';
const apiKey='offline-test-only',lesson='see-yourself',version='test-version';
const secret=id=>createHmac('sha256',apiKey).update('rts-sai-probe:participant:'+lesson+':'+version+':1:'+id).digest('hex');
const claim=(id=recordingId,owner=actor,at=Date.now())=>makeProbeClaim({sessionId:'live_fixture',actorId:owner,startedAt:at,deadline:at+PROBE_GUARD_MS},secret(id));
test('actual route authorizes only the same private actor, active checkpoint, recording and signed live session',async()=>{
 let currentActor=actor,recordExists=true,checkpointState='active',ready=true,appends=[];
 const priorEnv=Object.fromEntries(['VERCEL_ENV','VERCEL_GIT_COMMIT_REF','RTS_AGENT_X_NATIVE_LIVE_ENABLED'].map(k=>[k,process.env[k]]));
 Object.assign(process.env,{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'work/sai-buffer-probe-20261224',RTS_AGENT_X_NATIVE_LIVE_ENABLED:'1'});
 const config={apiKey,trustedOrigin:origin,repository:{},database:{connect:async()=>({query:async(sql,args)=>sql.includes('select state,live_trace')?{rows:recordExists&&args[0]===recordingId&&args[1]===currentActor?[{state:'recording',live_trace:ready?[{kind:'buffer',detail:{kind:'complete session preloaded',lesson}}]:[],next_seq:1}]:[]}:{rows:[]},release(){}})}};
 const deps={createHmac,randomUUID,scriptureInstruction,makeProbeClaim,readProbeClaim,PROBE_DURATION_MS,PROBE_GUARD_MS,
  privatePilotConfig:async()=>config,verifiedPrivateActor:async()=>currentActor,requireActor:async()=>({id:currentActor,email:'test@example.test'}),walkthroughEmailAllowed:()=>true,
  loadAgentXPilotSources:async()=>({sources:'fixture'}),privatePracticeSkips:async()=>({allows:()=>false}),agentXSessions:[{key:lesson}],
  inspectAgentXSession:async()=>({kind:'ready',actorId:currentActor,source:{sessionKey:lesson,scriptVersion:version,paragraphs:['The story of Hagar shows that God sees us.']},checkpoint:{state:checkpointState,revision:1}}),
  appendNativeLiveBuffer:async(id,options)=>{appends.push({id,command:options.commands[0]});return {acknowledged:1}},
  nativeLiveSidebandTransport(){throw Error('no provider allowed')}
 };
 const key='__SCRIPTURE_ROUTE_TEST_'+randomUUID().replaceAll('-','');globalThis[key]=deps;
 try{
  const path=new URL('../../app/api/agent-x/private/native-live-buffer-probe/route.ts',import.meta.url);
  const source=stripTypeScriptTypes(readFileSync(path,'utf8'),{mode:'strip'}).replace(/^import .*?;\s*$/gm,'');
  const prefix='const {'+Object.keys(deps).join(',')+'}=globalThis['+JSON.stringify(key)+'];\n';
  const {POST}=await import('data:text/javascript;base64,'+Buffer.from(prefix+source).toString('base64'));
  const body={action:'scripture_reference',participant:true,recordingId,lesson,token:claim(),input:'Read Romans 12:2 in KJV',guide:'',prior:'',delegationId:'item_fixture'};
  const run=(override={},requestOrigin=origin)=>POST(new Request(origin+'/api/agent-x/private/native-live-buffer-probe',{method:'POST',headers:{origin:requestOrigin},body:JSON.stringify({...body,...override})}));
  let response=await run();assert.equal(response.status,200);assert.deepEqual(await response.json(),{kind:'acknowledged',reference:'Romans 12:2',translation:'KJV',referenceResult:'found'});assert.equal(appends.length,1);assert.equal(appends[0].id,'live_fixture');assert.equal(appends[0].command.delegation_id,'item_fixture');
  assert.equal((await run({},'https://wrong.test')).status,403);
  assert.equal((await run({participant:false})).status,400);
  currentActor=null;assert.equal((await run()).status,401);currentActor=actor;
  assert.equal((await run({token:claim(recordingId,'actor-b')})).status,403);
  assert.equal((await run({token:claim('b1111111-2222-4333-8444-555555555555')})).status,403);
  assert.equal((await run({token:claim(recordingId,actor,Date.now()-PROBE_DURATION_MS-1)})).status,403);
  recordExists=false;assert.equal((await run()).status,409);recordExists=true;
  checkpointState='completed';assert.equal((await run()).status,409);checkpointState='active';
  assert.equal((await run({delegationId:'bad/id'})).status,400);
  process.env.VERCEL_ENV='production';assert.equal((await run()).status,404);
  ready=false;assert.equal((await run()).status,404);process.env.VERCEL_ENV='preview';assert.equal((await run()).status,409);ready=true;
  let bsb=await run({input:'Read Romans 12:2',delegationId:null});assert.equal(bsb.status,200);assert.equal((await bsb.json()).translation,'BSB');
  let unsupported=await run({input:'Read Romans 12:2 in NIV',delegationId:null});assert.equal((await unsupported.json()).referenceResult,'unsupported_translation');
  let pope=await run({input:'Who is the Pope?',delegationId:null});assert.equal((await pope.json()).referenceResult,'outside');
  let story=await run({input:'What happened to her in that story?',guide:'Hagar fled from Sarai.',delegationId:null});assert.equal((await story.json()).referenceResult,'story');
  assert.equal(appends.length,5);
 }finally{
  delete globalThis[key];for(const [k,v] of Object.entries(priorEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
});
