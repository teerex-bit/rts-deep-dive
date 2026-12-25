import {describe,expect,it} from 'vitest';
import {addPracticeSkip,hasPracticeSkip,privatePracticeSkipsEnabled} from '../../server/services/agent-x-practice-skip-token';
const secret='fixture-secret';
const binding={actorId:'actor-a',sessionKey:'awaken',scriptVersion:'v1',revision:2,unlockAt:'2026-12-22T15:00:00.000Z'};
describe('private practice test override',()=>{
 it('binds each override to the exact actor, completed session, version, revision and unlock time',()=>{
  const token=addPracticeSkip(undefined,secret,binding);
  expect(hasPracticeSkip(token,secret,binding)).toBe(true);
  for(const change of [{actorId:'actor-b'},{sessionKey:'see-god'},{scriptVersion:'v2'},{revision:3},{unlockAt:'2026-12-22T15:01:00.000Z'}])expect(hasPracticeSkip(token,secret,{...binding,...change})).toBe(false);
  expect(hasPracticeSkip(token,'wrong-secret',binding)).toBe(false);
  expect(hasPracticeSkip(token+'bad',secret,binding)).toBe(false);
  expect(hasPracticeSkip(undefined,secret,binding)).toBe(false);
 });
 it('retains previously permitted gaps without unlocking later gaps',()=>{
  const token=addPracticeSkip(addPracticeSkip(undefined,secret,binding),secret,{...binding,sessionKey:'see-yourself'});
  expect(hasPracticeSkip(token,secret,binding)).toBe(true);
  expect(hasPracticeSkip(token,secret,{...binding,sessionKey:'see-yourself'})).toBe(true);
  expect(hasPracticeSkip(token,secret,{...binding,sessionKey:'see-god'})).toBe(false);
 });
 it('is enabled only for the existing isolated preview, not production or other branches',()=>{
  const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'work/sai-buffer-probe-20261224',RTS_AGENT_X_PRIVATE_PILOT_ENABLED:'1',RTS_AGENT_X_NATIVE_LIVE_ENABLED:'1'};
  expect(privatePracticeSkipsEnabled(env)).toBe(true);
  for(const change of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{RTS_AGENT_X_PRIVATE_PILOT_ENABLED:'0'},{RTS_AGENT_X_NATIVE_LIVE_ENABLED:'0'}])expect(privatePracticeSkipsEnabled({...env,...change})).toBe(false);
 });
});
