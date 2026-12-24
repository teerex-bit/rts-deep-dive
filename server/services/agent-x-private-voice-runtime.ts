import { cookies } from 'next/headers';
import { AUTH_SESSION_COOKIE, createServerClient, type CookieSource } from '../auth/server-client';
import { requireActor } from '../auth/require-actor';
import { startAgentXPilot } from './agent-x-pilot-entry';
import { createPrivateVoiceUpgradeHandler } from './agent-x-voice-upgrade';
import type { VoiceDependencies } from './agent-x-voice/private-voice-session.mjs';

type EntryDependencies=Parameters<typeof startAgentXPilot>[1];
type Runtime=Omit<EntryDependencies,'actorClient'|'budget'|'enabled'|'deployment'> & {
  enabled:boolean;
  deployment:string|undefined;
  trustedOrigin:string;
  roster:readonly string[];
  guideBudget:EntryDependencies['budget'];
  voiceBudget:VoiceDependencies['budget'];
  renderer:VoiceDependencies['renderer'];
  maxClipBytes?:number;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const disabled=()=>new Response(null,{status:404,headers:{'cache-control':'no-store'}});
const unavailable=()=>new Response(null,{status:503,headers:{'cache-control':'no-store'}});

// Server composition for the private upgrade. Cookie snapshot is captured
// during the HTTP request, not through Next request context inside later
// WebSocket callbacks. The token itself is reverified by Supabase per action.
// Expired/revoked credentials require explicit sign-in; no token refresh or
// durable transcript is attempted inside the socket.
export function capturePrivateVoiceActorClient(source:CookieSource){
  const value=source.get(AUTH_SESSION_COOKIE)?.value;
  return createServerClient({get:name=>name===AUTH_SESSION_COOKIE&&typeof value==='string'?{value}:undefined});
}
function validRuntime(config:Runtime){
  if(config.enabled!==true||config.deployment!=='preview'||process.env.VERCEL_ENV==='production')return false;
  try{
    const origin=new URL(config.trustedOrigin);
    return origin.protocol==='https:'&&origin.origin===config.trustedOrigin&&
      Array.isArray(config.roster)&&config.roster.length>0&&config.roster.every(id=>typeof id==='string'&&uuid.test(id))&&
      typeof config.model==='string'&&config.model.trim().length>0&&
      Number.isSafeInteger(config.maxOutputTokens)&&config.maxOutputTokens>0&&config.maxOutputTokens<=16384&&
      typeof config.database?.query==='function'&&typeof config.guideBudget?.reserve==='function'&&
      typeof config.voiceBudget?.reserve==='function'&&typeof config.renderer?.render==='function';
  }catch{return false;}
}
// No fabricated roster, provider, or budget. The private deployment must
// provide the reviewed concrete runtime before this handler can be mounted.
export function createPrivateVoiceRuntimeHandler(config:Runtime,readCookies:()=>Promise<CookieSource>=cookies){
  return async(request:Request):Promise<Response>=>{
    if(!validRuntime(config))return disabled();
    let client:ReturnType<typeof capturePrivateVoiceActorClient>;
    try{client=capturePrivateVoiceActorClient(await readCookies());}
    catch{return unavailable();}
    const roster=Object.freeze([...config.roster]);
    const authorizeActor=async()=>{
      try{const actor=await requireActor(client);return roster.includes(actor.id)?actor.id:null;}
      catch{return null;}
    };
    const start=async()=>{
      // This executes only on the explicit consent/open event. Recheck the
      // same verified actor before reading the protected Vault snapshots.
      if(!await authorizeActor())return {kind:'authentication_required' as const};
      return startAgentXPilot(true,{
        database:config.database,repository:config.repository,actorClient:client,participantHistory:config.participantHistory,
        model:config.model,maxOutputTokens:config.maxOutputTokens,budget:config.guideBudget,
        provider:config.provider,enabled:true,deployment:'preview',preparedIntroduction:config.preparedIntroduction,
      });
    };
    return createPrivateVoiceUpgradeHandler({
      enabled:true,deployment:'preview',trustedOrigin:config.trustedOrigin,roster,
      authorizeActor,start,budget:config.voiceBudget,renderer:config.renderer,maxClipBytes:config.maxClipBytes,
    })(request);
  };
}
