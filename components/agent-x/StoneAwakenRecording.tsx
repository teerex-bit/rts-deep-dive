'use client';
import { useRef, useState } from 'react';
type Turn={text:string;token:string;count:number};
type Clip={role:'guide';index:number;text:string;wav:string};
type Entry=Clip|{role:'participant';text:string};
const endpoint='/api/agent-x/private/stone-awaken-recording';
async function request(input:unknown){const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify(input)});const body=await response.json();if(!response.ok)throw Error(body.kind??'request_failed');return body;}
export function StoneAwakenRecording(){
  const entries=useRef<Entry[]>([]),prior=useRef<Turn|null>(null),nextIndex=useRef(0),activeTurn=useRef<Turn|null>(null),pending=useRef(new Map<number,Clip>()),running=useRef(false),followed=useRef(false);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState('Ready'),[guideText,setGuideText]=useState(''),[count,setCount]=useState(0),[reply,setReply]=useState(''),[ready,setReady]=useState(false),[started,setStarted]=useState(false),[done,setDone]=useState(false);
  async function capture(turn:Turn){
    activeTurn.current=turn;
    // Two independent short render requests; store in authored index order.
    while(nextIndex.current<turn.count){
      const index=nextIndex.current,indices=Array.from({length:Math.min(2,turn.count-index)},(_,i)=>index+i).filter(i=>!pending.current.has(i));
      const results=await Promise.allSettled(indices.map(i=>request({action:'render',text:turn.text,token:turn.token,index:i})));
      let error:string|undefined;
      for(let n=0;n<results.length;n++){
        const result=results[n];if(result.status!=='fulfilled'){error=result.reason?.message??'render_failed';continue;}
        const clip=result.value;if(clip.kind!=='audio'||clip.index!==indices[n]||typeof clip.wav!=='string'){error='invalid_clip';continue;}
        pending.current.set(clip.index,{role:'guide',index:clip.index,text:clip.text,wav:clip.wav});
      }
      while(pending.current.has(nextIndex.current)){entries.current.push(pending.current.get(nextIndex.current)!);pending.current.delete(nextIndex.current);nextIndex.current++;setCount(entries.current.length);setStatus(`Recorded ${nextIndex.current} of ${turn.count} Stone clips`);}
      if(error)throw Error(error);
    }
    activeTurn.current=null;prior.current=turn;nextIndex.current=0;pending.current.clear();if(!followed.current)setReady(true);else setDone(true);setStatus(followed.current?'First-block recording complete':'Guide finished the first block; participant turn');
  }
  async function run(participant?:string){
    if(running.current)return;running.current=true;setBusy(true);setReady(false);setStarted(true);
    try{
      let turn=activeTurn.current;
      if(!turn){setStatus('SAI is preparing the guide response…');
        if(participant){followed.current=true;entries.current.push({role:'participant',text:participant});setCount(entries.current.length);}
        const output=await request(participant?{action:'guide',previous:prior.current,participant}:{action:'guide'});turn={text:output.text,token:output.token,count:output.count};if(!turn.text||!Number.isSafeInteger(turn.count)||turn.count<1)throw Error('invalid_guide');setGuideText(turn.text);}
      await capture(turn);
    }catch(error){setStatus('Diagnostic stopped: '+(error instanceof Error?error.message:'unavailable')+'. Download captured clips or retry the remaining clips.');}
    finally{running.current=false;setBusy(false);}
  }
  function download(){const blob=new Blob([JSON.stringify({mode:'first Awaken block recording-only diagnostic; actual SAI and Stone; no independent verifier; participant entered as text',entries:entries.current,complete:done},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='SAI-Stone-Awaken-first-block-recording.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  return <section><p role="status">{status}</p>{!started&&<button type="button" onClick={()=>void run()}>Record first Awaken teaching block</button>}{guideText&&<p style={{whiteSpace:'pre-wrap'}}>{guideText}</p>}{ready&&<form onSubmit={e=>{e.preventDefault();if(reply.trim())void run(reply.trim());}}><label htmlFor="test-participant">Independent test participant's reply</label><textarea id="test-participant" value={reply} onChange={e=>setReply(e.target.value)} maxLength={2000}/><button type="submit" disabled={!reply.trim()||busy}>Record SAI’s response</button></form>}{!busy&&!ready&&!done&&started&&activeTurn.current&&<button type="button" onClick={()=>void run()}>Retry remaining clips</button>}<button type="button" onClick={download} disabled={!count}>Download recording ({count} entries)</button></section>;
}
