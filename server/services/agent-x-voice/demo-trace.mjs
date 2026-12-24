// Scoped, opted-in private preview diagnostics. Never log participant or guide
// wording, authentication material, audio bytes, or user identifiers.
const actions=new Set(['open','begin','submit','render','acknowledge','interrupt','resume','complete','close']);
const kinds=new Set(['ready','audio','acknowledged','delivered','interrupted','interrupt_pending','closed','session_completed','disabled','consent_required','authentication_required','unavailable','busy','no_turn','pending_delivery','duplicate','context_limit','invalid_message','opening_not_available','stale_chunk','budget_blocked','accounting_error','voice_unavailable','invalid_ack','provider_error','incomplete','refusal','timeout','restart_required','complete','conflict','practice_pending','not_ready']);
const sessions=new Set(['introduction','awaken','see-yourself','see-god','become-first','become-second','join']);
const modes=new Set(['begin','welcome-back-and-restart']);
export function traceVoiceConnection(connection,{id,log=event=>console.info('SAI_DEMO',JSON.stringify(event)),now=()=>Date.now()}){
  let sequence=0;
  const emit=event=>{try{log({connection:id,at:now(),...event});}catch{}};
  emit({event:'connection_open'});
  return {
    async receive(raw){
      let message;try{message=JSON.parse(raw);}catch{}
      const action=actions.has(message?.action)?message.action:'invalid';
      const seq=++sequence,start=now();
      const clip=Number.isSafeInteger(message?.index)&&message.index>=0&&message.index<10000?{index:message.index}:{};
      emit({event:'request',seq,action,...clip});
      try{
        const reply=await connection.receive(raw);
        const mode=modes.has(reply?.mode)?{mode:reply.mode}:{};
        const session=sessions.has(reply?.sessionKey)?{sessionKey:reply.sessionKey}:{};
        emit({event:'reply',seq,action,...clip,...mode,...session,kind:kinds.has(reply?.kind)?reply.kind:'other',elapsedMs:Math.max(0,now()-start),...(reply?.completionReady===true?{completionReady:true}:{})});
        return reply;
      }catch(error){emit({event:'request_error',seq,action,elapsedMs:Math.max(0,now()-start)});throw error;}
    },
    dispose(){emit({event:'connection_close'});return connection.dispose();}
  };
}
