import { afterEach,describe,expect,it,vi } from 'vitest';
import { AUTH_SESSION_COOKIE } from '../../server/auth/server-client';
import { createPrivateVoiceRuntimeHandler } from '../../server/services/agent-x-private-voice-runtime';
import { createPrivateVoiceUpgradeHandler } from '../../server/services/agent-x-voice-upgrade';
import { startAgentXPilot } from '../../server/services/agent-x-pilot-entry';
vi.mock('../../server/services/agent-x-voice-upgrade',()=>({createPrivateVoiceUpgradeHandler:vi.fn(()=>async()=>new Response(null,{status:200}))}));
vi.mock('../../server/services/agent-x-pilot-entry',()=>({startAgentXPilot:vi.fn(async()=>({kind:'unavailable'}))}));
const actor='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const origin='https://private.example.test';
const config={
 enabled:true,deployment:'preview',trustedOrigin:origin,roster:[actor],model:'fixture-model',maxOutputTokens:500,
 database:{query:vi.fn()} as unknown as Parameters<typeof createPrivateVoiceRuntimeHandler>[0]['database'],
 guideBudget:{reserve:vi.fn(async()=>null)},voiceBudget:{reserve:vi.fn(async()=>null)},
 renderer:{render:vi.fn(async()=>({kind:'provider_error' as const}))},
};
const request=()=>new Request(origin+'/api/agent-x/private/voice');
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('private runtime composition',()=>{
 it('fails before reading credentials or source on invalid runtime, preview or roster',async()=>{
   const readCookies=vi.fn(async()=>({get:()=>undefined}));
   for(const invalid of [{...config,enabled:false},{...config,deployment:'production'},{...config,roster:[]},{...config,trustedOrigin:'http://private.example.test'}]){
     expect((await createPrivateVoiceRuntimeHandler(invalid,readCookies)(request())).status).toBe(404);
   }
   expect(readCookies).not.toHaveBeenCalled();
   expect(startAgentXPilot).not.toHaveBeenCalled();
   expect(createPrivateVoiceUpgradeHandler).not.toHaveBeenCalled();
 });
 it('captures the verified actor credential once and revalidates the same token for later actions',async()=>{
   vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','http://127.0.0.1:54321');
   vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','synthetic-fixture');
   let value=JSON.stringify({access_token:'original',refresh_token:'unused',expires_in:3600,user:{id:actor,email:null}});
   const get=vi.fn((name:string)=>name===AUTH_SESSION_COOKIE?{value}:undefined);
   let identity=actor;
   const fetchMock=vi.fn(async()=>Response.json({id:identity,email:null}));
   vi.stubGlobal('fetch',fetchMock);
   expect((await createPrivateVoiceRuntimeHandler(config,async()=>({get}))(request())).status).toBe(200);
   const deps=vi.mocked(createPrivateVoiceUpgradeHandler).mock.calls[0][0];
   expect(startAgentXPilot).not.toHaveBeenCalled();
   value=JSON.stringify({access_token:'changed',refresh_token:'unused',expires_in:3600,user:{id:other,email:null}});
   expect(await deps.authorizeActor()).toBe(actor);
   expect(await deps.authorizeActor()).toBe(actor);
   expect(get).toHaveBeenCalledOnce();
   expect(fetchMock).toHaveBeenCalledTimes(2);
   expect(fetchMock.mock.calls).toHaveLength(2);
   expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:54321/auth/v1/user',expect.objectContaining({headers:expect.objectContaining({Authorization:'Bearer original'})}));
   await deps.start();
   expect(startAgentXPilot).toHaveBeenCalledWith(true,expect.objectContaining({actorClient:expect.any(Object),database:config.database,budget:config.guideBudget,model:'fixture-model',deployment:'preview'}));
   identity=other;
   expect(await deps.authorizeActor()).toBeNull();
   expect(await deps.start()).toEqual({kind:'authentication_required'});
   expect(startAgentXPilot).toHaveBeenCalledOnce();
 });
});
