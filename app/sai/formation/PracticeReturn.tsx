'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {remainingPracticeSeconds,formatPracticeCountdown} from '../../../server/services/agent-x-practice-countdown.mjs';

export function PracticeReturn({nextLabel,unlockAt,serverNow}:{nextLabel:string;unlockAt:string;serverNow:number}){
 const router=useRouter(),started=useRef<number|null>(null),refreshed=useRef(false);
 const [show,setShow]=useState(false),[remaining,setRemaining]=useState<number|null>(null);
 useEffect(()=>{started.current=performance.now();refreshed.current=false;},[serverNow]);
 const calculate=useCallback(()=>remainingPracticeSeconds(unlockAt,serverNow+(started.current===null?0:Math.max(0,performance.now()-started.current))),[unlockAt,serverNow]);
 function reveal(){
  setShow(true);const value=calculate();setRemaining(value);
  if(value===0||value===null){refreshed.current=true;router.refresh();}
 }
 useEffect(()=>{
  if(!show)return;
  function tick(){const value=calculate();setRemaining(value);if(value===0&&!refreshed.current){refreshed.current=true;router.refresh();}}
  tick();const interval=window.setInterval(tick,1000);return()=>window.clearInterval(interval);
 },[show,calculate,router]);
 return <div>
  <button type="button" className="sai-participant-primary" onClick={reveal} aria-expanded={show}>Begin {nextLabel}</button>
  {show&&<div>
   {remaining===null?<p role="status">Checking availability. Your practice period remains in effect until confirmed.</p>:remaining===0?<p role="status">Checking whether {nextLabel} is available…</p>:<>
    <p>Return to begin {nextLabel} in:</p>
    <p role="timer" aria-label="Time remaining in practice period" style={{fontVariantNumeric:'tabular-nums',fontSize:'1.5rem',fontWeight:600}}>{formatPracticeCountdown(remaining)}</p>
    <p>You can return on <time dateTime={unlockAt}>{new Date(unlockAt).toLocaleString(undefined,{dateStyle:'full',timeStyle:'short'})}</time>.</p>
   </>}
  </div>}
 </div>;
}
