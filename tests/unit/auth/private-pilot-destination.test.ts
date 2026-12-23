import { describe, expect, it } from 'vitest';
import { privateStoneDestination } from '../../../server/auth/private-pilot-destination';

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
