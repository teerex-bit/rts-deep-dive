'use client';
import {useState,useRef} from 'react';
import type {FormEvent} from 'react';
type Turn={role:'user'|'assistant';content:string};
export default function ChatReview(){
 const [turns,setTurns]=useState<Turn[]>([]),[question,setQuestion]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[meta,setMeta]=useState('');const lock=useRef(false);
 async function send(e:FormEvent){e.preventDefault();const q=question.trim();if(!q||lock.current)return;lock.current=true;setBusy(true);setError('');const next:Turn[]=[...turns,{role:'user',content:q}];try{
 const response=await fetch('/api/ai/website-agent-review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({turns:next}),cache:'no-store'});
 const data=await response.json();if(!response.ok||typeof data.answer!=='string'){setError(String(data.error??'Request failed')+(data.providerStatus?' ('+data.providerStatus+')':'')+(typeof data.remaining==='number'?' — '+data.remaining+' calls left':''));return;}
 setTurns([...next,{role:'assistant',content:data.answer}]);setQuestion('');setMeta(data.model+' · v'+data.version+' · '+data.latencyMs+' ms · '+(data.usage?.total_tokens??'?')+' tokens · '+data.remaining+' calls left');
 }catch{setError('Request failed. Try again.');}finally{lock.current=false;setBusy(false);}}
 return <main style={{maxWidth:760,margin:'32px auto',padding:20,fontFamily:'system-ui,sans-serif',lineHeight:1.6}}>
 <h1>RTS Website Chatbot — private review</h1><p>Testing the website teaching role with the complete RTS v0.7 knowledge baseline. Use synthetic questions only. Conversation is held in this browser tab; reset starts a fresh chat.</p>
 <button type="button" disabled={busy} onClick={()=>{setTurns([]);setQuestion('');setError('');setMeta('');}}>New conversation</button>
 <section aria-live="polite">{turns.map((t,i)=><article key={i} style={{margin:'16px 0',padding:16,border:'1px solid #aaa',borderRadius:8,whiteSpace:'pre-wrap'}}><strong>{t.role==='user'?'You':'RTS'}</strong><div>{t.content}</div></article>)}</section>
 <form onSubmit={send}><label htmlFor="question">Ask RTS a question</label><textarea id="question" rows={4} maxLength={6000} value={question} disabled={busy} onChange={e=>setQuestion(e.target.value)} style={{display:'block',width:'100%',padding:10,margin:'8px 0'}}/><button disabled={busy||!question.trim()||turns.length>=18} type="submit">{busy?'Generating…':'Send'}</button></form>
 {error&&<p role="alert">{error}</p>}{meta&&<p style={{fontSize:12}}>{meta}</p>}{turns.length>=18&&<p>Start a new conversation to continue.</p>}
 </main>;
}
