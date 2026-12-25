// Isolated transport building block. Pass only server-authored, approved text.
// A short same-session attachment must acknowledge each append before releasing.
// This helper never starts/ends the primary audio session.
import {randomUUID} from 'node:crypto';
const ACK={
 'session.instructions.append':'session.instructions.appended',
 'session.thinking.append':'session.thinking.appended',
};
export function appendNativeLiveBuffer(sessionId,{connect,commands,timeoutMs=12000,maxCommands=12}){
 if(typeof sessionId!=='string'||!/^live_[A-Za-z0-9_-]{1,250}$/.test(sessionId)||typeof connect!=='function'||
 !Array.isArray(commands)||!commands.length||commands.length>maxCommands||!Number.isSafeInteger(maxCommands)||maxCommands<1||maxCommands>32||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>20000||
 commands.some(c=>!c||!Object.hasOwn(ACK,c.type)||typeof c.content!=='string'||!c.content.trim()||c.content.length>2000||
 !(c.delegation_id===null||typeof c.delegation_id==='string'&&c.delegation_id.length>0&&c.delegation_id.length<=256)))return Promise.reject(Error('Invalid buffer append'));
 return new Promise((resolve,reject)=>{
  let socket,finished=false,opened=false,pending=null,index=0;
  const finish=error=>{
   if(finished)return;finished=true;clearTimeout(timer);
   try{if(socket?.readyState===1)socket.close();else socket?.terminate()}catch{}
   if(error)reject(error);else resolve({acknowledged:index});
  };
  const sendNext=()=>{
   if(index===commands.length){finish();return}
   const c=commands[index];const event_id=randomUUID();
   pending={id:event_id,type:ACK[c.type]};
   try{socket.send(JSON.stringify({type:c.type,content:c.content,delegation_id:c.delegation_id,event_id}))}catch{finish(Error('Buffer append send failed'))}
  };
  const timer=setTimeout(()=>finish(Error('Buffer append not acknowledged')),timeoutMs);
  try{
   socket=connect(sessionId);
   socket.on('open',()=>{if(finished||opened)return;opened=true;sendNext()});
   socket.on('message',(raw,binary)=>{
    if(finished||!opened||binary)return;
    let e;try{e=JSON.parse(Buffer.from(raw).toString('utf8'))}catch{return}
    if(e.type==='error'||e.type==='session.closed'){finish(Error('Live buffer unavailable'));return}
    if(pending&&e.type===pending.type&&e.client_event_id===pending.id){pending=null;index++;sendNext()}
   });
   socket.on('error',()=>finish(Error('Buffer attachment failed')));
   socket.on('close',()=>finish(Error('Buffer attachment closed before acknowledgment')));
  }catch{finish(Error('Buffer attachment failed'))}
 });
}

