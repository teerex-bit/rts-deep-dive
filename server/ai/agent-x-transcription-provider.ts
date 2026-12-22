// Transport only: caller must authenticate, validate audio, reserve budget and
// settle usage. No provider selection or credentials are inferred here.
export function requestPrivateTranscription(request:typeof fetch, apiKey:string, form:FormData, signal:AbortSignal){
  return request('https://api.openai.com/v1/audio/transcriptions',{
    method:'POST',headers:{Authorization:'Bearer '+apiKey},
    body:form,signal,redirect:'error',cache:'no-store'
  });
}
