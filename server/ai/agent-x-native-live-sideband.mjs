// Server-only: keep a same-session control socket open for the short private
// WebRTC proof. This is a best-effort cutoff, NOT a provider lifetime guarantee.
// The caller must reserve a reviewed worst-case charge independently.
export async function armNativeLiveSideband(sessionId,{
 connect,hold,report=()=>{},knowledgeFactory,deadlineMs=60000,setTimer=setTimeout,clearTimer=clearTimeout
}={}){
 if(typeof sessionId!=='string'||!sessionId||sessionId.length>256||
   typeof connect!=='function'||typeof hold!=='function'||
   !Number.isSafeInteger(deadlineMs)||deadlineMs<1000||deadlineMs>60000)return false;
 let knowledgeHandler;
 let socket,connectTimer,deadline,drain,done=false,opened=false;
 let resolveReady,resolveFinal;
 const ready=new Promise(resolve=>{resolveReady=resolve});
 const final=new Promise(resolve=>{resolveFinal=resolve});
 const finish=outcome=>{
   if(done)return;done=true;
   clearTimer(connectTimer);clearTimer(deadline);clearTimer(drain);
   try{socket?.terminate()}catch{}
   try{report(outcome)}catch{}
   resolveReady(false);resolveFinal(outcome);
 };
 const close=()=>{
   if(done)return;
   try{
     drain=setTimer(()=>finish({kind:'unconfirmed'}),15000);
     socket.send(JSON.stringify({type:'session.close'}));
   }catch{finish({kind:'unconfirmed'})}
 };
 try{
   // Register the lifetime before opening the socket, so a response can never
   // knowingly be released without the server's lifecycle hook.
   hold(final);
   socket=connect(sessionId);
   if(typeof knowledgeFactory==='function')knowledgeHandler=knowledgeFactory(event=>{if(!done&&opened)socket.send(JSON.stringify(event))});
   connectTimer=setTimer(()=>finish({kind:'unconfirmed'}),10000);
   socket.on('open',()=>{
     if(done||opened)return;opened=true;clearTimer(connectTimer);
     deadline=setTimer(close,deadlineMs);resolveReady(true);
   });
   socket.on('message',(raw,binary)=>{
     // Ignore reflected audio and transcripts. Persist no participant content.
     if(done||binary)return;
     let e;try{e=JSON.parse(Buffer.from(raw).toString('utf8'))}catch{return}
     if(e.type==='session.closed'){
       const seconds=e.usage?.seconds;
       finish({kind:'closed',seconds:typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0?seconds:null});
     }else if(e.type==='error')finish({kind:'unconfirmed'});
     else if(knowledgeHandler)try{knowledgeHandler(e)}catch{close()}
   });
   socket.on('error',()=>finish({kind:'unconfirmed'}));
   socket.on('close',()=>finish({kind:'unconfirmed'}));
 }catch{finish({kind:'unconfirmed'})}
 return ready;
}

// Pass the repository's Node ws constructor; never expose the key or attach URL
// through the browser endpoint. Accept only an opaque path-safe session ID.
export function nativeLiveSidebandTransport(sessionId,apiKey,Socket){
 if(typeof sessionId!=='string'||!/^live_[A-Za-z0-9_-]{1,250}$/.test(sessionId)||
    typeof apiKey!=='string'||!apiKey||typeof Socket!=='function')throw Error('Invalid Live sideband configuration');
 return new Socket('wss://api.openai.com/v1/live/sessions/'+sessionId+'/attach',{
   headers:{Authorization:'Bearer '+apiKey},handshakeTimeout:10000,maxPayload:1024*1024,perMessageDeflate:false
 });
}
