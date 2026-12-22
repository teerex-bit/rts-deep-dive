// Private preview WebSocket boundary. No provider or credential is created here.
const MAX_FRAME=80000, MAX_RESPONSE=3000000, MAX_IN_FLIGHT=16;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Explicit preview-only flag, exact configured HTTPS origin and actor roster.
// Never derive the trusted origin from a request header.
export async function authorizeVoiceUpgrade(request,{enabled,deployment,trustedOrigin,roster,authorizeActor}){
  if(enabled!==true||deployment!=='preview')return {kind:'disabled'};
  try{
    const trusted=new URL(trustedOrigin);
    if(trusted.protocol!=='https:'||trusted.origin!==trustedOrigin||
       !Array.isArray(roster)||!roster.length||roster.some(id=>typeof id!=='string'||!uuid.test(id)))return {kind:'disabled'};
    if(request.method!=='GET'||request.headers.get('upgrade')?.toLowerCase()!=='websocket')return {kind:'invalid_upgrade'};
    if(new URL(request.url).origin!==trustedOrigin||request.headers.get('origin')!==trustedOrigin||
       request.headers.get('sec-fetch-site')==='cross-site')return {kind:'forbidden'};
    const actor=await authorizeActor();
    if(typeof actor!=='string'||!roster.includes(actor))return {kind:'authentication_required'};
    return {kind:'ready',actorId:actor};
  }catch{return {kind:'authentication_required'};}
}

// ws supplies a Buffer for text messages too; rely on the binary flag,
// decode UTF-8 strictly, and limit the bytes before parsing.
function decode(data,isBinary){
  if(isBinary)throw new Error('binary');
  if(typeof data==='string'){
    if(Buffer.byteLength(data)>MAX_FRAME)throw new Error('size');
    return data;
  }
  if(!(data instanceof Uint8Array)||data.byteLength>MAX_FRAME)throw new Error('frame');
  return new TextDecoder('utf-8',{fatal:true}).decode(data);
}

// One connection owns one engine. Do not serialize all messages: an interrupt
// must reach the engine during a pending generation/render. On loss dispose
// immediately; never retry an uncertain mutation or send to a closed socket.
export function attachPrivateVoiceSocket(socket,connection){
  let closed=false,inFlight=0;
  function finish(code){
    if(closed)return;
    closed=true;
    try{connection.dispose();}catch{}
    if(code!==undefined)try{socket.close(code);}catch{}
  }
  function send(reply){
    if(closed)return;
    try{
      const payload=JSON.stringify(reply);
      if(typeof payload!=='string'||Buffer.byteLength(payload)>MAX_RESPONSE||
          (socket.bufferedAmount??0)+Buffer.byteLength(payload)>MAX_RESPONSE){finish(1009);return;}
      if(socket.readyState!==1){finish();return;}
      socket.send(payload);
    }catch{finish(1011);}
  }
  socket.on('close',()=>finish());
  socket.on('error',()=>finish(1011));
  socket.on('message',(data,isBinary)=>{
    if(closed)return;
    let raw;
    try{raw=decode(data,isBinary);}catch{finish(1008);return;}
    if(inFlight>=MAX_IN_FLIGHT){finish(1008);return;}
    inFlight++;
    void (async()=>{
      try{send(await connection.receive(raw));}
      catch{finish(1011);}
      finally{inFlight--;}
    })();
  });
  return ()=>finish(1000);
}
