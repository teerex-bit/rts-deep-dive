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
  dispose:vi.fn(),
 } satisfies PrivateVoiceSocket;
 const playback={playTurn:vi.fn(async (_id:string)=>({kind:'delivered'})),interrupt:vi.fn(async()=>({kind:'interrupted'}))};
 const makeSocket=vi.fn((options:{onDisconnect:()=>void})=>{disconnect=options.onDisconnect;return socket;});
 const makePlayback:typeof createBrowserVoicePlayback=options=>{frame=options.onFrame??(()=>{});return playback;};
 return {socket,playback,makeSocket,makePlayback,frame:(f:{text:string;speaking:boolean})=>frame(f),disconnect:()=>disconnect()};
}
function open(f:ReturnType<typeof fixture>){render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback}/>);fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));}
describe('private single paragraph voice screen',()=>{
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

describe('private voice elapsed session clock',()=>{
  let now:number;
  function clock(){
    now=10000;
    vi.useFakeTimers({toFake:['setInterval','clearInterval']});
    vi.spyOn(performance,'now').mockImplementation(()=>now);
  }
  function advance(ms:number){
    now+=ms;
    // Only one scheduled callback runs, even if many seconds elapsed.
    act(()=>vi.advanceTimersByTime(250));
  }
  function timer(){return screen.getByRole('timer',{name:'Elapsed session time'});}
  afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});
  it('starts at zero before opening completes, then counts through responding, speaking, listening and pause without counting callbacks',async()=>{
    clock();
    const f=fixture();
    let opened!:()=>void, finishBegin!:(r:{kind:string;turnId:string})=>void, finishPlayback!:(r:{kind:string})=>void, finishReply!:(r:{kind:string;turnId:string})=>void;
    f.socket.open.mockImplementationOnce(()=>new Promise(resolve=>{opened=()=>resolve({kind:'ready',mode:'begin',sessionKey:'introduction'});}));
    f.socket.begin.mockImplementationOnce(()=>new Promise(resolve=>finishBegin=resolve));
    f.playback.playTurn.mockImplementationOnce(()=>new Promise(resolve=>finishPlayback=resolve));
    f.socket.submit.mockImplementationOnce(()=>new Promise(resolve=>finishReply=resolve));
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback}/>);
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));
    expect(timer()).toHaveTextContent('00:00');
    expect(timer()).toHaveAttribute('aria-live','off');
    expect(screen.getByText('Opening private conversation…')).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(1);
    advance(30000);expect(timer()).toHaveTextContent('00:30');
    await act(async()=>opened());
    expect(screen.getByText('Guide responding…')).toBeInTheDocument();
    advance(2500);expect(timer()).toHaveTextContent('00:32');
    await act(async()=>finishBegin({kind:'ready',turnId:'opening'}));
    act(()=>f.frame({text:'Synthetic paragraph',speaking:true}));
    expect(screen.getByText('Guide speaking')).toBeInTheDocument();
    advance(3500);expect(timer()).toHaveTextContent('00:36');
    act(()=>f.frame({text:'Synthetic paragraph',speaking:false}));
    await act(async()=>finishPlayback({kind:'delivered'}));
    expect(screen.getByText('Your turn')).toBeInTheDocument();
    advance(24000);expect(timer()).toHaveTextContent('01:00');
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'Synthetic reply'}});
    fireEvent.click(screen.getByRole('button',{name:'Send'}));
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Hold on / Pause'}));});
    await act(async()=>finishReply({kind:'ready',turnId:'reply'}));
    expect(screen.getByText('Paused')).toBeInTheDocument();
    advance(3541000);expect(timer()).toHaveTextContent('01:00:01');
    expect(vi.getTimerCount()).toBe(1);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Resume remaining passage'}));});
    expect(screen.getByText('Your turn')).toBeInTheDocument();
    // Freeze at the actual end, not at the previous interval sample.
    now+=2500;
    fireEvent.click(screen.getByRole('button',{name:'End conversation'}));
    expect(timer()).toHaveTextContent('01:00:03');
    expect(vi.getTimerCount()).toBe(0);
    advance(10000);expect(timer()).toHaveTextContent('01:00:03');
    fireEvent.click(screen.getByRole('button',{name:'Return to session'}));
    expect(timer()).toHaveTextContent('00:00');
    expect(vi.getTimerCount()).toBe(1);
    await act(async()=>{});
    advance(1000);expect(timer()).toHaveTextContent('00:01');
    act(()=>f.disconnect());
    expect(vi.getTimerCount()).toBe(0);
    advance(10000);expect(timer()).toHaveTextContent('00:01');
  });
  it('freezes even when socket construction fails before a runtime exists, and restarts on the hands-free button',()=>{
    clock();
    const f=fixture();
    f.makeSocket.mockImplementationOnce(()=>{now+=3200;throw new Error('synthetic setup failure');});
    render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback} handsFree/>);
    fireEvent.click(screen.getByRole('button',{name:'Begin hands-free conversation'}));
    expect(timer()).toHaveTextContent('00:03');
    expect(vi.getTimerCount()).toBe(0);
    advance(10000);expect(timer()).toHaveTextContent('00:03');
    f.socket.open.mockImplementationOnce(()=>new Promise(()=>{}));
    fireEvent.click(screen.getByRole('button',{name:'Return hands-free'}));
    expect(timer()).toHaveTextContent('00:00');
    advance(1500);expect(timer()).toHaveTextContent('00:01');
    expect(vi.getTimerCount()).toBe(1);
  });
  it('freezes on a terminal opening failure and clears the interval on unmount during opening',async()=>{
    clock();
    const f=fixture();
    let rejectOpen!:()=>void;
    f.socket.open.mockImplementationOnce(()=>new Promise((_resolve,reject)=>{rejectOpen=()=>reject(new Error('synthetic failure'));}));
    f.socket.open.mockImplementationOnce(()=>new Promise(()=>{}));
    const view=render(<AgentXVoiceScreen makeSocket={f.makeSocket} makePlayback={f.makePlayback}/>);
    fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));
    advance(6000);expect(timer()).toHaveTextContent('00:06');
    now+=1800;
    await act(async()=>rejectOpen());
    expect(timer()).toHaveTextContent('00:07');
    expect(vi.getTimerCount()).toBe(0);
    advance(10000);expect(timer()).toHaveTextContent('00:07');
    fireEvent.click(screen.getByRole('button',{name:'Return to session'}));
    expect(timer()).toHaveTextContent('00:00');
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(f.socket.dispose).toHaveBeenCalledTimes(2);
  });
});
