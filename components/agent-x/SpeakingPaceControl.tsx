'use client';
import {useEffect,useState} from 'react';
export function SpeakingPaceControl({pace,onCommit,disabled=false}:{pace:number;onCommit:(pace:number)=>Promise<void>;disabled?:boolean}){
 const [open,setOpen]=useState(false),[draft,setDraft]=useState(pace),[pending,setPending]=useState(false);
 useEffect(()=>{setDraft(pace)},[pace]);
 async function apply(){if(pending||disabled)return;setPending(true);try{await onCommit(draft)}finally{setPending(false)}}
 return <div>
  <button type="button" aria-label="Speaking speed" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(v=>!v)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19a10 10 0 1 1 16 0H4Z"/><path d="m12 15 5-6"/></svg></button>
  {open&&<div><label>Speaking speed: {draft}% <input type="range" min={75} max={150} step={5} value={draft} disabled={disabled||pending} onChange={e=>setDraft(Number(e.currentTarget.value))}/></label><button type="button" disabled={disabled||pending} onClick={()=>setDraft(100)}>Normal</button><button type="button" disabled={disabled||pending||draft===pace} onClick={()=>void apply()}>{pending?'Applying…':'Apply speed'}</button></div>}
 </div>;
}
