import { describe,expect,it } from 'vitest';
import { agentXSessions,sessionReturn } from '../../domain/agent-x-sessions';
describe('Agent X marked sessions',()=>{
 it('does not resume inside a session',()=>{
  expect(sessionReturn('become-second','paused')).toMatchObject({kind:'welcome-back-and-restart',session:{key:'become-second',start:'BECOME5 / 8'}});
  expect(sessionReturn('awaken','active')).toMatchObject({kind:'welcome-back-and-restart',session:{key:'awaken',start:null}});
 });
 it('preserves the authored practice boundary and next session',()=>{
  expect(sessionReturn('awaken','completed')).toMatchObject({kind:'completed',next:{key:'see-yourself'},practiceAfter:'24h'});
  expect(sessionReturn('see-god','completed')).toMatchObject({kind:'completed',next:{key:'become-first'},practiceAfter:'24h'});
  expect(sessionReturn('become-first','completed')).toMatchObject({next:{key:'become-second'},practiceAfter:'24h'});
  expect(sessionReturn('join','completed')).toMatchObject({next:null});
 });
 it('keeps distinct visual labels separate from session identity',()=>{
  const codes: string[]=agentXSessions.flatMap(s=>[...s.labels]);
  expect(new Set(codes).size).toBe(codes.length);
  expect(agentXSessions.filter(s=>s.source==='become')).toHaveLength(2);
 });
});
