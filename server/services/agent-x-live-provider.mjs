import WebSocket from 'ws';
// Trusted server-only primary Live transport.
export function connectLiveProvider(apiKey){
  return new WebSocket('wss://api.openai.com/v1/live/sessions',{
    headers:{Authorization:'Bearer '+apiKey},handshakeTimeout:10000,maxPayload:1024*1024,perMessageDeflate:false
  });
}
