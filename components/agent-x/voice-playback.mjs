// Browser media playback; no speech synthesis, provider credentials or raw transcript persistence.
export function createBrowserVoicePlayback({
  transport, onFrame=()=>{}, onRecordedClip, createAudio=()=>new Audio(),
  createURL=bytes=>URL.createObjectURL(new Blob([bytes],{type:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70?'audio/wav':'audio/mpeg'})),
  revokeURL=url=>URL.revokeObjectURL(url)
}) {
  let active=null;
  const show=(run,speaking)=>onFrame({text:run.paragraph.trimEnd(),speaking});
  function stopRemote(run) {
    if(run?.interruption)return run.interruption;
    if(run){
      run.stopped=true;
      run.stopClip?.();
      show(run,false);
    }
    const pending=(async()=>{
      // If a fully ended clip is already being acknowledged, order the
      // interrupt after that acknowledgement. Never acknowledge an aborted clip.
      if(run?.ack)try{await run.ack;}catch{}
      try{return await transport.interrupt();}catch{return {kind:'restart_required'};}
    })();
    if(run)run.interruption=pending;
    return pending;
  }
  function playClip(run,clip) {
    return new Promise((resolve,reject)=>{
      let audio,url,settled=false,started=false;
      const finish=(outcome,error)=>{
        if(settled)return;
        settled=true;run.stopClip=null;
        if(started&&onRecordedClip){
          try{onRecordedClip({clip,outcome,playedSeconds:Number.isFinite(audio?.currentTime)?audio.currentTime:0});}catch{}
        }
        if(audio){
          audio.removeEventListener('playing',playing);
          audio.removeEventListener('ended',ended);
          audio.removeEventListener('error',failed);
          try{audio.pause();audio.removeAttribute('src');audio.load();}catch{}
        }
        if(url)revokeURL(url);
        if(error)reject(error);else resolve(outcome);
      };
      function playing(){
        if(settled||run.stopped)return;
        if(!started){
          started=true;
          if(/(?:\r?\n[ \t]*){2}$/.test(run.paragraph))run.paragraph='';
          run.paragraph+=clip.text;
        }
        try{show(run,true);}catch(error){finish('failed',error);}
      }
      function ended(){
        if(!started||run.stopped){finish('stopped');return;}
        finish('ended');
      }
      function failed(){finish('failed',new Error('Voice playback failed.'));}
      run.stopClip=()=>finish('stopped');
      try{
        audio=createAudio();url=createURL(clip.bytes);
        audio.addEventListener('playing',playing);
        audio.addEventListener('ended',ended);
        audio.addEventListener('error',failed);
        audio.src=url;
        Promise.resolve(audio.play()).catch(error=>finish('failed',error));
      }catch(error){finish('failed',error);}
    });
  }
  return {
    async playTurn(turnId){
      if(active)return {kind:'busy'};
      if(typeof turnId!=='string'||!turnId)return {kind:'invalid_message'};
      const run={stopped:false,paragraph:'',stopClip:null,ack:null,prefetch:null,interruption:null};
      active=run;
      try{
        for(let index=0;index<10000;index++){
          if(run.stopped)return {kind:'interrupted'};
          const clip=await (run.prefetch??transport.render({turnId,index}));
          run.prefetch=null;
          if(run.stopped)return {kind:'interrupted'};
          if(clip?.kind!=='audio'){
            await stopRemote(run);
            return {kind:clip?.kind??'voice_unavailable'};
          }
          if(clip.turnId!==turnId||clip.index!==index||typeof clip.text!=='string'||!clip.text.trim()||
            !(clip.bytes instanceof Uint8Array)||!clip.bytes.length){
            await stopRemote(run);return {kind:'voice_unavailable'};
          }
          // Start a single verified lookahead while the current clip plays.
          // A failed prefetch is handled in order, never played or acknowledged.
          if(clip.hasNext===true)run.prefetch=Promise.resolve(transport.render({turnId,index:index+1})).catch(()=>({kind:'restart_required'}));
          const outcome=await playClip(run,clip);
          show(run,false);
          if(outcome!=='ended'||run.stopped)return {kind:'interrupted'};
          // The HTML media ended event, not a timer or download, is the
          // sole success signal for this clip. It is not proof of human hearing.
          run.ack=Promise.resolve(transport.acknowledge({turnId,index}));
          const ack=await run.ack;run.ack=null;
          if(run.stopped)return {kind:'interrupted'};
          if(ack?.kind==='delivered')return ack;
          if(ack?.kind!=='acknowledged'){
            await stopRemote(run);return {kind:ack?.kind??'restart_required'};
          }
        }
        await stopRemote(run);return {kind:'context_limit'};
      }catch{
        await stopRemote(run);return {kind:'restart_required'};
      }finally{
        // Keep the turn busy until any interrupted provider work settles so
        // Resume cannot race its accounting/commit. Sound stops immediately.
        if(run.prefetch)await run.prefetch.catch(()=>{});
        if(active===run)active=null;
      }
    },
    interrupt(){return stopRemote(active);}
  };
}
