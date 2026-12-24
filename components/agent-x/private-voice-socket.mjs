// Browser-only transport for the connection-scoped private voice protocol.
// A dropped connection invalidates the live conversation. Never replay a
// possibly executed mutation or silently open a replacement session.
export function createPrivateVoiceSocket({
  origin=window.location.origin, candidate='baseline', connect=url=>new WebSocket(url),
  setTimer=(fn,ms)=>setTimeout(fn,ms), clearTimer=id=>clearTimeout(id),
  decode=base64=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),
  onDisconnect=()=>{}, demoTrace=false, timeoutMs=90000
}={}){
  if(candidate!=='baseline'&&candidate!=='stone')throw new Error('Unknown private voice candidate.');
  const endpoint=new URL(candidate==='stone'?'/api/agent-x/private/voice-stone':'/api/agent-x/private/voice',origin);
  if(endpoint.protocol!=='https:'||endpoint.origin!==origin)throw new Error('Private voice requires a secure same-origin connection.');
  endpoint.protocol='wss:';
  if(demoTrace===true)endpoint.searchParams.set('demo','1');
  let socket=null, dead=false, next=0, opening=null;
  const pending=new Map();
  const terminal=new Set(['authentication_required','accounting_error','restart_required','disabled','closed']);
  const fail=()=>({kind:'restart_required'});
  function invalidate(){
    if(dead)return;
    dead=true;
    if(opening){clearTimer(opening.timer);opening.resolve(false);opening=null;}
    for(const entry of pending.values()){clearTimer(entry.timer);entry.resolve(fail());}
    pending.clear();
    try{socket?.close();}catch{}
    try{onDisconnect();}catch{}
  }
  function receive(event){
    if(dead)return;
    let r;
    try{
      if(typeof event.data!=='string'||event.data.length>3000000)throw new Error();
      r=JSON.parse(event.data);
      if(!r||typeof r!=='object'||typeof r.id!=='string'||typeof r.kind!=='string')throw new Error();
      const entry=pending.get(r.id);
      if(!entry)throw new Error();
      let reply={kind:r.kind};
      if(r.kind==='ready'){
        if(entry.action==='open'){
          if(!['begin','welcome-back-and-restart'].includes(r.mode)||!['introduction','awaken','see-yourself','see-god','become-first','become-second','join'].includes(r.sessionKey))throw new Error();
          reply={...reply,mode:r.mode,sessionKey:r.sessionKey};
        }else{
          if(!['begin','resume','submit'].includes(entry.action)||typeof r.turnId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(r.turnId))throw new Error();
          reply={...reply,turnId:r.turnId};
        }
      }else if(r.kind==='audio'){
        if(entry.action!=='render'||r.turnId!==entry.turnId||r.index!==entry.index||typeof r.text!=='string'||!r.text.trim()||typeof r.base64!=='string')throw new Error();
        const bytes=decode(r.base64);
        if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>2000000)throw new Error();
        reply={...reply,turnId:r.turnId,index:r.index,text:r.text,bytes,...(typeof r.hasNext==='boolean'?{hasNext:r.hasNext}:{})};
      }else if(r.kind==='delivered'&&entry.action==='acknowledge'&&r.completionReady===true){
        reply={...reply,completionReady:true};
      }else if(r.kind==='session_completed'&&entry.action!=='complete'){throw new Error();
      }else if(r.kind==='practice_pending'){
        if(entry.action!=='open'||(r.unlockAt!==null&&(typeof r.unlockAt!=='string'||!Number.isFinite(Date.parse(r.unlockAt)))))throw new Error();
        reply={...reply,unlockAt:r.unlockAt};
      }
      pending.delete(r.id);clearTimer(entry.timer);entry.resolve(reply);
      if(terminal.has(r.kind))invalidate();
    }catch{invalidate();}
  }
  function connected(){
    if(dead)return Promise.resolve(false);
    if(socket?.readyState===1)return Promise.resolve(true);
    if(opening)return opening.promise;
    if(socket)return Promise.resolve(false);
    let resolve;
    const promise=new Promise(r=>{resolve=r;});
    opening={promise,resolve,timer:setTimer(invalidate,timeoutMs)};
    try{
      socket=connect(endpoint.href);
      socket.addEventListener('open',()=>{
        if(dead||!opening)return;
        const entry=opening;opening=null;clearTimer(entry.timer);entry.resolve(true);
      });
      socket.addEventListener('message',receive);
      socket.addEventListener('close',invalidate);
      socket.addEventListener('error',invalidate);
    }catch{invalidate();}
    return promise;
  }
  async function request(action,fields={}){
    if(!await connected()||dead||socket.readyState!==1)return fail();
    if(pending.size>=16){invalidate();return fail();}
    const id='voice-'+(++next);
    return new Promise(resolve=>{
      const entry={action,resolve,timer:setTimer(invalidate,timeoutMs),...fields};
      pending.set(id,entry);
      try{socket.send(JSON.stringify({id,action,...fields}));}catch{invalidate();}
    });
  }
  return {
    open:consent=>consent===true?request('open',{consent:true}):Promise.resolve({kind:'consent_required'}),
    begin:()=>request('begin'),
    submit:transcript=>typeof transcript==='string'&&transcript.trim()&&transcript.length<=12000?request('submit',{transcript}):Promise.resolve({kind:'invalid_message'}),
    resume:()=>request('resume'),
    render:({turnId,index})=>request('render',{turnId,index}),
    acknowledge:({turnId,index})=>request('acknowledge',{turnId,index}),
    interrupt:()=>request('interrupt'),
    close:()=>request('close'),
    complete:()=>request('complete'),
    dispose:invalidate
  };
}

