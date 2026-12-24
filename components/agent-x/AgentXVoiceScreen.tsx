'use client';
import { useEffect, useRef, useState } from 'react';
import { createPrivateVoiceSocket, type PrivateVoiceSocket } from './private-voice-socket.mjs';
import { createBrowserVoicePlayback, type VoiceReply } from './voice-playback.mjs';
import { createPrivateMicrophone, type PrivateMicrophone } from './private-microphone.mjs';
import { createPrivateHandsFree, type PrivateHandsFree } from './private-handsfree.mjs';
import type { DemoDetails } from './demo-browser-trace.mjs';
import styles from './AgentXVoiceScreen.module.css';

type Playback = ReturnType<typeof createBrowserVoicePlayback>;
type SocketFactory = (options:{onDisconnect:()=>void})=>PrivateVoiceSocket;
type PlaybackFactory = typeof createBrowserVoicePlayback;
type Phase = 'consent'|'opening'|'working'|'listening'|'stopping'|'paused'|'restart'|'reauth'|'practice'|'complete';
type Transcribe = (audio:Blob,signal:AbortSignal)=>Promise<string>;
type Runtime = {socket:PrivateVoiceSocket;playback:Playback;busy:boolean;stopping:boolean;interrupted:boolean;mic?:PrivateMicrophone;transcribe?:Transcribe;capture?:AbortController;handsFree?:PrivateHandsFree;acceptSpeech?:boolean;pendingText?:string;completing?:boolean};
const restartKinds = new Set(['restart_required','accounting_error','authentication_required','disabled','closed']);
const stopCommand = (text:string) => ['hold on','pause'].includes(text.trim().toLowerCase().replace(/[.!?]+$/,'').trim());

// Private voice candidate only. The page/endpoint must be mounted by a verified
// preview runtime. No automatic reconnect, client-side synthesis, or stored
// conversation. Until a vetted microphone/STT adapter is connected, text is
// an explicitly labeled fallback, not a claim of live two-way voice.
export function AgentXVoiceScreen({
  makeSocket=createPrivateVoiceSocket,
  makePlayback=createBrowserVoicePlayback,
  makeMicrophone=createPrivateMicrophone,
  transcribe,
  handsFree=false,
  makeHandsFree=createPrivateHandsFree,
  diagnosticUntil=0,
  returning=false,
  onTrace,
}: {makeSocket?:SocketFactory;makePlayback?:PlaybackFactory;makeMicrophone?:()=>PrivateMicrophone;transcribe?:Transcribe;handsFree?:boolean;makeHandsFree?:typeof createPrivateHandsFree;diagnosticUntil?:number;returning?:boolean;onTrace?:(event:string,details?:DemoDetails)=>void}={}) {
  const runtime=useRef<Runtime|null>(null);
  const diagnostic=Number.isFinite(diagnosticUntil)&&diagnosticUntil>Date.now()&&diagnosticUntil-Date.now()<=3_600_000;
  const evidence=useRef<{role:'guide'|'participant';at:number;text:string;wav?:string;outcome?:string;playedSeconds?:number}[]>([]);
  const evidenceBytes=useRef(0);
  const [recordedCount,setRecordedCount]=useState(0);
  const [recordingLimited,setRecordingLimited]=useState(false);
  function addEvidence(entry:typeof evidence.current[number],bytes=0){
    if(diagnosticUntil<=Date.now()||!diagnostic)return;
    if(evidenceBytes.current+bytes>100_000_000){setRecordingLimited(true);return;}
    evidenceBytes.current+=bytes;evidence.current.push(entry);setRecordedCount(evidence.current.length);
  }
  function recordParticipant(text:string){onTrace?.('participant_reply',{text});if(diagnostic)addEvidence({role:'participant',at:Date.now(),text});}
  function exportEvidence(){
    const file=new Blob([JSON.stringify({mode:'private Awaken diagnostic; independent fidelity not verified; participant replies recorded as text',entries:evidence.current},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(file);const link=document.createElement('a');link.href=url;link.download='SAI-Awaken-diagnostic-recording.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const [phase,setPhase]=useState<Phase>('consent');
  const [frame,setFrame]=useState({text:'',speaking:false});
  const [message,setMessage]=useState('');
  const [notice,setNotice]=useState('');
  const [completionReady,setCompletionReady]=useState(false);
  const [audioState,setAudioState]=useState<'idle'|'capturing'|'transcribing'>('idle');
  const [handsFreeReady,setHandsFreeReady]=useState(false);
  useEffect(()=>{onTrace?.('ui_state',{phase,notice,audioState,handsFreeReady,completionReady});},[onTrace,phase,notice,audioState,handsFreeReady,completionReady]);
  function releaseMic(r:Runtime){r.acceptSpeech=false;r.pendingText=undefined;r.capture?.abort();r.capture=undefined;r.handsFree?.dispose();r.mic?.dispose();}
  function drop(r:Runtime){
    if(runtime.current!==r)return;
    runtime.current=null;
    releaseMic(r);setHandsFreeReady(false);setAudioState('idle');
    // Stop local playback even if the socket has already failed. No late
    // frame or reply may update a new screen/session.
    void r.playback.interrupt().catch(()=>{});
    r.socket.dispose();
    setCompletionReady(false);setFrame({text:'',speaking:false});
    setMessage('');
  }
  useEffect(()=>()=>{const r=runtime.current;runtime.current=null;if(r){releaseMic(r);void r.playback.interrupt().catch(()=>{});r.socket.dispose();}},[]);
  useEffect(()=>{
    const hidden=()=>{
      const r=runtime.current;
      if(!document.hidden||!r?.handsFree)return;
      r.acceptSpeech=false;r.pendingText=undefined;r.handsFree.dispose();r.handsFree=undefined;
      r.capture?.abort();r.capture=undefined;setHandsFreeReady(false);setAudioState('idle');
      setNotice('Hands-free microphone stopped when the page was hidden. You can use Speak reply or return to the session.');
      if(r.busy&&!r.stopping)void hold();else settle(r);
    };
    document.addEventListener('visibilitychange',hidden);
    return()=>document.removeEventListener('visibilitychange',hidden);
  },[]);
  function fail(r:Runtime,kind:string){
    if(runtime.current!==r)return;
    onTrace?.('connection_failure',{kind});
    drop(r);
    setNotice(kind==='authentication_required'?'Sign in again to return to your session.':r.completing?'The connection ended before completion was confirmed. Return to check your saved progress.':'The live conversation ended. Return to the unfinished session at its authored beginning.');
    setPhase(kind==='authentication_required'?'reauth':'restart');
  }
  function settle(r:Runtime){
    if(runtime.current!==r||r.busy||r.stopping||r.capture)return;
    // The stopped guide's pending provider work must settle before the
    // participant's new utterance can be sent to SAI. Never send it twice.
    if(r.pendingText){const text=r.pendingText;r.pendingText=undefined;r.handsFree?.enable();recordParticipant(text);void turn(r,()=>r.socket.submit(text));return;}
    setPhase(r.interrupted?'paused':'listening');
  }
  async function turn(r:Runtime,request:()=>Promise<VoiceReply & {turnId?:string}>){
    if(runtime.current!==r||r.busy||r.stopping||r.capture)return;
    r.busy=true;r.interrupted=false;setCompletionReady(false);setPhase('working');setNotice('');
    try{
      let reply=await request();
      onTrace?.('turn_response',{kind:reply.kind});
      if(runtime.current!==r)return;
      if(!r.interrupted&&reply.kind==='ready'&&reply.turnId)reply=await r.playback.playTurn(reply.turnId);
      if(runtime.current!==r)return;
      onTrace?.('turn_outcome',{kind:reply.kind,completionReady:reply.completionReady===true});
      if(restartKinds.has(reply.kind)){fail(r,reply.kind);return;}
      if(r.interrupted||reply.kind==='interrupted'||reply.kind==='interrupt_pending'){
        r.interrupted=true;return;
      }
      if(reply.kind==='delivered')setCompletionReady(reply.completionReady===true);
      if(reply.kind!=='delivered'){
        // A nonterminal error might leave a prepared passage pending. Do not
        // silently skip it or issue another model turn against uncertain state.
        r.interrupted=true;
        setNotice(reply.kind==='budget_blocked'?'The private pilot spending limit blocked this turn.':'The guide could not finish this turn. Resume the remaining passage or end the conversation.');
        if(reply.kind!=='no_turn'){
          const stopped=await r.playback.interrupt();
          if(runtime.current!==r)return;
          if(restartKinds.has(stopped.kind)){fail(r,stopped.kind);return;}
        }
      }
    }catch{fail(r,'restart_required');}
    finally{r.busy=false;settle(r);}
  }
  async function start(enableContinuous=false){
    if(runtime.current)return;
    onTrace?.('begin_conversation',{handsFree:enableContinuous});
    setPhase('opening');setNotice('');setFrame({text:'',speaking:false});
    let r:Runtime|undefined;
    try{
      const socket=makeSocket({onDisconnect:()=>{if(r)fail(r,'restart_required');}});
      let playback:Playback;
      try{playback=makePlayback({transport:socket,onFrame:next=>{if(r&&runtime.current===r){setFrame(next);if(next.speaking)onTrace?.('guide_playing',{text:next.text});}},onRecordedClip:diagnostic||onTrace?({clip,outcome,playedSeconds})=>{
        if(!r)return;
        onTrace?.('guide_clip',{text:clip.text,index:clip.index,turnId:clip.turnId,outcome,playedSeconds});
        if(!diagnostic)return;
        if(evidenceBytes.current+clip.bytes.length>100_000_000){setRecordingLimited(true);return;}
        let binary='';for(let i=0;i<clip.bytes.length;i+=8192)binary+=String.fromCharCode(...clip.bytes.subarray(i,i+8192));
        addEvidence({role:'guide',at:Date.now(),text:clip.text,wav:btoa(binary),outcome,playedSeconds},clip.bytes.length);
      }:undefined});}
      catch(error){socket.dispose();throw error;}
      r={socket,playback,busy:false,stopping:false,interrupted:false};
      runtime.current=r;
      // No microphone capture or browser-owned speech service without an
      // explicitly mounted, reviewed private transcription adapter.
      if(transcribe){r.mic=makeMicrophone();r.transcribe=transcribe;}
      let handsFreeStart:Promise<boolean>|undefined;
      if(handsFree&&enableContinuous&&r.transcribe){
        const bound=r;
        bound.handsFree=makeHandsFree({
          onStart:()=>{
            if(runtime.current!==bound||!bound.acceptSpeech||bound.capture||bound.pendingText)return false;
            bound.capture=new AbortController();setAudioState('capturing');setNotice('');
            // Stop local playback immediately, while the utterance is still being captured.
            if(bound.busy&&!bound.stopping)void hold();
            return true;
          },
          onAudio:audio=>{void recognizeHandsFree(bound,audio);},
          onUnavailable:()=>{
            if(runtime.current!==bound)return;
            const wasActive=bound.acceptSpeech===true;bound.acceptSpeech=false;
            bound.capture?.abort();bound.capture=undefined;bound.handsFree?.dispose();bound.handsFree=undefined;
            setHandsFreeReady(false);setAudioState('idle');
            setNotice('Hands-free microphone is unavailable. Use Speak reply or type a reply.');
            if(wasActive)settle(bound);
          },
        });
        handsFreeStart=bound.handsFree.start();
      }
      const opened=await socket.open(true);
      onTrace?.('session_open',{kind:opened.kind,sessionKey:opened.sessionKey,mode:opened.mode});
      if(runtime.current!==r)return;
      if(opened.kind!=='ready'){
        if(opened.kind==='practice_pending'||opened.kind==='complete'){
          drop(r);
          setNotice(opened.kind==='complete'?'Your formation sessions are complete.':opened.unlockAt?'Your practice period is not yet complete.':'Continue your practice before returning.');
          setPhase(opened.kind==='complete'?'complete':'practice');
        }else fail(r,opened.kind);
        return;
      }
      if(handsFreeStart){
        const bound=r;
        let timer:ReturnType<typeof setTimeout>|undefined;
        const ready=await Promise.race([handsFreeStart,new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),30000);})]);
        if(timer!==undefined)clearTimeout(timer);
        if(runtime.current!==bound)return;
        const active=ready&&!!bound.handsFree&&!document.hidden;
        setHandsFreeReady(active);bound.acceptSpeech=active;
        if(!active){bound.handsFree?.dispose();bound.handsFree=undefined;}
      }
      await turn(r,()=>socket.begin());
    }catch{
      if(r)fail(r,'restart_required');
      else{setNotice('Private voice is unavailable on this connection.');setPhase('restart');}
    }
  }
  async function hold(){
    const r=runtime.current;
    if(!r||r.stopping||r.completing||!r.busy)return;
    onTrace?.('pause_requested');
    r.interrupted=true;r.stopping=true;setPhase('stopping');
    try{
      const reply=await r.playback.interrupt();
      if(runtime.current!==r)return;
      if(restartKinds.has(reply.kind)){fail(r,reply.kind);return;}
      if(reply.kind!=='interrupted'&&reply.kind!=='interrupt_pending'&&reply.kind!=='no_turn'){fail(r,'restart_required');return;}
    }catch{fail(r,'restart_required');}
    finally{r.stopping=false;settle(r);}
  }
  function submit(){
    const r=runtime.current,text=message.trim();
    if(!r||!text||r.stopping||r.completing||r.capture||r.pendingText)return;
    if(stopCommand(text)&&r.busy){setMessage('');void hold();return;}
    if(r.busy)return;
    setMessage('');
    recordParticipant(text);
    void turn(r,()=>r.socket.submit(text));
  }
  async function recognizeHandsFree(r:Runtime,audio:Blob){
    const capture=r.capture;
    if(runtime.current!==r||!capture||!r.transcribe||capture.signal.aborted)return;
    const valid=()=>runtime.current===r&&r.capture===capture&&!capture.signal.aborted;
    setAudioState('transcribing');
    try{
      const text=(await r.transcribe(audio,capture.signal)).trim();
      if(!valid())return;
      r.capture=undefined;setAudioState('idle');
      if(!text||text.length>12000){
        setNotice('No complete spoken reply was recognized. You can speak again or resume.');
        r.handsFree?.enable();settle(r);return;
      }
      // Only SAI receives participant text. Stone is isolated behind the
      // verified renderer and receives only the guide's chosen words.
      r.pendingText=text;settle(r);
    }catch{
      if(!valid())return;
      r.capture=undefined;setAudioState('idle');
      setNotice('Speech input is unavailable. Try again or type your reply.');
      r.handsFree?.enable();settle(r);
    }
  }
  async function record(){
    const r=runtime.current;
    if(!r||!r.mic||!r.transcribe||r.busy||r.stopping||r.capture)return;
    const capture=new AbortController();r.capture=capture;
    const valid=()=>runtime.current===r&&r.capture===capture&&!capture.signal.aborted;
    const clear=()=>{if(valid()){r.capture=undefined;setAudioState('idle');}};
    onTrace?.('microphone_requested');
    setAudioState('capturing');setNotice('');
    try{
      const result=await r.mic.start();
      if(!valid())return;
      if(result.kind!=='audio'){
        clear();setNotice(result.kind==='permission_denied'?'Microphone permission was denied. You can type your reply.':'No complete recording was available. Try again or type your reply.');return;
      }
      setAudioState('transcribing');
      const text=(await r.transcribe(result.audio,capture.signal)).trim();
      if(!valid())return;
      clear();
      if(!text||text.length>12000){setNotice('No complete spoken reply was recognized. Try again or type your reply.');return;}
      recordParticipant(text);void turn(r,()=>r.socket.submit(text));
    }catch{if(valid()){clear();setNotice('Speech input is unavailable. Try again or type your reply.');}}
  }
  function cancelRecording(){const r=runtime.current;if(!r?.capture)return;r.capture.abort();r.capture=undefined;r.mic?.cancel();r.handsFree?.enable();setAudioState('idle');settle(r);}
  function resume(){const r=runtime.current;if(r&&!r.busy&&!r.stopping&&!r.capture){onTrace?.('resume_requested');void turn(r,()=>r.socket.resume());}}
  async function complete(){
    const r=runtime.current;
    if(!r||!completionReady||r.busy||r.stopping||r.capture||r.pendingText)return;
    onTrace?.('complete_requested');
    const acceptSpeech=r.acceptSpeech;r.acceptSpeech=false;r.busy=true;r.completing=true;setPhase('working');setNotice('Saving session completion…');
    try{
      const reply=await r.socket.complete();
      onTrace?.('complete_outcome',{kind:reply.kind});
      if(runtime.current!==r)return;
      if(reply.kind==='session_completed'){
        drop(r);setNotice('Session completed and saved. Return when you are ready.');setPhase('restart');return;
      }
      if(restartKinds.has(reply.kind)||reply.kind==='conflict'){fail(r,reply.kind);return;}
      setNotice('Completion was not saved. Continue your session or try again.');
    }catch{fail(r,'restart_required');}
    finally{r.busy=false;r.completing=false;if(runtime.current===r){if(r.handsFree)r.acceptSpeech=acceptSpeech;r.handsFree?.enable();settle(r);}}
  }
  function end(){
    const r=runtime.current;if(!r)return;
    onTrace?.('end_conversation');
    drop(r);setNotice('The unfinished session will restart at its authored beginning when you return.');setPhase('restart');
  }
  const active=['working','listening','stopping','paused'].includes(phase);
  const working=phase==='working'||phase==='stopping';
  const status=phase==='stopping'?'Pausing…':frame.speaking?'Guide speaking':phase==='working'?'Guide responding…':phase==='paused'?'Paused':phase==='listening'?'Your turn':'';
  return <section className={styles.screen}>
    <header><h1>SAI-RTS Formation Guide</h1></header>
    {(diagnostic||recordedCount>0)&&<aside><p>Private diagnostic recording: Stone clips are not independently verified. Participant replies are saved as text in this browser only.</p>{recordingLimited&&<p role="status">Recording size limit reached; some clips were not saved.</p>}<button type="button" disabled={!recordedCount} onClick={exportEvidence}>Download diagnostic recording ({recordedCount} entries)</button></aside>}
    {phase==='consent'&&<p>{returning?'Welcome back.':'Welcome.'} SAI is your live AI guide through the Reforming the Soul Formation curriculum. The curriculum is human-authored and fixed; SAI does not generate or change it. You may speak up, ask questions or pause at any time. By beginning, you agree that RTS saves your session progress and relevant discoveries in your own words so SAI can build on them when you return. The app does not save a full conversation transcript. You may choose not to share personal information.</p>}
    {['consent','restart'].includes(phase)&&handsFree&&<p>You may choose hands-free mode. It keeps the microphone active during this private conversation, detects speech, and sends utterances for transcription to SAI. The voice renderer never receives microphone audio. End the conversation to turn the microphone off.</p>}
    {notice&&<p role="status">{notice}</p>}
    {['consent','restart','practice'].includes(phase)&&<>
      {handsFree&&phase!=='practice'&&<button className="button" onClick={()=>void start(true)}>{phase==='consent'&&!returning?'Begin hands-free conversation':'Return hands-free'}</button>}
      <button className="button" onClick={()=>void start(false)}>{phase==='consent'&&!returning?'Begin private conversation':phase==='practice'?'Check practice period':'Return to session'}</button>
    </>}
    {phase==='opening'&&<p role="status">Opening private conversation…</p>}
    {phase==='reauth'&&<a href="/sign-in">Sign in</a>}
    {active&&<>
      <div className={styles.stage}>
        <div className={styles.indicator} data-speaking={frame.speaking?'true':'false'} aria-hidden="true"/>
        <p role="status" className={styles.status}>{status}</p>
        <p className={styles.paragraph} aria-label="Current guide paragraph" aria-live="polite">{frame.text}</p>
      </div>
      {handsFreeReady?<><p className={styles.fallback}>Hands-free microphone is on for this private session. Speak to interrupt or reply. The voice renderer receives only SAI’s chosen words.</p>
        {audioState==='capturing'&&<p role="status">Listening to your reply…</p>}
        {audioState==='transcribing'&&<p role="status">Recognizing your reply…</p>}
        {audioState!=='idle'&&<button type="button" onClick={cancelRecording}>Cancel reply</button>}
      </>:runtime.current?.mic?<>
        <p className={styles.fallback}>Speak after the guide pauses, or use Hold on / Pause before recording. Text remains available.</p>
        <div className={styles.actions}>
          {audioState==='idle'&&<button type="button" disabled={working} onClick={()=>void record()}>Speak reply</button>}
          {audioState==='capturing'&&<button type="button" onClick={()=>runtime.current?.mic?.finish()}>Finish speaking</button>}
          {audioState==='transcribing'&&<p role="status">Recognizing your reply…</p>}
          {audioState!=='idle'&&<button type="button" onClick={cancelRecording}>Cancel recording</button>}
        </div>
      </>:<p className={styles.fallback}>Microphone input is not connected in this preview. You can type a reply below.</p>}
      <form className={styles.controls} onSubmit={e=>{e.preventDefault();submit();}}>
        <label htmlFor="agent-x-voice-reply">Your reply (text fallback)</label>
        <textarea id="agent-x-voice-reply" rows={2} maxLength={12000} value={message} onChange={e=>setMessage(e.target.value)} disabled={phase==='stopping'||audioState!=='idle'||runtime.current?.completing}/>
        <div className={styles.actions}>
          <button type="submit" disabled={!message.trim()||phase==='stopping'||audioState!=='idle'||(working&&!stopCommand(message))}>Send</button>
          <button type="button" disabled={phase!=='working'||runtime.current?.completing} onClick={()=>void hold()}>Hold on / Pause</button>
          {phase==='paused'&&<button type="button" disabled={audioState!=='idle'} onClick={resume}>Resume remaining passage</button>}
          {completionReady&&phase==='listening'&&<button type="button" disabled={audioState!=='idle'} onClick={()=>void complete()}>Complete session</button>}
          <button type="button" disabled={runtime.current?.completing} onClick={end}>End conversation</button>
        </div>
      </form>
    </>}
  </section>;
}



