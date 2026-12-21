import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { AgentXConversation } from '../../../components/agent-x/AgentXConversation';
import type { BeginResult,ParticipantTransport } from '../../../components/agent-x/conversation-state';
afterEach(cleanup);
const handle='00000000-0000-4000-8000-000000000001';
function fixture(){
 const transport={
  open:vi.fn(async (_consent:true)=>({kind:'ready' as const,handle,mode:'begin' as const,sessionKey:'introduction' as const})),
  begin:vi.fn(async (_handle:string):Promise<BeginResult>=>({kind:'success',text:'Welcome to the formation journey'})),
  send:vi.fn(async (_handle:string,_message:string)=>({kind:'success' as const,text:'Guide’s reply'})),
  pause:vi.fn(async (_handle:string)=>({kind:'paused' as const})),
 } satisfies ParticipantTransport;
 return transport;
}
describe('Agent X participant screen',()=>{
 it('consents, then guide leads before participant sends a message',async()=>{
  const t=fixture();let resolve!:(result:BeginResult)=>void;t.begin.mockImplementationOnce(()=>new Promise(r=>resolve=r));
  render(<AgentXConversation transport={t}/>);
  expect(t.open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));
  await waitFor(()=>expect(t.begin).toHaveBeenCalledOnce());
  expect(t.open).toHaveBeenCalledWith(true);expect(t.begin).toHaveBeenCalledWith(handle);expect(t.send).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox')).toBeDisabled();
  resolve({kind:'success',text:'Welcome to the formation journey'});
  expect(await screen.findByText('Welcome to the formation journey')).toBeInTheDocument();
  await waitFor(()=>expect(screen.getByRole('textbox')).toBeEnabled());
 });
 it('shows only confirmed response and clears memory on confirmed pause',async()=>{
  const t=fixture();render(<AgentXConversation transport={t}/>);
  fireEvent.click(screen.getByRole('button',{name:'Begin private conversation'}));
  await screen.findByText('Welcome to the formation journey');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'My private message'}});
  fireEvent.click(screen.getByRole('button',{name:'Send'}));
  expect(await screen.findByText('Guide’s reply')).toBeInTheDocument();
  expect(screen.getByText('My private message')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Pause session'}));
  expect(await screen.findByText(/Your session was paused/)).toBeInTheDocument();
  expect(screen.queryByText('My private message')).not.toBeInTheDocument();
 });
});
