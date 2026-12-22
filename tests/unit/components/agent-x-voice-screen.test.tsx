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
