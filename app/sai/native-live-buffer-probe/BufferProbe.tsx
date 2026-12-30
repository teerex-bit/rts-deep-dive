'use client';
import {useEffect,useRef,useState} from 'react';
import {SpeakingPaceControl} from '../../../components/agent-x/SpeakingPaceControl';
import {FounderReview} from './FounderReview';
import {createScriptureObserver} from '../../../server/services/agent-x-scripture-request.mjs';
import {createHistoryRelease} from '../../../server/services/agent-x-native-history.mjs';
import {createResponseDeadline,RECOVERY_MESSAGE} from '../../../server/services/agent-x-response-deadline.mjs';
import {createTeachingCadence} from '../../../server/services/agent-x-teaching-cadence.mjs';
import {advanceGuidePage} from '../../../server/services/guide-live-page.mjs';
import {RecordingBackup,recoverLatest,recoverServer,syncRows,backupRequest,backupSetupMessage,type BackupRow} from './backup';
import {openNativeLive,nativeLiveMediaCounters,nativeLiveDiagnostic,createNativeLiveStartupGate,createParticipantOpening,loadParticipantOpening,PARTICIPANT_OPENING_COPY} from '../../../server/services/agent-x-native-live-client.mjs';
type Handle={close:()=>void;readonly ready:boolean};
const endpoint='/api/agent-x/private/native-live-buffer-probe';
const MAX_SECONDS=1800;
export function BufferProbe({trustedOrigin,ownerKey,lesson,label,operator,participant=false,returning=false,founder=false}:{trustedOrigin:string;ownerKey:string;lesson:string;label:string;operator:boolean;participant?:boolean;returning?:boolean;founder?:boolean}){
 const audio=useRef<HTMLAudioElement>(null),handle=useRef<Handle|null>(null),peer=useRef<RTCPeerConnection|null>(null),mic=useRef<MediaStream|null>(null),ctx=useRef<AudioContext|null>(null),rec=useRef<MediaRecorder|null>(null);
 const token=useRef(''),guardToken=useRef(''),startTime=useRef(0),timer=useRef<number|null>(null),parts=useRef<Blob[]>([]),entries=useRef<{seconds:number;kind:string;detail:unknown;startMs?:number;endMs?:number}[]>([]),remote=useRef(false),closed=useRef(false),closing=useRef(false),mounted=useRef(true);
 const openingTimer=useRef<number|null>(null),openingAudio=useRef<AudioBufferSourceNode|null>(null),openingSpeaker=useRef<GainNode|null>(null),closeInFlight=useRef(false);
 const [speakingPace,setSpeakingPace]=useState(100),[paceNotice,setPaceNotice]=useState('');
 useEffect(()=>{if(!participant)return;let active=true;void request('get_speaking_pace').then(result=>{if(active)setSpeakingPace(result.pace)}).catch(()=>{if(active)setPaceNotice('Saved speed is unavailable. You can set it again.');});return()=>{active=false};},[participant,lesson]);
 async function changeSpeakingPace(pace:number){
  setPaceNotice('');
  try{const result=await request('speaking_pace',{token:token.current,pace});if(result.kind!=='acknowledged'||result.pace!==pace)throw Error('unconfirmed');setSpeakingPace(result.pace);setPaceNotice('Speed setting applied.');}
  catch{setPaceNotice('Speed change could not be confirmed. Please try again.');}
 }
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('Not started'),[logs,setLogs]=useState<string[]>([]),[elapsed,setElapsed]=useState(0),[recording,setRecording]=useState(''),[transcript,setTranscript]=useState(''),[ready,setReady]=useState(false);
 const responseDeadline=useRef(createResponseDeadline()),[responseDelayed,setResponseDelayed]=useState(false),[recoveryPending,setRecoveryPending]=useState(false);
 const [speakerMuted,setSpeakerMuted]=useState(false),[guideText,setGuideText]=useState(''),[guidePage,setGuidePage]=useState(''),[founderIntent,setFounderIntent]=useState(false);
 const founderSession=useRef<{session:string;recordingId:string}|null>(null),[founderScope,setFounderScope]=useState<{session:string;recordingId:string}|null>(null);
 function endFounder(){const scope=founderSession.current;founderSession.current=null;if(mounted.current)setFounderScope(null);if(scope)void fetch('/api/agent-x/private/founder-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'end',intent:'Founder correction',...scope}),cache:'no-store',keepalive:true}).catch(()=>{});}
 const inputSpeech=useRef(''),inputTimer=useRef<number|null>(null),lastInputAt=useRef(0),reviewOpen=useRef(false);
 function setReview(open:boolean){reviewOpen.current=open;setFounderIntent(open);}
 function toggleSpeaker(){if(!audio.current)return;const next=!audio.current.muted;audio.current.muted=next;if(openingSpeaker.current)openingSpeaker.current.gain.value=next?0:1;setSpeakerMuted(next);}
 function founderInput(delta:string){
  if(!founder||!founderSession.current||closed.current||closing.current)return;
  const now=performance.now();if(now-lastInputAt.current>2200)inputSpeech.current='';lastInputAt.current=now;
  inputSpeech.current=(inputSpeech.current+delta).slice(-256);
  if(inputTimer.current!==null)window.clearTimeout(inputTimer.current);
  inputTimer.current=window.setTimeout(()=>{const phrase=inputSpeech.current.trim().toLowerCase().replace(/[.!?]+$/,'');if(!founderSession.current||closed.current||closing.current){inputSpeech.current='';return;}if(!reviewOpen.current&&/\bfounder correction\b/.test(phrase))setReview(true);else if(reviewOpen.current&&phrase==='continue')setReview(false);inputSpeech.current='';},850);
 }
 const backup=useRef<RecordingBackup|null>(null);
 const stopped=useRef<Promise<void>>(Promise.resolve()),completing=useRef(false);
 const [prefilled,setPrefilled]=useState(false),[completionPending,setCompletionPending]=useState(false),[completionNotice,setCompletionNotice]=useState('');
 const [backupStatus,setBackupStatus]=useState(''),[recovered,setRecovered]=useState<{audio:string;transcript:string}|null>(null);
 async function restore(remote=false){try{const result=await recoverLatest(ownerKey,false,!participant||remote);if(!result){if(remote){const saved=await recoverServer(ownerKey);setRecovered({audio:URL.createObjectURL(saved.audio),transcript:URL.createObjectURL(new Blob([saved.trace],{type:'application/json'}))});setBackupStatus(saved.state==='complete'?'Recovered confirmed server recording':'Recovered partial server recording')}return;}if(result.audio.size)setRecovered({audio:URL.createObjectURL(result.audio),transcript:URL.createObjectURL(new Blob([result.trace],{type:'application/json'}))});const n=await syncRows(result.rows);if(mounted.current)setBackupStatus(n.finished?'Recovered recording — server backup confirmed':'Recovered partial recording — '+n.count+' audio chunks backed up');}catch{if(mounted.current)setBackupStatus('Recovery sync pending — existing backups retained. Retry or sign in again if your session expired.')}}
 async function verifyBackup(){if(busy)return;setBusy(true);try{const b=new RecordingBackup(ownerKey,'audio/webm',setBackupStatus,true);await b.begin();const trace=[{seconds:0,kind:'storage verification',detail:'synthetic bytes; not participant audio'}];b.chunk(new Blob([new Uint8Array([1,2,3,4])]),trace);await b.settled();const local=await recoverLatest(ownerKey,true);if(!local||local.id!==b.id||new Uint8Array(await local.audio.arrayBuffer()).join(',')!=='1,2,3,4')throw Error('local readback mismatch');const row:BackupRow={key:'test',owner:ownerKey,id:b.id,at:b.at,seq:0,mime:'audio/webm',test:true};const read=await backupRequest('read',row);const bytes=new Uint8Array(await read.arrayBuffer());if(bytes.join(',')!=='1,2,3,4')throw Error('server readback mismatch');b.finish(trace,true);await b.settled();const state=await (await backupRequest('status',row)).json();if(state.state!=='complete'||state.nextSeq!==1||state.trace[0].kind!=='storage verification')throw Error('metadata mismatch');setBackupStatus('Automatic backup verification passed — device and server bytes and transcript read back');}catch{setBackupStatus('Automatic backup verification failed');}finally{setBusy(false)}}
 const at=()=>startTime.current?Math.max(0,Math.floor((performance.now()-startTime.current)/1000)):0;
 function log(kind:string,detail:unknown){entries.current.push({seconds:at(),kind,detail});if(mounted.current)setLogs(x=>[...x,at()+'s — '+kind+': '+(typeof detail==='string'?detail:JSON.stringify(detail))]);}
 function stopTimer(){if(timer.current!==null){window.clearInterval(timer.current);timer.current=null}}
 function stopOpening(){
  if(openingTimer.current!==null){window.clearTimeout(openingTimer.current);openingTimer.current=null;}
  const playing=openingAudio.current;openingAudio.current=null;
  if(playing)try{playing.stop()}catch{}
 }
 function finish(reason:string){
  if(closed.current)return;closed.current=true;stopOpening();responseDeadline.current.reset();if(mounted.current){setResponseDelayed(false);setRecoveryPending(false);}endFounder();stopTimer();log('terminal',reason);
  if(rec.current?.state==='recording')rec.current.stop();
  if(mounted.current){setReview(false);setStatus(reason);setBusy(false);setReady(false);setPrefilled(false);setTranscript(URL.createObjectURL(new Blob([JSON.stringify(entries.current,null,2)],{type:'application/json'})));}
  mic.current?.getTracks().forEach(t=>t.stop());if(participant)handle.current?.close();void ctx.current?.close().catch(()=>{});
 }
 async function request(action:string,fields:object={}){
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,lesson,...(participant?{participant:true}:{}),...(backup.current?{recordingId:backup.current.id}:{}),...fields}),cache:'no-store'});
  if(!r.ok){
   const body=await r.json().catch(()=>({}));
   throw Object.assign(Error('Private request failed'),{status:r.status,kind:body?.kind});
  }return r.json();
 }
 async function continueAfterDelay(){
  if(!participant||!prefilled||!ready||closing.current||closed.current||completing.current||recoveryPending||!responseDelayed)return;
  setRecoveryPending(true);responseDeadline.current.retry(performance.now());log('response_recovery','Participant requested continuation after response deadline');
  try{await request('recover_response',{token:token.current});if(!closed.current&&!closing.current)log('response_recovery','Continuation instruction acknowledged; spoken response not yet confirmed');}
  catch{if(!closed.current&&!closing.current){log('response_recovery','Continuation instruction unconfirmed');setResponseDelayed(true);}}
  finally{if(mounted.current)setRecoveryPending(false);}
 }
 async function verifyServer(){
  if(busy||window.location.origin!==trustedOrigin)return;
  setBusy(true);setStatus('Verifying protected Awaken source and Gleam on server…');setLogs([]);
  try{
   const r=await request('verify_source');
   setStatus(r.ok?'Server source and Gleam voice verified':'Server verification incomplete: '+r.phase);
   setLogs(['Approved source packets acknowledged: '+r.acknowledged,'Voice audio bytes: '+r.audioBytes,'Provider closure: '+(r.closed?'confirmed':'unconfirmed')]);
  }catch(e){setStatus('Server verification failed: '+nativeLiveDiagnostic('verification',e))}
  finally{setBusy(false)}
 }
 async function recover(reason:string,normal=false){
  if(closed.current||closeInFlight.current)return;
  closeInFlight.current=true;closing.current=true;stopOpening();endFounder();
  mic.current?.getAudioTracks().forEach(track=>{track.enabled=false});
  if(!token.current){finish(reason);return}
  setStatus('Closing interrupted session…');log('transport',reason);
  try{await request('close',{token:token.current});log('closure','provider confirmed via server');finish(normal?'Provider confirmed closed':reason+' — provider confirmed closed')}
  catch{finish(reason+' — provider closure unconfirmed')}
 }
 function end(){if(closing.current||closed.current||completing.current)return;if(participant){void recover('Participant paused',true);return}closing.current=true;endFounder();handle.current?.close();setStatus('Closing live session…');}
 useEffect(()=>{mounted.current=true;void restore();const unload=()=>endFounder();window.addEventListener('pagehide',unload);const checkpoint=()=>{if(rec.current?.state==='recording')try{rec.current.requestData()}catch{}};window.addEventListener('pagehide',checkpoint);document.addEventListener('visibilitychange',checkpoint);return()=>{window.removeEventListener('pagehide',checkpoint);document.removeEventListener('visibilitychange',checkpoint);mounted.current=false;stopOpening();window.removeEventListener('pagehide',unload);endFounder();if(inputTimer.current!==null)window.clearTimeout(inputTimer.current);stopTimer();handle.current?.close();if(rec.current?.state==='recording')rec.current.stop();mic.current?.getTracks().forEach(t=>t.stop());void ctx.current?.close().catch(()=>{});}},[]);
 async function completeParticipant(){
  if(!participant||!prefilled||closed.current||closing.current||completing.current||!backup.current||rec.current?.state!=='recording')return;
  completing.current=true;setCompletionPending(true);setCompletionNotice('Checking required teaching and the closing passage…');
  try{
   const recorder=rec.current;
   await new Promise<void>((resolve,reject)=>{const timeout=window.setTimeout(()=>{recorder.removeEventListener('dataavailable',done);reject(Error('Recording checkpoint not ready'))},5000);function done(){window.clearTimeout(timeout);resolve()}recorder.addEventListener('dataavailable',done,{once:true});recorder.requestData()});
   await backup.current.settled();
   if(closed.current)throw Error('Conversation ended before completion');
   const response=await request('complete',{token:token.current});
   if(response.kind!=='session_completed')throw Error('Completion unconfirmed');
   if(!closed.current)finish('Provider confirmed closed');
   await stopped.current;await backup.current.settled();
   setCompletionNotice('Session saved. Continuing your formation journey…');
   window.location.replace('/sai/formation');
  }catch(e){const kind=(e as {kind?:string})?.kind;setCompletionNotice(kind==='coverage_incomplete'?'Some required teaching has not been confirmed. Ask SAI to continue from the missing passage, or pause and return later.':kind==='coverage_recovery_unconfirmed'?'Some teaching is unconfirmed. Pause and return to resume from the first unconfirmed passage.':kind==='coverage_unavailable'?'Teaching coverage could not be checked. Your progress is preserved; please return later.':kind==='not_ready'?'SAI has not reached the approved closing passage yet. Continue your conversation, then finish when you are ready.':'Completion could not be confirmed. Your saved position has not been assumed; return to your journey to check it.');}
  finally{completing.current=false;setCompletionPending(false)}
 }
 async function start(automated=false){
  if(busy||!audio.current||window.location.origin!==trustedOrigin)return;
  responseDeadline.current.reset();setResponseDelayed(false);setRecoveryPending(false);setBusy(true);setStatus(automated?'Preparing silent verification':'Requesting microphone');setLogs([]);setElapsed(0);setRecording('');setTranscript('');setReady(false);setPrefilled(false);setCompletionNotice('');setGuideText('');setGuidePage('');endFounder();setReview(false);
  stopOpening();closeInFlight.current=false;parts.current=[];entries.current=[];backup.current=null;remote.current=false;closed.current=false;closing.current=false;startTime.current=0;token.current='';guardToken.current='';
  const speechWake=participant&&!automated;
  const startupGate=speechWake?createNativeLiveStartupGate():undefined;
  const openingController=createParticipantOpening();
  let initialSourceReady=false,resumeNumber:number|undefined,clips:Awaited<ReturnType<typeof loadParticipantOpening>>|undefined;
  let sent=0,lastHeartbeat=0,opening=true,heard=false,prefillStarted=false,sourceReady=false,earlyUnconfirmed=false;const cadence=createTeachingCadence(),historyRelease=createHistoryRelease();
   let coverageBusy=false,coverageLastOutput=0,coverageCheckedOutput=0,coverageLastInput=0,coverageLastCheck=0,coverageLastGapKey:string|null=null,coverageLastConfirmed=-1,coverageObserveOnly=false;
  const scripture=createScriptureObserver({active:()=>participant&&sourceReady&&!automated&&!closed.current&&!closing.current&&!completing.current&&!reviewOpen.current,send:fields=>{
   // The recording backup uploads readiness asynchronously. Retry only an
   // explicit server not_ready (no instruction dispatched); never retry an
   // ambiguous provider result or late/stale participant turn.
   const begun=performance.now();
   void (async()=>{for(let attempt=0;attempt<3;attempt++){
    if(closed.current||closing.current||completing.current||reviewOpen.current||performance.now()-begun>5000)return;
    try{
     const result=await request('scripture_reference',{token:token.current,...fields});
     if(!closed.current&&!closing.current)log('scripture_reference',{reference:result.reference,translation:result.translation,result:result.referenceResult,providerAcknowledged:true});return;
    }catch(error){if((error as {kind?:string})?.kind==='not_ready'&&attempt<2){await new Promise(resolve=>window.setTimeout(resolve,1500));continue;}if(!closed.current&&!closing.current)log('scripture_reference','Reference instruction unconfirmed; response deadline remains available');return;}
   }})();
  }});
  let target:MediaStreamAudioDestinationNode|undefined;let stage='audio context';
  try{
   ctx.current=new AudioContext();await ctx.current.resume();target=ctx.current.createMediaStreamDestination();
   if(speechWake){
    stage='approved opening audio';
    setStatus('Preparing approved SAI opening…');
    try{clips=await loadParticipantOpening({decode:data=>ctx.current!.decodeAudioData(data)});}
    catch{throw Object.assign(Error('Approved SAI opening audio unavailable'),{kind:'opening_audio_unavailable'});}
    openingSpeaker.current=ctx.current.createGain();openingSpeaker.current.gain.value=audio.current.muted?0:1;
    openingSpeaker.current.connect(ctx.current.destination);
   }
   stage=automated?'silent verification input':'microphone access';
   mic.current=automated?ctx.current.createMediaStreamDestination().stream:await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   // Keep participant input gated until the authoritative resume number is loaded.
    if(participant&&!automated)mic.current.getAudioTracks().forEach(track=>{track.enabled=false});
    ctx.current.createMediaStreamSource(mic.current).connect(target);
   log('walkthrough_session',{lesson,voice:'gleam',transcriptTiming:'provider-v1',...(startupGate?{startupGate:'participant-v1'}:{})});
   log('input',automated?'Silent verification — no microphone':'Microphone');stage='media recorder initialization';
   const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm';
   rec.current=new MediaRecorder(target.stream,{mimeType:mime});
   if(!automated){stage='recording backup initialization';backup.current=new RecordingBackup(ownerKey,mime,s=>{if(mounted.current)setBackupStatus(s)});await backup.current.begin()}
   rec.current.ondataavailable=e=>{if(e.data.size){parts.current.push(e.data);backup.current?.chunk(e.data,entries.current)}};
   stopped.current=new Promise<void>(resolve=>{rec.current!.onstop=()=>{backup.current?.finish(entries.current,closed.current&&entries.current.some(e=>e.kind==='terminal'&&e.detail==='Provider confirmed closed'));if(mounted.current&&parts.current.length)setRecording(URL.createObjectURL(new Blob(parts.current,{type:mime})));resolve()}});
   stage='media recorder start';rec.current.start(4000);
   stage='peer connection';peer.current=new RTCPeerConnection();
   const pc=peer.current;
   pc.addEventListener('iceconnectionstatechange',()=>{if(!closed.current)log('ice',pc.iceConnectionState)});
   pc.addEventListener('connectionstatechange',()=>{if(!closed.current)log('peer',pc.connectionState)});
   pc.addEventListener('icegatheringstatechange',()=>{if(!closed.current)log('gathering',pc.iceGatheringState)});
   async function playOpeningClip(which:'greeting'|'followup'){
    if(!clips||!ctx.current||!target||!openingSpeaker.current||closed.current||closing.current)throw Error('Approved opening unavailable');
    const node=ctx.current.createBufferSource();node.buffer=clips[which];node.connect(target);node.connect(openingSpeaker.current);
    openingAudio.current=node;log('app_opening',{clip:which,text:PARTICIPANT_OPENING_COPY[which]});
    setStatus(PARTICIPANT_OPENING_COPY[which]);
    await new Promise<void>((resolve,reject)=>{node.onended=()=>{if(openingAudio.current===node)openingAudio.current=null;node.disconnect();resolve()};try{node.start()}catch(e){reject(e)}});
   }
   async function beginFixedOpening(){
    if(!initialSourceReady||!Number.isInteger(resumeNumber)||!clips){await recover('Initial source or fixed opening unavailable');return}
    log('buffer',{kind:'complete session preloaded',lesson,acknowledged:1,delivery:'initial-config',resumeNumber});
    sourceReady=true;historyRelease.markReady();
    try{
     await playOpeningClip('greeting');
     if(closed.current||closing.current)return;
     openingController.greetingFinished();
     mic.current?.getAudioTracks().forEach(track=>{track.enabled=true});
     log('app_listening',{open:true,phase:'greeting-complete'});
     setStatus('Ready — let SAI know when you are ready');
     openingTimer.current=window.setTimeout(()=>{
      openingTimer.current=null;
      if(closed.current||closing.current||!openingController.check())return;
      // Prevent the app's own loudspeaker from waking Live during the check-in.
      mic.current?.getAudioTracks().forEach(track=>{track.enabled=false});
      log('app_listening',{open:false,phase:'followup-start'});
      void playOpeningClip('followup').then(()=>{
       if(!closed.current&&!closing.current){mic.current?.getAudioTracks().forEach(track=>{track.enabled=true});log('app_listening',{open:true,phase:'followup-complete'});setStatus('Ready — let SAI know when you are ready');}
      }).catch(()=>void recover('Fixed readiness check-in unavailable'));
     },5000);
    }catch{await recover('Fixed greeting unavailable');}
   }
   function beginPrefill(){
    if(speechWake)return;
    if(!startTime.current||(!participant&&!heard)||prefillStarted||closed.current||closing.current)return;
    prefillStarted=true;setStatus('Connected — loading approved '+label);
    void (async()=>{try{
     const response=await request('prefill',{token:token.current});
     if(closed.current||closing.current)return;
     if(response.kind!=='acknowledged'||!Number.isInteger(response.count)||response.count<1)throw Error('Invalid readiness acknowledgement');
     log('buffer',{kind:'complete session preloaded',lesson,acknowledged:response.count});
     sourceReady=true;historyRelease.markReady();setPrefilled(true);setStatus(automated?'Ready — verification will close shortly':participant?'Ready — say hello to SAI':'Ready — SAI will guide you into '+label);
     if(automated)window.setTimeout(end,15000);
    }catch{if(!closed.current&&!closing.current){log('buffer','Prefill failed; no complete source claim');end()}}})();
   }
   const h=await openNativeLive({peer:peer.current,stream:mic.current,audio:audio.current,outputGate:startupGate,speechWake,deadlineMs:automated?75000:1820000,
    exchange:async sdp=>{const response=await request('start',{sdp,verification:automated});token.current=response.token;if(speechWake){initialSourceReady=response.initialSourceReady===true;resumeNumber=response.resumeNumber;if(!initialSourceReady||!Number.isInteger(resumeNumber))throw Error('Initial source readiness missing');}if(typeof response.guardToken==='string'){guardToken.current=response.guardToken;backup.current?.setGuardToken(response.guardToken);}if(founder&&response.founderSession&&backup.current?.id){const scope={session:response.founderSession,recordingId:backup.current.id};founderSession.current=scope;setFounderScope(scope);if(closed.current||closing.current)endFounder();}return response},
    onStage:s=>{stage=s;log('stage',s);setStatus(s+'…')},
    onMedia:s=>{log('media',s);if(!remote.current&&audio.current?.srcObject instanceof MediaStream&&ctx.current&&target){ctx.current.createMediaStreamSource(audio.current.srcObject).connect(target);remote.current=true;log('recording','remote and microphone tracks connected')}},
    onEvent:e=>{
     if(e.type==='session.startup_output'||e.type==='session.startup_input'){
      // Record counts/timing without storing the unheard words as teaching or
      // feeding them into any question, history or founder-correction logic.
      entries.current.push({seconds:at(),kind:e.type,detail:'Suppressed before genuine participant speech',startMs:e.startMs,endMs:e.endMs});
      if(speechWake&&e.type==='session.startup_output')void recover('Unexpected provider startup speech — certification failed');
      return;
     }
     if(speechWake&&e.type==='session.resumed'){
      // Advisory only. A VAD wake may be delivered late, on ambient
      // sound, or while the app has intentionally gated its microphone.
      // Never cancel the invitation, enable the mic, or admit audio on
      // this notification alone. The accepted timed input does that.
      log('session','provider wake status received');
      return;
     }
     if(speechWake&&e.type==='session.input_transcript.delta'&&e.delta.trim()){
      openingController.participantHeard();stopOpening();setPrefilled(true);setStatus('Connected — SAI is listening');
     }
     scripture.observe(e);
     if(participant&&!automated)historyRelease.observe(e);
     if(e.type==='session.started'||e.type==='session.transport_ready'){
      if(startTime.current)return;
      startTime.current=performance.now();setReady(true);setStatus(speechWake?'Connected — approved opening':'Connected — waiting for SAI greeting');log('session',speechWake?'transport ready, inference waiting for speech':'provider confirmed started');
      if(speechWake)void beginFixedOpening();else beginPrefill();
      window.setTimeout(()=>{if(!heard&&!closed.current&&!closing.current&&!participant){log('speech','No provider greeting received; closing without claiming readiness');end()}},45000);
      timer.current=window.setInterval(()=>{
       if(closed.current||closing.current)return;
       const seconds=at();setElapsed(seconds);
        if(participant&&!automated&&!completing.current&&!reviewOpen.current&&seconds%4===0&&historyRelease.take()){
         void request('history_context',{token:token.current}).then(result=>{historyRelease.settle('acknowledged');if(!closed.current&&!closing.current)log('history_context',{providerAcknowledged:true,count:result.count});}).catch(error=>{const kind=error?.kind==='not_ready'?'not_ready':'unconfirmed';historyRelease.settle(kind);if(kind!=='not_ready'&&!closed.current&&!closing.current)log('history_context','Historical context unavailable; do not infer prior discovery');});
        }
       // Ordinary recording chunks carry transcript evidence, not client
       // assertions of completion. Bound requests and wait after participant speech.
       if(participant&&sourceReady&&!automated&&!completing.current&&!reviewOpen.current&&!coverageBusy&&coverageLastOutput>coverageCheckedOutput&&seconds-coverageLastCheck>=12&&performance.now()-coverageLastInput>=4000&&coverageLastOutput>coverageLastInput){
        coverageBusy=true;coverageLastCheck=seconds;const checked=coverageLastOutput;
        void request('coverage_checkpoint',{token:token.current,lastGapKey:coverageLastGapKey,observeOnly:coverageObserveOnly}).then(result=>{
         if(closed.current||closing.current||completing.current)return;
         coverageCheckedOutput=checked;
         if(typeof result.confirmed==='number'&&result.confirmed!==coverageLastConfirmed){coverageLastConfirmed=result.confirmed;log('coverage_checkpoint',{confirmed:result.confirmed,total:result.total,nextNumber:result.nextNumber});}
         if(result.correctionAcknowledged===true&&typeof result.gapKey==='string'){coverageLastGapKey=result.gapKey;log('coverage_checkpoint',{correctionAcknowledged:true,nextNumber:result.nextNumber});}
        }).catch(error=>{
         // An ambiguous dispatch is not replayed; subsequent checks observe only.
         // Explicitly pre-dispatch not_ready can be retried after backup catches up.
         if(error?.kind!=='not_ready'){coverageObserveOnly=true;if(!closed.current&&!closing.current)log('coverage_checkpoint','Correction or coverage not confirmed; no automatic redispatch');}
        }).finally(()=>{coverageBusy=false;});
       }
       if(participant&&sourceReady&&!automated&&!completing.current&&!reviewOpen.current&&responseDeadline.current.check(performance.now())){setResponseDelayed(true);log('response_deadline','Unanswered participant turn exceeded ten seconds');}
       if(seconds>=MAX_SECONDS){log('checkpoint','30-minute protective limit reached; closing');end();return}
       if(guardToken.current&&seconds-lastHeartbeat>=30){lastHeartbeat=seconds;void request('guard',{token:guardToken.current}).catch(()=>log('guard','Independent heartbeat not acknowledged; recording heartbeat remains available'));}
        if(seconds>= (sent+1)*60){
        sent++;
        void (async()=>{try{const stats=peer.current?nativeLiveMediaCounters(await peer.current.getStats()):null;log('checkpoint',{seconds,connection:peer.current?.connectionState,stats})}catch{log('checkpoint','media counters unavailable')}})();
       }
      },1000);
     }else if(e.type==='session.input_transcript.delta'||e.type==='session.output_transcript.delta'){
      entries.current.push({seconds:at(),kind:e.type,detail:e.delta,startMs:e.startMs,endMs:e.endMs});
      if(e.delta.trim()){if(e.type==='session.input_transcript.delta')coverageLastInput=performance.now();else coverageLastOutput=performance.now();}
      if(participant&&sourceReady&&!automated&&!closed.current&&!closing.current&&!completing.current&&!reviewOpen.current){if(e.type==='session.input_transcript.delta'){if(e.delta.trim()){responseDeadline.current.input(e.delta,performance.now());setResponseDelayed(false);}}else if(responseDeadline.current.output(e.delta)){setResponseDelayed(false);}}else responseDeadline.current.reset();
      if(reviewOpen.current)cadence.observe('input','Founder discussion',performance.now());
      if(participant&&sourceReady&&!automated&&!closed.current&&!closing.current&&!completing.current&&!reviewOpen.current&&cadence.observe(e.type==='session.output_transcript.delta'?'output':'input',e.delta,performance.now())){log('check_in','Teaching interval reached; requesting natural check-in');void request('check_in',{token:token.current}).then(()=>log('check_in','Provider acknowledged pacing instruction')).catch(()=>log('check_in','Pacing instruction unconfirmed; guide retains ordinary check-in instruction'));}
      if(e.type==='session.output_transcript.delta'){setGuideText(t=>(t+e.delta).slice(-16000));setGuidePage(t=>advanceGuidePage(t,e.delta));}
      else if(e.type==='session.input_transcript.delta')founderInput(e.delta);
      if(e.type==='session.output_transcript.delta'&&!heard){heard=true;log('speech','SAI output transcript received');beginPrefill()}
     }
     else if(e.type==='session.unconfirmed'&&opening&&!startTime.current){earlyUnconfirmed=true;log('transport','closed before provider confirmed start')}
     else if(e.type==='session.unconfirmed'&&!completing.current)void recover(startTime.current?'Live connection interrupted':'Connection ended before provider readiness');
     else if(e.type==='session.closed'||e.type==='error'){scripture.reset();finish(e.type==='session.closed'?'Provider confirmed closed':'Provider error');}
    }
   });
   opening=false;
   if(closed.current){h.close();return}handle.current=h;
   if(earlyUnconfirmed){void recover('Connection ended before provider readiness');return}
   if(closing.current)h.close();
  }catch(e){
   opening=false;
   const err=e as {kind?:string;status?:number};
   const detail=err?.kind==='opening_audio_unavailable'?'Approved fixed SAI voice clips are not available. No Live session was started.':err?.kind==='budget_blocked'?'Private test budget reservation unavailable (HTTP 403).':backupSetupMessage(e)??nativeLiveDiagnostic(stage,e);
   await recover('Test could not start: '+detail+' No live success claimed.');
  }
 }
 if(participant)return <section className="sai-participant-conversation">
  <div className="sai-participant-orb" data-active={ready} aria-hidden="true"><span>SAI</span></div>
  <p role="status" className="sai-participant-status">{status==='Not started'?(returning?'Welcome back.':'Ready when you are.'):status} <span>{Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')}</span></p>
  {!busy&&!recording&&!transcript&&<><p>Speak naturally with SAI. You can interrupt at any time to ask a question. For this private pilot, your microphone and guide audio are recorded and backed up to your account. Relevant discoveries and responses may be saved to help SAI support your journey across sessions.</p><button className="sai-participant-primary" onClick={()=>void start()}>{returning?'Resume '+label:'Begin '+label}</button></>}
  {ready&&!prefilled&&<p>Tell SAI when you are ready to begin or continue.</p>}
  <audio ref={audio} autoPlay controls={false} muted={speakerMuted}/>
  {guidePage&&<div className="sai-live-text" role="region" aria-label="Current spoken passage">{guidePage}</div>}
  {ready&&responseDelayed&&<div role="alert"><p>{RECOVERY_MESSAGE}</p><button type="button" disabled={recoveryPending} onClick={()=>void continueAfterDelay()}>{recoveryPending?'Requesting continuation…':'Continue lesson'}</button></div>}
  {ready&&<button type="button" aria-pressed={speakerMuted} onClick={toggleSpeaker}>{speakerMuted?'Unmute SAI':'Mute SAI'}</button>}
  {ready&&<SpeakingPaceControl pace={speakingPace} disabled={!prefilled||completionPending} onCommit={changeSpeakingPace}/>}
  {ready&&paceNotice&&<p role="status">{paceNotice}</p>}
  {founder&&founderScope&&<FounderReview key={founderScope.session} active={founderIntent&&ready} lesson={lesson} guideText={guideText} close={()=>setReview(false)} {...founderScope}/>}
  {ready&&<div className="sai-participant-actions"><button className="sai-participant-primary" disabled={!prefilled||completionPending} onClick={()=>void completeParticipant()}>Finish session</button><button disabled={completionPending} onClick={end}>Pause and return later</button></div>}
  {completionNotice&&<p role="status">{completionNotice}</p>}
  {!busy&&(recording||transcript)&&<a className="sai-participant-primary" href="/sai/formation">Return to your journey</a>}
  {backupStatus&&<p className="sai-participant-backup" aria-live="polite">{backupStatus.includes('pending')||backupStatus.includes('failed')?backupStatus:''}</p>}
 </section>;
 return <section><p aria-live="polite">{backupStatus}</p><button onClick={()=>void verifyBackup()} disabled={busy}>Verify automatic backup (no microphone or AI)</button>{' '}<button onClick={()=>void restore(true)} disabled={busy}>Recover last recording</button>{recovered&&<p><a href={recovered.audio} download="SAI-recovered-last.webm">Recovered audio</a>{' · '}<a href={recovered.transcript} download="SAI-recovered-last.json">Recovered transcript</a></p>}<p role="status">{status} · {Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')}</p>{operator&&<button onClick={()=>void verifyServer()} disabled={busy||!!recording||!!transcript}>Verify Awaken source and Gleam (server)</button>}{' '}<button onClick={()=>void start(true)} disabled={busy||!!recording||!!transcript}>Verify connection (no microphone)</button>{' '}<button onClick={()=>void start()} disabled={busy||!!recording||!!transcript}>Start {label} live test and recording</button>{' '}<button onClick={end} disabled={!ready}>End test</button><audio ref={audio} autoPlay controls/><p>Wait until Ready appears; SAI will invite you to begin {label}. You may interrupt naturally. Audio and transcript checkpoints save automatically during this test. Use End test for final confirmation; downloads are also available. The 30-minute protective limit remains for this private test.</p><ul>{logs.map((l,i)=><li key={i}>{l}</li>)}</ul>{recording&&<p><a href={recording} download={'SAI-full-'+lesson+'.webm'}>Save test audio</a></p>}{transcript&&<p><a href={transcript} download={'SAI-full-'+lesson+'.json'}>Save transcript and checkpoints</a></p>}</section>
}









