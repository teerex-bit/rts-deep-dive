'use client';
import {useRef,useState} from 'react';
export function PrepareIntroduction(){
  const [status,setStatus]=useState('Not started'),[running,setRunning]=useState(false);
  const stop=useRef(false);
  const [diagnosing,setDiagnosing]=useState(false);
  const [diagnostic,setDiagnostic]=useState<{expected:string;transcribed:string;matched:boolean;audioBase64:string}|null>(null);
  async function diagnose(){
    if(running)return;
    stop.current=false;setRunning(true);setDiagnosing(true);setDiagnostic(null);setStatus('Rendering one fixed clip for transcription evidence…');
    try{
      const response=await fetch('/api/agent-x/private/prepare-introduction?diagnose=1',{method:'POST',cache:'no-store'});
      const result=await response.json();
      if(result.kind==='diagnostic'){setDiagnostic(result);setStatus(result.matched?'Independent transcription matched. No mismatch reproduced.':'Independent transcription differed. Review the evidence below.');}
      else setStatus('Diagnostic stopped: '+(result.kind??'unavailable')+'. No unverified audio was saved.');
    }catch{setStatus('Diagnostic stopped: connection unavailable.');}
    finally{setRunning(false);setDiagnosing(false);}
  }
  async function prepare(){
    if(running)return;
    stop.current=false;setRunning(true);setDiagnostic(null);setStatus('Checking approved clips…');
    try{
      // Explicit operator action, one separately reserved request at a time.
      // Server owns bounded recovery; do not repeat a failed clip from this loop.
      for(let attempts=0;attempts<34&&!stop.current;attempts++){
        const response=await fetch('/api/agent-x/private/prepare-introduction',{method:'POST',cache:'no-store'});
        const result=await response.json();
        if(result.kind==='ready'||(result.kind==='prepared'&&result.remaining===0)){
          setStatus(`All ${result.total} fixed clips prepared and verified.`);return;
        }
        if(result.kind==='prepared'){
          setStatus(`${result.total-result.remaining} of ${result.total} fixed clips verified.`);continue;
        }
        setStatus(`Preparation stopped: ${result.kind??'unavailable'}.`);return;
      }
      setStatus('Preparation paused. Verified clips already stored are retained.');
    }catch{setStatus('Preparation stopped: connection unavailable.');}
    finally{setRunning(false);}
  }
  return <section><p><button type="button" disabled={running} onClick={diagnose}>Diagnose next missing clip (one render)</button></p>{diagnostic&&<section><h2>Fixed clip diagnostic — not approved playback</h2><h3>Authored passage</h3><p>{diagnostic.expected}</p><h3>Independent transcription</h3><p>{diagnostic.transcribed}</p><p>{diagnostic.matched?'Words matched.':'Words differed.'}</p><audio controls src={'data:audio/wav;base64,'+diagnostic.audioBase64}/><p>Review sample only. It has not been added to prepared audio.</p></section>}<p role="status">{status}</p><button type="button" disabled={running} onClick={prepare}>Prepare missing clips</button>{running&&!diagnosing&&<button type="button" onClick={()=>{stop.current=true;setStatus('Stopping after the current verified operation…');}}>Stop preparation</button>}</section>;
}
