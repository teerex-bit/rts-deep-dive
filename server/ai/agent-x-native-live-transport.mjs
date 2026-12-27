// Server-only native Live transport. Callers retain authorization, budget,
// deadline and lifecycle control; this adapter holds the provider endpoints.
export function postNativeLiveSession(apiKey,payload,request=fetch){
 return request('https://api.openai.com/v1/live/sessions',{
  method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
  body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)
 });
}
export function nativeLiveSourceTransport(apiKey,Socket){
 return new Socket('wss://api.openai.com/v1/live/sessions',{
  headers:{Authorization:'Bearer '+apiKey},handshakeTimeout:10000,maxPayload:1024*1024,perMessageDeflate:false
 });
}
