import type WebSocket from 'ws';
export function postNativeLiveSession(apiKey:string,payload:unknown,request?:typeof fetch):Promise<Response>;
export function nativeLiveSourceTransport(apiKey:string,Socket:typeof WebSocket):WebSocket;
