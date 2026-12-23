// Transport for the expiring private Awaken recording's simulated participant only.
// The route owns consent, actor authorization, signed turns and budget accounting.
export async function renderDiagnosticParticipant(apiKey:string,text:string,fetcher:typeof fetch=fetch):Promise<Uint8Array|null>{
  try{
    const r=await fetcher('https://api.openai.com/v1/audio/speech',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'cedar',input:text,response_format:'mp3',instructions:'Speak as Daniel, a midwestern American man having a real one-to-one conversation. Engaged, curious, ordinary everyday pace; no narration or embellishment. Speak only the supplied words.'})});
    if(r.ok)return new Uint8Array(await r.arrayBuffer());
  }catch{}
  return null;
}
