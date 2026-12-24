// Private, fixed-text proof only. No participant audio, guide, or records.
// Two instructions, one GPT-Live connection, bounded capture, no retries.
import {stoneSession,pcmWav} from './agent-x-live-stone.mjs';
export function probePersistentLive(texts,{voice,connect,match,tailMs=1500,mismatchTailMs=4000,timeoutMs=65000,now=()=>performance.now()}){
  if(voice!=='vesper'||texts.length!==2||texts.some(x=>typeof x!=='string'||!x.trim()||x.length>300))return Promise.reject(Error('invalid_probe'));
  return new Promise((resolve,reject)=>{
    const parts=[],passages=[];let socket,total=0,phase=-1,started=0,deadline,tail,feed,drain,finished=false,closing=false;
    const silence=Buffer.alloc(4800).toString('base64');
    const cleanup=()=>{clearTimeout(deadline);clearTimeout(tail);clearTimeout(feed);clearTimeout(drain);};
    const finish=error=>{
      if(finished)return;finished=true;cleanup();try{socket?.terminate();}catch{}
      if(error)return reject(error);
      try{
        if(passages.length!==2||passages.some(p=>p.first===null||!p.transcript.trim()))throw Error('incomplete_probe');
        const reports=passages.map((p,index)=>({index,expected:texts[index],transcript:p.transcript,captionMatched:match(texts[index],p.transcript),
          firstAudioMs:Math.round(p.first-p.sent),lastAudioMs:Math.round(p.last-started)}));
        resolve({passages:reports,connectToSessionMs:Math.round(started-connected),boundaryGapMs:Math.max(0,Math.round(passages[1].first-passages[0].last)),bytes:pcmWav(parts)});
      }catch(e){reject(e);}
    };
    const send=msg=>socket.send(JSON.stringify(msg));
    const feedSilence=()=>{if(finished||closing)return;try{if((socket.bufferedAmount??0)>192000)throw Error('input_overflow');send({type:'session.input_audio.append',audio:silence});feed=setTimeout(feedSilence,100);}catch(e){finish(e);}};
    const escape=t=>t.replace(/\bSAI\b/gi,'Sigh').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const instruct=i=>{
      phase=i;const p={sent:now(),first:null,last:null,transcript:''};passages.push(p);
      send({type:'session.instructions.append',event_id:'rts_probe_'+(i+1),delegation_id:null,content:'Read this exact authored passage once, and nothing else: <say>'+escape(texts[i])+'</say>. After the passage, stay silent and wait for the next instruction.'});
    };
    let tailDelay;
    const arm=activity=>{
      const p=passages[phase];if(finished||closing||!p||p.first===null||!p.transcript.trim())return;
      const delay=match(texts[phase],p.transcript)?tailMs:mismatchTailMs;
      if(tail&&tailDelay===delay&&!activity)return;
      clearTimeout(tail);tailDelay=delay;tail=setTimeout(()=>{
        tail=undefined;
        try{if(phase===0){instruct(1);return;}closing=true;clearTimeout(feed);drain=setTimeout(()=>finish(Error('close_timeout')),3000);send({type:'session.close'});}
        catch(e){finish(e);}
      },delay);
    };
    function event(raw,binary){
      if(finished)return;
      try{
        if(binary)throw Error('unexpected_event');
        const e=JSON.parse(Buffer.from(raw).toString('utf8'));
        if(e.type==='error'||e.type==='session.delegation.created')throw Error('unexpected_event');
        if(e.type==='session.started'&&phase===-1){started=now();instruct(0);feedSilence();return;}
        if(e.type==='session.closed'){if(closing&&e.reason==='close_requested')finish();else finish(Error('premature_close'));return;}
        if(phase===-1)return;
        const p=passages[phase];
        if(e.type==='session.output_audio.delta'){
          if(typeof e.delta!=='string'||e.delta.length>150000)throw Error('invalid_audio');
          const bytes=Buffer.from(e.delta,'base64');
          if(!bytes.length||bytes.length%2||total+bytes.length>1_700_000)throw Error('audio_bound');
          parts.push(bytes);total+=bytes.length;
          let active=false;for(let i=0;i<bytes.length;i+=2)if(Math.abs(bytes.readInt16LE(i))>32){active=true;break;}
          if(active){if(p.first===null)p.first=now();p.last=now();}
          arm(active);
        }else if(e.type==='session.output_transcript.delta'){
          if(typeof e.delta!=='string'||p.transcript.length+e.delta.length>2000)throw Error('transcript_bound');
          p.transcript+=e.delta;arm(e.delta.trim().length>0);
        }
      }catch(e){finish(e);}
    }
    const connected=now();
    try{
      socket=connect();
      deadline=setTimeout(()=>finish(Error('probe_timeout')),timeoutMs);
      socket.on('open',()=>{try{send({type:'session.start',session:stoneSession(voice)});}catch(e){finish(e);}});
      socket.on('message',event);socket.on('error',()=>finish(Error('socket_error')));socket.on('close',()=>finish(Error('socket_closed')));
    }catch(e){finish(e);}
  });
}
