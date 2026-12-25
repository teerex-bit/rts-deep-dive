import type {PrivatePilotConfig} from './agent-x-private-config';
export function walkthroughEmailAllowed(config:PrivatePilotConfig,email:string|null|undefined){
 const normalized=email?.trim().toLowerCase();
 return !!normalized&&(normalized===config.email||(process.env.RTS_AGENT_X_WALKTHROUGH_EMAILS??'').split(',').map(s=>s.trim().toLowerCase()).includes(normalized));
}
