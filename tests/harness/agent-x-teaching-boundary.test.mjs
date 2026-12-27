// Exercise the genuine participant start route up to the outbound Live payload.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {createHmac,randomUUID} from 'node:crypto';
import {formationPrefill,formationRecoveryInstruction,formationWelcomeInstruction} from '../../server/ai/agent-x-formation-prefill.mjs';
import {releaseCurriculumInstruction} from '../../server/ai/agent-x-native-resume.mjs';
import {numberedSessionParagraphs,orderedCoverage,requiredParagraphs,trackedResumeAnchor} from '../../server/ai/agent-x-curriculum-coverage.mjs';
import {nativeLiveConfig,nativeLiveOffer,nativeLiveAnswer,configureParticipantSpeechWake} from '../../server/services/agent-x-native-live.mjs';
import {makeProbeClaim,PROBE_GUARD_MS,PROBE_DURATION_MS} from '../../server/ai/agent-x-native-live-probe-watchdog.mjs';
import {approvedClosingText} from '../../server/services/agent-x-native-completion.mjs';
import {HISTORY_BOUNDARY} from '../../server/services/agent-x-native-history.mjs';
import {SCRIPTURE_SCOPE_INSTRUCTION} from '../../server/services/agent-x-scripture-request.mjs';
const origin='https://private.example.test',actor='actor-a',recordingId='a1111111-2222-4333-8444-555555555555',lesson='become-first';
const offer='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const paragraphs=Array.from({length:142},(_,i)=>'Synthetic authored paragraph '+i+' belongs to the same session.');
paragraphs[35]='The first teaching topic ends with this statement.';
paragraphs[36]='An ordinary internal heading';
paragraphs[37]='The next teaching topic begins here.';
const source={sessionKey:lesson,scriptVersion:'d422bd6239e7a80af451751e3f0f9dc3a703724d4f1276841fffd3b89e0b798c',paragraphs,practiceAfter:'24h'};
async function captureParticipantStart(){
 const key='__SAI_BOUNDARY_'+randomUUID().replaceAll('-','');
 const old=Object.fromEntries(['VERCEL_ENV','VERCEL_GIT_COMMIT_REF','RTS_AGENT_X_NATIVE_LIVE_ENABLED'].map(k=>[k,process.env[k]]));
 Object.assign(process.env,{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'work/sai-buffer-probe-20261224',RTS_AGENT_X_NATIVE_LIVE_ENABLED:'1'});
 let payload;
 const config={apiKey:'offline-only',trustedOrigin:origin,email:'founder@example.test',repository:{},database:{
  query:async()=>({rowCount:1,rows:[{}]}),
  connect:async()=>({query:async sql=>sql.includes('select state,live_trace')?{rows:[{state:'recording',live_trace:[],next_seq:1}]}:sql.includes('select created_at from')?{rowCount:1,rows:[{created_at:'2026-12-27T19:00:00Z'}]}:{rows:[]},release(){}})
 }};
 const state={kind:'ready',actorId:actor,source,checkpoint:{state:'active',revision:1},mode:'resume'};
 const deps={createHmac,randomUUID,formationPrefill,formationRecoveryInstruction,formationWelcomeInstruction,releaseCurriculumInstruction,numberedSessionParagraphs,orderedCoverage,requiredParagraphs,trackedResumeAnchor,nativeLiveConfig,nativeLiveOffer,nativeLiveAnswer,configureParticipantSpeechWake,makeProbeClaim,PROBE_GUARD_MS,PROBE_DURATION_MS,approvedClosingText,HISTORY_BOUNDARY,SCRIPTURE_SCOPE_INSTRUCTION,
  privatePilotConfig:async()=>config,verifiedPrivateActor:async()=>actor,requireActor:async()=>({id:actor,email:'participant@example.test'}),walkthroughEmailAllowed:()=>true,
  loadAgentXPilotSources:async()=>({sources:'fixture'}),resolveApprovedAgentXSession:()=>source,privatePracticeSkips:async()=>({allows:()=>false}),agentXSessions:[{key:lesson,practiceAfter:'24h'},{key:'become-second'}],inspectAgentXSession:async()=>state,openAgentXSession:async()=>state,
  postNativeLiveSession:async(_key,p)=>{payload=p;return new Response(JSON.stringify({session:{id:'live_fixture'},transport:{type:'webrtc',sdp:offer}}),{status:201})},
  startRecordingGuard:async()=>true,recordingGuardToken:()=> 'fixture-guard'
 };
 globalThis[key]=deps;
 try{
  const path=new URL('../../app/api/agent-x/private/native-live-buffer-probe/route.ts',import.meta.url);
  const code=stripTypeScriptTypes(readFileSync(path,'utf8'),{mode:'strip'}).replace(/^import .*?;\s*$/gm,'');
  const prefix='const {'+Object.keys(deps).join(',')+'}=globalThis['+JSON.stringify(key)+'];\n';
  const {POST}=await import('data:text/javascript;base64,'+Buffer.from(prefix+code).toString('base64'));
  const r=await POST(new Request(origin+'/api/agent-x/private/native-live-buffer-probe',{method:'POST',headers:{origin},body:JSON.stringify({action:'start',participant:true,recordingId,lesson,sdp:offer})}));
  assert.equal(r.status,201);assert.ok(payload);return payload.session;
 }finally{delete globalThis[key];for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
}
test('participant start keeps silence and assent gates explicitly startup-only, then teaches without more input',async()=>{
 const {instructions,wake_policy,input}=await captureParticipantStart();
 assert.deepEqual(wake_policy,{type:'speech'});assert.deepEqual(input,[]);
 assert.doesNotMatch(instructions,/Respond only after genuine participant speech\./);
 assert.match(instructions,/before (?:the )?first genuine participant (?:speech|utterance)/i);
 assert.match(instructions,/once (?:initial )?assent (?:has been given|is established|is clear)/i);
 assert.match(instructions,/without (?:requiring|waiting for) (?:any )?(?:new|another|further) participant (?:speech|input|assent)/i);
});
test('participant start distinguishes internal headings from the actual authored session ending',async()=>{
 const {instructions}=await captureParticipantStart();
 assert.match(instructions,/The first teaching topic ends with this statement\.[\s\S]*?\[Paragraph 340\] An ordinary internal heading[\s\S]*?\[Paragraph 341\] The next teaching topic begins here\./);
 assert.match(instructions,/internal (?:headings|subsection headings).*?(?:not|never).*?(?:turn|pause|session end)/i);
 assert.match(instructions,/continue (?:directly|naturally|immediately) (?:into|to|with) the next (?:approved |authored )?paragraph/i);
 assert.doesNotMatch(instructions,/close the (?:current )?section\b/i);
 assert.match(instructions,/only (?:at|after) the (?:actual|complete|full) authored session (?:ending|end)/i);
});
test('participant start still honors real discussion, actual check-ins and session practice',async()=>{
 const {instructions}=await captureParticipantStart();
 assert.match(instructions,/single-use/);
 assert.match(instructions,/authored reflections\/check-ins gently/);
 assert.match(instructions,/When interrupted,|Let participants interrupt;/i);
 assert.match(instructions,/Honor.*pause/i);
 assert.match(instructions,/24-hour/);
 assert.match(instructions,/never advance sessions/i);
});
