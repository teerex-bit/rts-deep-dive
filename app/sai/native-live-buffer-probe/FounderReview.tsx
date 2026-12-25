'use client';
import {useEffect,useRef,useState} from 'react';
type Item={id:string;lesson:string;correction:string;created_at:string;disposition:string};
async function request(action:string,fields:object={}){
 const r=await fetch('/api/agent-x/private/founder-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,intent:'Founder correction',...fields}),cache:'no-store'});
 return r.json();
}
export function FounderReview({active,lesson,guideText,close,session,recordingId}:{active:boolean;lesson:string;guideText:string;close:()=>void;session:string;recordingId:string}){
 const [passcode,setPasscode]=useState(''),[draft,setDraft]=useState(''),[unlocked,setUnlocked]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[items,setItems]=useState<Item[]>([]);
 const grant=useRef(''),mounted=useRef(true);
 const call=(action:string,fields:object={})=>request(action,{session,recordingId,...fields});
 function lock(){const token=grant.current;grant.current='';setPasscode('');setUnlocked(false);setItems([]);if(token)void call('lock',{token}).catch(()=>{});}
 useEffect(()=>{if(!active){setPasscode('');setDraft('');setMessage('');}},[active]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;grant.current='';};},[]);
 async function list(token=grant.current){const r=await call('list',{token});if(r.kind==='queue')setItems(r.items);else if(r.kind==='locked'){lock();setMessage('Review locked. Enter your passcode again.');}}
 async function unlock(){if(busy||!active)return;setBusy(true);try{const r=await call('unlock',{passcode});setPasscode('');if(r.kind==='unlocked'){if(!mounted.current)return;grant.current=r.token;setUnlocked(true);setMessage('Founder review unlocked for this live session.');await list(r.token);}else setMessage(r.kind==='passcode_not_configured'?'Founder passcode has not been securely configured.':r.kind==='locked'?'Too many attempts. Try again in 15 minutes.':'Unable to unlock founder review.');}catch{setMessage('Review unavailable.')}finally{setBusy(false)}}
 async function save(){if(!unlocked||busy||!draft.trim()||!active)return;setBusy(true);try{const r=await call('save',{token:grant.current,lesson,correction:draft});if(r.kind==='queued'){setDraft('');setMessage('Correction saved for review. No teaching has changed.');await list()}else if(r.kind==='locked'){lock();setMessage('Review locked. Enter your passcode again.');}else setMessage('Correction not saved.');}catch{setMessage('Correction not saved.')}finally{setBusy(false)}}
 if(!active)return null;
 return <section className="sai-founder-review"><h3>Founder Correction Review</h3><p>Discuss your correction with SAI. Only explicitly submitted text enters the private review queue.</p>{!unlocked?<><label htmlFor="founder-passcode">Private passcode</label><input id="founder-passcode" type="password" value={passcode} onChange={e=>setPasscode(e.target.value)} autoComplete="off" maxLength={128}/><button disabled={busy||!passcode} onClick={()=>void unlock()}>Unlock review</button></>:<><label htmlFor="founder-draft">Proposed correction</label><textarea id="founder-draft" rows={5} value={draft} onChange={e=>setDraft(e.target.value)} maxLength={4000}/><button disabled={!guideText} onClick={()=>setDraft(guideText.slice(-4000))}>Copy recent guide wording to edit</button><button disabled={busy||!draft.trim()} onClick={()=>void save()}>Approve and queue correction</button><h4>Pending corrections</h4>{items.length?items.map(item=><article key={item.id}><small>{item.lesson} · Pending review</small><div>{item.correction}</div></article>):<p>No queued corrections.</p>}</>}<p role="status">{message}</p><button onClick={()=>{lock();close();}}>Lock review</button><p>Say “Continue” to resume teaching. Founder authorization stays active until the live session ends.</p></section>
}
