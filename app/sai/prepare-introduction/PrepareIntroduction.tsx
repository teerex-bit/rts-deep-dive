'use client';
import {useRef,useState} from 'react';
export function PrepareIntroduction(){
  const [status,setStatus]=useState('Not started'),[running,setRunning]=useState(false);
  const stop=useRef(false);
  const [diagnosing,setDiagnosing]=useState(false);
  const [diagnostic,setDiagnostic]=useState<{expected:string;transcribed:string;matched:boolean;audioBase64:string}|null>(null);
  const [proof,setProof]=useState<null|{connectionCount:number;connectionMs:number;boundaryGapMs:number;verified:boolean;independentTranscript:string;passages:{expected:string;transcript:string;firstAudioMs:number;captionMatched:boolean}[];audioBase64:string}>(null);
  async function persistentProbe(){
    if(running)return;
    setRunning(true);setDiagnosing(true);setProof(null);setDiagnostic(null);setStatus('Testing two direct text instructions on one live Vesper connection…');
    try{
      const response=await fetch('/api/agent-x/private/prepare-introduction?persistent=1',{method:'POST',cache:'no-store'});
      const result=await response.json();
      if(result.kind==='persistent_probe'){
        setProof(result);
        setStatus(result.verified?'Persistent session and independent exact-word verification completed.':'Persistent session completed; independent wording verification differed.');
      }else setStatus('Persistent test stopped: '+(result.kind??'unavailable')+'.');
    }catch{setStatus('Persistent test stopped: connection unavailable.');}
    finally{setRunning(false);setDiagnosing(false);}
  }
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
  return <section><p><button type="button" disabled={running} onClick={persistentProbe}>Test one persistent Vesper connection (two passages)</button></p>{proof&&<section><h2>Persistent Live proof</h2><p>Connections: {proof.connectionCount}; session start: {proof.connectionMs} ms; between spoken passages: {proof.boundaryGapMs} ms.</p>{proof.passages.map((p,i)=><section key={i}><h3>Passage {i+1}: first audio {p.firstAudioMs} ms</h3><p>Authored: {p.expected}</p><p>Live transcript: {p.transcript}</p></section>)}<h3>Independent transcription</h3><p>{proof.independentTranscript}</p><p>{proof.verified?'Exact-word verification passed.':'Exact-word verification did not pass.'}</p><audio controls src={'data:audio/wav;base64,'+proof.audioBase64}/></section>}<p><button type="button" disabled={running} onClick={diagnose}>Diagnose next missing clip (one render)</button></p>{diagnostic&&<section><h2>Fixed clip diagnostic — not approved playback</h2><h3>Authored passage</h3><p>{diagnostic.expected}</p><h3>Independent transcription</h3><p>{diagnostic.transcribed}</p><p>{diagnostic.matched?'Words matched.':'Words differed.'}</p><audio controls src={'data:audio/wav;base64,'+diagnostic.audioBase64}/><p>Review sample only. It has not been added to prepared audio.</p></section>}<p role="status">{status}</p><button type="button" disabled={running} onClick={prepare}>Prepare missing clips</button>{running&&!diagnosing&&<button type="button" onClick={()=>{stop.current=true;setStatus('Stopping after the current verified operation…');}}>Stop preparation</button>}</section>;
}
