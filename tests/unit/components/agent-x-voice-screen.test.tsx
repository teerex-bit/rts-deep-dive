import type { createPrivateHandsFree } from '../../../components/agent-x/private-handsfree.mjs';
import { cleanup,fireEvent,render,screen,waitFor,act } from '@testing-library/react';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { AgentXVoiceScreen } from '../../../components/agent-x/AgentXVoiceScreen';
import type { PrivateVoiceSocket } from '../../../components/agent-x/private-voice-socket.mjs';
import type { createBrowserVoicePlayback } from '../../../components/agent-x/voice-playback.mjs';
afterEach(cleanup);
function fixture(){
 let disconnect=()=>{};
 let frame:(f:{text:string;speaking:boolean})=>void=()=>{};
 const socket={
  open:vi.fn(async (_consent:boolean)=>({kind:'ready',mode:'begin' as const,sessionKey:'introduction' as const})),
  begin:vi.fn(async()=>({kind:'ready',turnId:'opening'})),
  submit:vi.fn(async (_text:string)=>({kind:'ready',turnId:'reply'})),
  resume:vi.fn(async()=>({kind:'ready',turnId:'suffix'})),
  render:vi.fn(async()=>({kind:'unavailable'})),
  acknowledge:vi.fn(async()=>({kind:'acknowledged'})),
  interrupt:vi.fn(async()=>({kind:'interrupted'})),
  close:vi.fn(async()=>({kind:'closed'})),
  complete:vi.fn(async()=>({kind:'session_completed'})),
  dispose:vi.fn(),
 } satisfies PrivateVoiceSocket;
 const playback={playTurn:vi.fn(async (_id:string):Promise<{kind:string;completionReady?:boolean}>=>({kind:'delivered'})),interrupt:vi.fn(async()=>({kind:'interrupted'}))};
 const makeSocket=vi.fn((options:{onDisconnect:()=>void})=>{disconnect=options.onDisconnect;return socket;});
 const makePlayback:typeof createBrowserVoicePlayback=options=>{frame=options.onFrame??(()=>{});return playback;};
 return {socket,playback,makeSocket,makePlayback,frame:(f:{text:string;speaking:boolean})=>frame(f),disconnect:()=>disconnect()};
}
function open(f:ReturnType<typeof fixture>){render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback}/>);fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));}
describe('private single paragraph voice screen',()=>{
 it('offers explicit completion only after delivered ending and confirms only the saved response',async()=>{
  const f=fixture();f.playback.playTurn.mockResolvedValueOnce({kind:'delivered',completionReady:true});
  open(f);
  const button=await screen.findByRole('button',{name:'Complete session'});
  expect(f.socket.complete).not.toHaveBeenCalled();
  fireEvent.click(button);
  await screen.findByText('Session completed and saved. Return when you are ready.');
  expect(f.socket.complete).toHaveBeenCalledOnce();
  expect(f.socket.dispose).toHaveBeenCalled();
 });
 it('opens only after consent, begins guide-first, and replaces the current paragraph without retaining a text log',async()=>{
  const f=fixture();render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback}/>);
  expect(f.makeSocket).not.toHaveBeenCalled();expect(screen.getByText(/human-authored and fixed/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));
  await waitFor(()=>expect(f.playback.playTurn).toHaveBeenCalledWith('opening'));
  expect(f.socket.open).toHaveBeenCalledWith(true);expect(f.socket.submit).not.toHaveBeenCalled();
  act(()=>f.frame({text:'First paragraph',speaking:true}));
  expect(screen.getByText('First paragraph')).toBeInTheDocument();
  act(()=>f.frame({text:'Second paragraph',speaking:true}));
  expect(screen.queryByText('First paragraph')).not.toBeInTheDocument();
  expect(screen.getByText('Second paragraph')).toBeInTheDocument();
  expect(screen.queryByRole('log')).not.toBeInTheDocument();
 });
 it('interrupts during generation and ignores a late ready reply, then resumes by exact server suffix',async()=>{
  const f=fixture();let resolve!:(r:{kind:string;turnId:string})=>void;
  f.socket.begin.mockImplementationOnce(()=>new Promise(r=>resolve=r));
  open(f);await waitFor(()=>expect(f.socket.begin).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button',{name:'Hold on / Pause'}));
  await waitFor(()=>expect(f.playback.interrupt).toHaveBeenCalledOnce());
  expect(screen.queryByRole('button',{name:'Resume remaining passage'})).not.toBeInTheDocument();
  await act(async()=>resolve({kind:'ready',turnId:'opening'}));
  const resume=await screen.findByRole('button',{name:'Resume remaining passage'});
  expect(f.playback.playTurn).not.toHaveBeenCalled();
  fireEvent.click(resume);await waitFor(()=>expect(f.playback.playTurn).toHaveBeenCalledWith('suffix'));
  expect(f.socket.resume).toHaveBeenCalledOnce();expect(f.socket.submit).not.toHaveBeenCalled();
 });
 it('clears private text and stops playback on disconnect, without reconnecting',async()=>{
  const f=fixture();open(f);await screen.findByText('Your turn');
  act(()=>f.frame({text:'Private paragraph',speaking:true}));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Private draft'}});
  act(()=>f.disconnect());
  expect(screen.queryByText('Private paragraph')).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(f.playback.interrupt).toHaveBeenCalledOnce();expect(f.socket.dispose).toHaveBeenCalledOnce();
  expect(f.makeSocket).toHaveBeenCalledOnce();
  expect(screen.getByRole('button',{name:'Return to session'})).toBeInTheDocument();
 });
});

describe('explicit private microphone adapter',()=>{
  function microphone(){
    const audio=new Blob(['recorded speech'],{type:'audio/webm'});
    const mic={
      start:vi.fn(async()=>({kind:'audio' as const,audio})),
      finish:vi.fn(()=>true),cancel:vi.fn(),dispose:vi.fn(),
      state:vi.fn(()=> 'idle' as const)
    };
    return {audio,mic};
  }
  it('never captures until the participant opts in, then submits recognized speech through the existing guide connection',async()=>{
    const f=fixture(),{mic,audio}=microphone();
    const transcribe=vi.fn(async (_audio:Blob,_signal:AbortSignal)=>'My spoken question');
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback} makeMicrophone={()=>mic} transcribe={transcribe}/>);
    expect(mic.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));
    await screen.findByText('Your turn');
    expect(mic.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Speak reply'}));
    await waitFor(()=>expect(f.socket.submit).toHaveBeenCalledWith('My spoken question'));
    expect(transcribe).toHaveBeenCalledWith(audio,expect.any(AbortSignal));
    expect(f.socket.submit).toHaveBeenCalledOnce();
  });
  it('aborts recognition on cancellation and suppresses late speech even when the adapter ignores abort',async()=>{
    const f=fixture(),{mic}=microphone();
    let resolve!:(text:string)=>void;
    const transcribe=vi.fn((_audio:Blob,_signal:AbortSignal)=>new Promise<string>(r=>resolve=r));
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback} makeMicrophone={()=>mic} transcribe={transcribe}/>);
    fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));await screen.findByText('Your turn');
    fireEvent.click(screen.getByRole('button',{name:'Speak reply'}));await screen.findByText('Recognizing your reply…');
    const signal=transcribe.mock.calls[0]![1];
    fireEvent.click(screen.getByRole('button',{name:'Cancel recording'}));
    expect(signal.aborted).toBe(true);expect(mic.cancel).toHaveBeenCalledOnce();
    await act(async()=>resolve('Do not send this'));
    expect(f.socket.submit).not.toHaveBeenCalled();
    expect(screen.getByRole('button',{name:'Speak reply'})).toBeInTheDocument();
    act(()=>f.disconnect());expect(mic.dispose).toHaveBeenCalledOnce();
  });
  it('leaves microphone access unavailable without a configured transcription adapter',async()=>{
    const f=fixture(),{mic}=microphone(),makeMicrophone=vi.fn(()=>mic);
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback} makeMicrophone={makeMicrophone}/>);
    fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));await screen.findByText('Your turn');
    expect(makeMicrophone).not.toHaveBeenCalled();
    expect(screen.queryByRole('button',{name:'Speak reply'})).not.toBeInTheDocument();
  });
});


describe('private Stone hands-free input',()=>{
  function listening(){
    let handlers!:Parameters<typeof createPrivateHandsFree>[0];
    const mic={start:vi.fn(async()=>true),enable:vi.fn(),dispose:vi.fn()};
    const makeHandsFree=vi.fn((options:typeof handlers)=>{handlers=options;return mic;});
    return {mic,makeHandsFree,speechStart:()=>handlers.onStart(),speechEnd:(audio:Blob)=>handlers.onAudio(audio)};
  }
  it('stops playback on the onset, waits for interrupted SAI work, and sends one recognized utterance only to the existing guide',async()=>{
    const f=fixture(),h=listening();
    let finishOpening!:(r:{kind:string;turnId:string})=>void;
    f.socket.begin.mockImplementationOnce(()=>new Promise(r=>finishOpening=r));
    const transcribe=vi.fn(async (_audio:Blob,_signal:AbortSignal)=>'What does that mean?');
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback} handsFree makeHandsFree={h.makeHandsFree} transcribe={transcribe}/>);
    expect(h.mic.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Begin hands-free conversation'}));
    await waitFor(()=>expect(f.socket.begin).toHaveBeenCalledOnce());
    act(()=>{expect(h.speechStart()).toBe(true);});
    await waitFor(()=>expect(f.playback.interrupt).toHaveBeenCalledOnce());
    expect(transcribe).not.toHaveBeenCalled();
    const audio=new Blob(['bounded speech'],{type:'audio/wav'});
    await act(async()=>h.speechEnd(audio));
    expect(transcribe).toHaveBeenCalledWith(audio,expect.any(AbortSignal));
    expect(f.socket.submit).not.toHaveBeenCalled();
    await act(async()=>finishOpening({kind:'ready',turnId:'opening'}));
    await waitFor(()=>expect(f.socket.submit).toHaveBeenCalledWith('What does that mean?'));
    expect(f.socket.submit).toHaveBeenCalledOnce();
    expect(f.playback.playTurn).not.toHaveBeenCalledWith('opening');
    await waitFor(()=>expect(f.playback.playTurn).toHaveBeenCalledWith('reply'));
    act(()=>f.disconnect());expect(h.mic.dispose).toHaveBeenCalledOnce();
  });
  it('aborts transcription and discards late results on disconnect',async()=>{
    const f=fixture(),h=listening();
    let recognized!:(text:string)=>void;
    const transcribe=vi.fn((_audio:Blob,_signal:AbortSignal)=>new Promise<string>(r=>recognized=r));
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback} handsFree makeHandsFree={h.makeHandsFree} transcribe={transcribe}/>);
    fireEvent.click(screen.getByRole('button',{name:'Begin hands-free conversation'}));await screen.findByText('Your turn');
    act(()=>{expect(h.speechStart()).toBe(true);h.speechEnd(new Blob(['audio'],{type:'audio/wav'}));});
    await waitFor(()=>expect(transcribe).toHaveBeenCalledOnce());
    const signal=transcribe.mock.calls[0]![1];
    act(()=>f.disconnect());expect(signal.aborted).toBe(true);
    await act(async()=>recognized('Discard this'));
    expect(f.socket.submit).not.toHaveBeenCalled();
  });
});
