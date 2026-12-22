'use client';
import { useEffect, useRef, useState } from 'react';
import { createPrivateVoiceSocket, type PrivateVoiceSocket } from './private-voice-socket.mjs';
import { createBrowserVoicePlayback, type VoiceReply } from './voice-playback.mjs';
import { createPrivateMicrophone, type PrivateMicrophone } from './private-microphone.mjs';
import styles from './AgentXVoiceScreen.module.css';

type Playback = ReturnType<typeof createBrowserVoicePlayback>;
type SocketFactory = (options:{onDisconnect:()=>void})=>PrivateVoiceSocket;
type PlaybackFactory = typeof createBrowserVoicePlayback;
type Phase = 'consent'|'opening'|'working'|'listening'|'stopping'|'paused'|'restart'|'reauth'|'practice'|'complete';
type Transcribe = (audio:Blob,signal:AbortSignal)=>Promise<string>;
type Runtime = {socket:PrivateVoiceSocket;playback:Playback;busy:boolean;stopping:boolean;interrupted:boolean;mic?:PrivateMicrophone;transcribe?:Transcribe;capture?:AbortController};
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
}: {makeSocket?:SocketFactory;makePlayback?:PlaybackFactory;makeMicrophone?:()=>PrivateMicrophone;transcribe?:Transcribe}={}) {
  const runtime=useRef<Runtime|null>(null);
  const [phase,setPhase]=useState<Phase>('consent');
  const [frame,setFrame]=useState({text:'',speaking:false});
  const [message,setMessage]=useState('');
  const [notice,setNotice]=useState('');
  const [audioState,setAudioState]=useState<'idle'|'capturing'|'transcribing'>('idle');
  function releaseMic(r:Runtime){r.capture?.abort();r.capture=undefined;r.mic?.dispose();}
  function drop(r:Runtime){
    if(runtime.current!==r)return;
    runtime.current=null;
    releaseMic(r);setAudioState('idle');
    // Stop local playback even if the socket has already failed. No late
    // frame or reply may update a new screen/session.
    void r.playback.interrupt().catch(()=>{});
    r.socket.dispose();
    setFrame({text:'',speaking:false});
    setMessage('');
  }
  useEffect(()=>()=>{const r=runtime.current;runtime.current=null;if(r){releaseMic(r);void r.playback.interrupt().catch(()=>{});r.socket.dispose();}},[]);
  function fail(r:Runtime,kind:string){
    if(runtime.current!==r)return;
    drop(r);
    setNotice(kind==='authentication_required'?'Sign in again to return to your session.':'The live conversation ended. Return to the unfinished session at its authored beginning.');
    setPhase(kind==='authentication_required'?'reauth':'restart');
  }
  function settle(r:Runtime){
    if(runtime.current!==r||r.busy||r.stopping)return;
    setPhase(r.interrupted?'paused':'listening');
  }
  async function turn(r:Runtime,request:()=>Promise<VoiceReply & {turnId?:string}>){
    if(runtime.current!==r||r.busy||r.stopping||r.capture)return;
    r.busy=true;r.interrupted=false;setPhase('working');setNotice('');
    try{
      let reply=await request();
      if(runtime.current!==r)return;
      if(!r.interrupted&&reply.kind==='ready'&&reply.turnId)reply=await r.playback.playTurn(reply.turnId);
      if(runtime.current!==r)return;
      if(restartKinds.has(reply.kind)){fail(r,reply.kind);return;}
      if(r.interrupted||reply.kind==='interrupted'||reply.kind==='interrupt_pending'){
        r.interrupted=true;return;
      }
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
  async function start(){
    if(runtime.current)return;
    setPhase('opening');setNotice('');setFrame({text:'',speaking:false});
    let r:Runtime|undefined;
    try{
      const socket=makeSocket({onDisconnect:()=>{if(r)fail(r,'restart_required');}});
      let playback:Playback;
      try{playback=makePlayback({transport:socket,onFrame:next=>{if(r&&runtime.current===r)setFrame(next);}});}
      catch(error){socket.dispose();throw error;}
      r={socket,playback,busy:false,stopping:false,interrupted:false};
      runtime.current=r;
      // No microphone capture or browser-owned speech service without an
      // explicitly mounted, reviewed private transcription adapter.
      if(transcribe){r.mic=makeMicrophone();r.transcribe=transcribe;}
      const opened=await socket.open(true);
      if(runtime.current!==r)return;
      if(opened.kind!=='ready'){
        if(opened.kind==='practice_pending'||opened.kind==='complete'){
          drop(r);
          setNotice(opened.kind==='complete'?'Your formation sessions are complete.':opened.unlockAt?'Your practice period is not yet complete.':'Continue your practice before returning.');
          setPhase(opened.kind==='complete'?'complete':'practice');
        }else fail(r,opened.kind);
        return;
      }
      await turn(r,()=>socket.begin());
    }catch{
      if(r)fail(r,'restart_required');
      else{setNotice('Private voice is unavailable on this connection.');setPhase('restart');}
    }
  }
  async function hold(){
    const r=runtime.current;
    if(!r||r.stopping||!r.busy)return;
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
    if(!r||!text||r.stopping||r.capture)return;
    if(stopCommand(text)&&r.busy){setMessage('');void hold();return;}
    if(r.busy)return;
    setMessage('');
    void turn(r,()=>r.socket.submit(text));
  }
  async function record(){
    const r=runtime.current;
    if(!r||!r.mic||!r.transcribe||r.busy||r.stopping||r.capture)return;
    const capture=new AbortController();r.capture=capture;
    const valid=()=>runtime.current===r&&r.capture===capture&&!capture.signal.aborted;
    const clear=()=>{if(valid()){r.capture=undefined;setAudioState('idle');}};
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
      void turn(r,()=>r.socket.submit(text));
    }catch{if(valid()){clear();setNotice('Speech input is unavailable. Try again or type your reply.');}}
  }
  function cancelRecording(){const r=runtime.current;if(!r?.capture)return;r.capture.abort();r.capture=undefined;r.mic?.cancel();setAudioState('idle');}
  function resume(){const r=runtime.current;if(r&&!r.busy&&!r.stopping&&!r.capture)void turn(r,()=>r.socket.resume());}
  function end(){
    const r=runtime.current;if(!r)return;
    drop(r);setNotice('The unfinished session will restart at its authored beginning when you return.');setPhase('restart');
  }
  const active=['working','listening','stopping','paused'].includes(phase);
  const working=phase==='working'||phase==='stopping';
  const status=phase==='stopping'?'Pausing…':frame.speaking?'Guide speaking':phase==='working'?'Guide responding…':phase==='paused'?'Paused':phase==='listening'?'Your turn':'';
  return <section className={styles.screen}>
    <header><h1>SAI-RTS Formation Guide</h1></header>
    {phase==='consent'&&<p>Welcome. SAI is your live AI guide through the Reforming the Soul Formation curriculum. The curriculum is human-authored and fixed; SAI does not generate or change it. You may speak up, ask questions or pause at any time. The app records session progress, not a saved transcript of your conversation.</p>}
    {notice&&<p role="status">{notice}</p>}
    {['consent','restart','practice'].includes(phase)&&<button className="button" onClick={()=>void start()}>{phase==='consent'?'Begin private conversation':phase==='practice'?'Check practice period':'Return to session'}</button>}
    {phase==='opening'&&<p role="status">Opening private conversation…</p>}
    {phase==='reauth'&&<a href="/sign-in">Sign in</a>}
    {active&&<>
      <div className={styles.stage}>
        <div className={styles.indicator} data-speaking={frame.speaking?'true':'false'} aria-hidden="true"/>
        <p role="status" className={styles.status}>{status}</p>
        <p className={styles.paragraph} aria-label="Current guide paragraph" aria-live="polite">{frame.text}</p>
      </div>
      {runtime.current?.mic?<>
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
        <textarea id="agent-x-voice-reply" rows={2} maxLength={12000} value={message} onChange={e=>setMessage(e.target.value)} disabled={phase==='stopping'||audioState!=='idle'}/>
        <div className={styles.actions}>
          <button type="submit" disabled={!message.trim()||phase==='stopping'||audioState!=='idle'||(working&&!stopCommand(message))}>Send</button>
          <button type="button" disabled={phase!=='working'} onClick={()=>void hold()}>Hold on / Pause</button>
          {phase==='paused'&&<button type="button" disabled={audioState!=='idle'} onClick={resume}>Resume remaining passage</button>}
          <button type="button" onClick={end}>End conversation</button>
        </div>
      </form>
    </>}
  </section>;
}
