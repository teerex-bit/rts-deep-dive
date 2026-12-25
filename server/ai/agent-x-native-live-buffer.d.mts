export type BufferCommand={type:'session.instructions.append'|'session.thinking.append';content:string;delegation_id:string|null};
export function appendNativeLiveBuffer(sessionId:string,deps:{connect:(sessionId:string)=>unknown;commands:BufferCommand[];timeoutMs?:number;maxCommands?:number;stallMs?:number}):Promise<{acknowledged:number}>;

