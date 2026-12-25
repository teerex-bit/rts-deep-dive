import { describe, expect, it } from 'vitest';
import { privateStoneDestination, privatePilotReturnDestination } from '../../../server/auth/private-pilot-destination';

const privateEnv = {
  VERCEL_ENV: 'preview',
  RTS_AGENT_X_PRIVATE_PILOT_ENABLED: '1',
  RTS_AGENT_X_GPT_LIVE_ENABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: 'https://lceftebcoodtjvswxmfs.supabase.co',
};
describe('private pilot landing destination', () => {
  it('selects Stone for the isolated enabled preview', () => {
    expect(privateStoneDestination(privateEnv)).toBe('/sai/stone');
  });
  it.each([
    { VERCEL_ENV: 'production' }, { RTS_AGENT_X_PRIVATE_PILOT_ENABLED: '0' },
    { RTS_AGENT_X_GPT_LIVE_ENABLED: '0' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://zxikzybpodxecgpkncix.supabase.co' },
  ])('does not redirect other environments: %o', overrides => {
    expect(privateStoneDestination({...privateEnv,...overrides})).toBeNull();
  });
});


describe('private pilot authenticated return path', () => {
  const origin='https://private.example';
  const nativeEnv={...privateEnv,RTS_AGENT_X_NATIVE_LIVE_ENABLED:'1',RTS_AGENT_X_PRIVATE_ORIGIN:origin};
  it('returns to explicitly requested native Live from the canonical private origin',()=>{
    expect(privatePilotReturnDestination('/sai/native-live',origin,nativeEnv)).toBe('/sai/native-live');
  });
  it('rejects native Live on wrong origin or when disabled, and does not alter production',()=>{
    expect(privatePilotReturnDestination('/sai/native-live','https://wrong.example',nativeEnv)).toBe('/sai/stone');
    expect(privatePilotReturnDestination('/sai/native-live',origin,{...nativeEnv,RTS_AGENT_X_NATIVE_LIVE_ENABLED:'0'})).toBe('/sai/stone');
    expect(privatePilotReturnDestination('/sai/native-live',origin,{...nativeEnv,VERCEL_ENV:'production'})).toBeNull();
  });
  it('returns the canonical guided participant to formation while preserving the review route',()=>{
    const guided={...nativeEnv,VERCEL_GIT_COMMIT_REF:'work/sai-buffer-probe-20261224'};
    for(const path of ['/sai/formation','/dashboard',null])expect(privatePilotReturnDestination(path,origin,guided)).toBe('/sai/formation');
    expect(privatePilotReturnDestination('/sai/native-live-buffer-probe?lesson=awaken',origin,guided)).toBe('/sai/native-live-buffer-probe?lesson=awaken');
    expect(privatePilotReturnDestination('/sai/formation','https://wrong.example',guided)).toBe('/sai/stone');
  });
  it('keeps legacy destinations and rejects unrelated or external paths',()=>{
    for(const path of ['/sai','/sai/live','/sai/stone'])expect(privatePilotReturnDestination(path,origin,nativeEnv)).toBe(path);
    for(const path of [null,'//evil.example','/dashboard','/sai/native-live?next=evil'])expect(privatePilotReturnDestination(path,origin,nativeEnv)).toBe('/sai/stone');
  });
});
