type Actor = ()=>Promise<string|null>;
export function authorizeVoiceUpgrade(request:Request,options:{
  enabled:boolean;deployment:string|undefined;trustedOrigin:string;roster:readonly string[];authorizeActor:Actor;
}):Promise<{kind:'ready';actorId:string}|{kind:'disabled'|'invalid_upgrade'|'forbidden'|'authentication_required'}>;
export interface PrivateSocket {
 readyState:number;bufferedAmount?:number;
 on(event:'message',handler:(data:unknown,isBinary?:boolean)=>void):unknown;
 on(event:'close'|'error',handler:()=>void):unknown;
 send(data:string):unknown;
 close(code?:number):unknown;
}
export function attachPrivateVoiceSocket(socket:PrivateSocket,connection:{
 receive(raw:string):Promise<Record<string,unknown>>;dispose():void;
}):()=>void;
