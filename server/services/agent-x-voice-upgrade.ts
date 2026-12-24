import { randomUUID } from 'node:crypto';
import { traceVoiceConnection } from './agent-x-voice/demo-trace.mjs';
import { upgradeWebSocket } from '@vercel/functions';
import { authorizeVoiceUpgrade, attachPrivateVoiceSocket } from './agent-x-voice/private-voice-host.mjs';
import { createAgentXVoiceConnection } from './agent-x-voice-connection';

type ConnectionDependencies=Parameters<typeof createAgentXVoiceConnection>[0];
type HostDependencies=ConnectionDependencies & { trustedOrigin:string; roster:readonly string[] };
const failure=(status:number)=>new Response(null,{status,headers:{'cache-control':'no-store'}});

// Route factory; mount only with a real private runtime (verified actor,
// approved source snapshots, durable spending authority and vetted renderer).
// All authorization occurs before the upgrade, and every engine action
// independently rechecks the same actor and roster.
export function createPrivateVoiceUpgradeHandler(deps:HostDependencies){
  return async (request:Request)=>{
    const gate=await authorizeVoiceUpgrade(request,deps);
    if(gate.kind!=='ready')return failure(gate.kind==='disabled'?404:gate.kind==='invalid_upgrade'?400:gate.kind==='forbidden'?403:401);
    const authorizeActor=async()=>{
      const actor=await deps.authorizeActor();
      return actor===gate.actorId&&deps.roster.includes(actor)?actor:null;
    };
    return upgradeWebSocket(ws=>{
      const connection=createAgentXVoiceConnection({...deps,authorizeActor});
      attachPrivateVoiceSocket(ws,new URL(request.url).searchParams.get('demo')==='1'?traceVoiceConnection(connection,{id:randomUUID()}):connection);
    },{maxPayload:80000});
  };
}

