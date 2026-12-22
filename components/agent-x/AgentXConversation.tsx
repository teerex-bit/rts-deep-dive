'use client';
import { useReducer, useRef } from 'react';
import { conversationReducer, initialConversationState, type ParticipantTransport, type SessionKey } from './conversation-state';
import styles from './AgentXConversation.module.css';

const titles: Record<SessionKey,string> = {'introduction':'Introduction','awaken':'Awaken','see-yourself':'See Yourself Clearly','see-god':'See God Clearly','become-first':'Become','become-second':'Become','join':'Join'};

/** Draft screen with injected transport; wire only after private runtime gate. */
export function AgentXConversation({transport}:{transport:ParticipantTransport}) {
  const [state,dispatch] = useReducer(conversationReducer,initialConversationState);
  const lock = useRef(false);
  async function perform(operation:'open'|'begin'|'send'|'pause'){
    if (lock.current || state.pending) return;
    if(operation==='send' && (!state.session || !state.guideStarted || !state.draft.trim()))return;
    if((operation==='pause'||operation==='begin') && !state.session)return;
    lock.current=true;dispatch({type:'request',operation});
    try {
      if(operation==='open'){
        const opened=await transport.open(true);
        dispatch({type:'open',result:opened});
        if(opened.kind==='ready'){
          dispatch({type:'request',operation:'begin'});
          dispatch({type:'begun',result:await transport.begin(opened.handle)});
        }
      } else if(operation==='begin'&&state.session)dispatch({type:'begun',result:await transport.begin(state.session.handle)});
      else if(operation==='send' && state.session){
        const text=state.draft;
        dispatch({type:'sent',result:await transport.send(state.session.handle,text),text});
      } else if(operation==='pause' && state.session)dispatch({type:'paused',result:await transport.pause(state.session.handle)});
    } catch {dispatch({type:'network-error'});}
    finally {lock.current=false;}
  }
  const active=state.phase==='active';
  const canOpen=['consent','restart','paused','practice'].includes(state.phase);
  return <section className={styles.panel}>
    <header>
      <h1>SAI-RTS Formation Guide</h1>
      {state.session && <p>{titles[state.session.sessionKey]}</p>}
    </header>
    {state.phase==='consent' && <p>Welcome. SAI is your live AI guide through the Reforming the Soul Formation curriculum. The curriculum was written by people and is fixed; SAI does not generate or change it. You may speak up, ask questions, or pause at any time. This app records your session progress so you can return, not a saved transcript of your conversation.</p>}
    {state.notice && <p role="status">{state.notice}</p>}
    {state.error && <p role="alert">{state.error}</p>}
    {canOpen && <button className="button" disabled={!!state.pending} onClick={()=>void perform('open')}>{state.pending==='open'?'Opening…':state.phase==='consent'?'Begin private conversation':state.phase==='practice'?'Check practice period':'Return to session'}</button>}
    {state.phase==='reauth' && <a href="/sign-in">Sign in</a>}
    {active && <>
      <div role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions" className={styles.log}>
        {state.messages.map((message,index)=><article key={index} className={message.role==='guide'?styles.guide:styles.participant}>
          <strong>{message.role==='guide'?'Guide':'You'}</strong>
          <p>{message.text}</p>
        </article>)}
      </div>
      {(state.pending==='send'||state.pending==='begin')&&<p role="status">The guide is responding…</p>}
      {!state.guideStarted&&!state.pending&&<button className="button" onClick={()=>void perform('begin')}>Try opening the guide again</button>}
      <form className={styles.form} onSubmit={e=>{e.preventDefault();void perform('send');}}>
        <label htmlFor="agent-x-message">Your message</label>
        <textarea id="agent-x-message" value={state.draft} maxLength={12000} disabled={!!state.pending||!state.guideStarted} rows={4} onChange={e=>dispatch({type:'edit',text:e.target.value})}/>
        <div className={styles.actions}>
          <button className="button" type="submit" disabled={!!state.pending||!state.guideStarted||!state.draft.trim()}>Send</button>
          <button type="button" disabled={!!state.pending} onClick={()=>void perform('pause')}>{state.pending==='pause'?'Pausing…':'Pause session'}</button>
        </div>
      </form>
    </>}
  </section>;
}
