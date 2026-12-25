// Isolated transport building block. Pass only server-authored, approved text.
// A short same-session attachment must acknowledge each append before releasing.
// This helper never starts/ends the primary audio session.
import {randomUUID} from 'node:crypto';
const ACK={
 'session.instructions.append':'session.instructions.appended',
 'session.thinking.append':'session.thinking.appended',
};
export function appendNativeLiveBuffer(sessionId,{connect,commands,timeoutMs=12000,maxCommands=12,stallMs=12000}){
 if(typeof sessionId!=='string'||!/^live_[A-Za-z0-9_-]{1,250}$/.test(sessionId)||typeof connect!=='function'||
 !Array.isArray(commands)||!commands.length||commands.length>maxCommands||!Number.isSafeInteger(maxCommands)||maxCommands<1||maxCommands>32||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>60000||!Number.isSafeInteger(stallMs)||stallMs<100||stallMs>20000||
 commands.some(c=>!c||!Object.hasOwn(ACK,c.type)||typeof c.content!=='string'||!c.content.trim()||c.content.length>2000||
 !(c.delegation_id===null||typeof c.delegation_id==='string'&&c.delegation_id.length>0&&c.delegation_id.length<=256)))return Promise.reject(Error('Invalid buffer append'));
 return new Promise((resolve,reject)=>{
  let socket,finished=false,opened=false,pending=null,index=0,stall;
  const diagnostic=(stage,code='unknown')=>Object.assign(Error('Live buffer '+stage),{stage,code,acknowledged:index,total:commands.length});
  const armStall=()=>{clearTimeout(stall);stall=setTimeout(()=>finish(diagnostic('ack_stalled')),stallMs)};
  const finish=error=>{
   if(finished)return;finished=true;clearTimeout(timer);clearTimeout(stall);
   try{if(socket?.readyState===1)socket.close();else socket?.terminate()}catch{}
   if(error)reject(error);else resolve({acknowledged:index});
  };
  const sendNext=()=>{
   if(index===commands.length){finish();return}
   const c=commands[index];const event_id=randomUUID();
   pending={id:event_id,type:ACK[c.type]};
   armStall();
   try{socket.send(JSON.stringify({type:c.type,content:c.content,delegation_id:c.delegation_id,event_id}))}catch{finish(diagnostic('send_failed'))}
  };
  const timer=setTimeout(()=>finish(diagnostic('deadline')),timeoutMs);
  try{
   socket=connect(sessionId);
   socket.on('open',()=>{if(finished||opened)return;opened=true;sendNext()});
   socket.on('message',(raw,binary)=>{
    if(finished||!opened||binary)return;
    let e;try{e=JSON.parse(Buffer.from(raw).toString('utf8'))}catch{return}
    if(e.type==='error'||e.type==='session.closed'){const code=typeof e.error?.code==='string'&&/^[a-zA-Z0-9_.-]{1,80}$/.test(e.error.code)?e.error.code:'unknown';finish(diagnostic(e.type==='error'?'provider_error':'provider_closed',code));return}
    if(pending&&e.type===pending.type&&e.client_event_id===pending.id){pending=null;index++;sendNext()}
   });
   socket.on('error',()=>finish(diagnostic('attachment_failed')));
   socket.on('close',()=>finish(diagnostic('attachment_closed')));
  }catch{finish(diagnostic('attachment_failed'))}
 });
}

