'use client';
import {useRef,useState} from 'react';
export function PrepareIntroduction(){
  const [status,setStatus]=useState('Not started'),[running,setRunning]=useState(false);
  const stop=useRef(false);
  async function prepare(){
    if(running)return;
    stop.current=false;setRunning(true);setStatus('Checking approved clips…');
    let failures=0;
    try{
      // Explicit operator action, one separately reserved request at a time.
      // Bound retries and stop on accounting, budget, access or transport failure.
      for(let attempts=0;attempts<120&&!stop.current;attempts++){
        const response=await fetch('/api/agent-x/private/prepare-introduction',{method:'POST',cache:'no-store'});
        const result=await response.json();
        if(result.kind==='ready'||(result.kind==='prepared'&&result.remaining===0)){
          setStatus(`All ${result.total} fixed clips prepared and verified.`);return;
        }
        if(result.kind==='prepared'){
          failures=0;setStatus(`${result.total-result.remaining} of ${result.total} fixed clips verified.`);continue;
        }
        if(result.kind==='voice_unavailable'&&++failures<3){
          setStatus('Verification did not pass; retrying the same missing clip.');continue;
        }
        setStatus(`Preparation stopped: ${result.kind??'unavailable'}.`);return;
      }
      setStatus('Preparation paused. Verified clips already stored are retained.');
    }catch{setStatus('Preparation stopped: connection unavailable.');}
    finally{setRunning(false);}
  }
  return <section><p role="status">{status}</p><button type="button" disabled={running} onClick={prepare}>Prepare missing clips</button>{running&&<button type="button" onClick={()=>{stop.current=true;setStatus('Stopping after the current verified operation…');}}>Stop preparation</button>}</section>;
}
