// Candidate: native SAI over GPT-Live WebRTC. Never import this module into a browser.
// This is only the initial brief operator proof; it does not move checkpoints,
// return Vault snapshots, or permit participant history writes.
import {postNativeLiveSession} from '../ai/agent-x-native-live-transport.mjs';
export const NATIVE_LIVE_MODEL = 'gpt-live-1.1';
export const NATIVE_LIVE_DEFAULT_VOICE = 'vesper';
export const NATIVE_LIVE_MAX_SDP = 65536;
export const NATIVE_LIVE_VOICES = Object.freeze(['gleam','vesper','stone','meridian','halo','willow']);
export function nativeLiveOffer(sdp) {
  if (typeof sdp !== 'string' || sdp.length > NATIVE_LIVE_MAX_SDP || !/^v=0\r?\n/.test(sdp) ||
      !/^m=audio\s/m.test(sdp) || !/^m=application\s/m.test(sdp) || /^m=video\s/m.test(sdp)) {
    throw Error('Invalid audio-only WebRTC offer');
  }
  return sdp;
}
export function nativeLiveConfig({sdp, voice=NATIVE_LIVE_DEFAULT_VOICE, approvedExcerpt, knowledgeEnabled=false, scriptureEnabled=false}) {
  if (!NATIVE_LIVE_VOICES.includes(voice)) throw Error('Unsupported Live voice');
  if (typeof approvedExcerpt !== 'string' || !approvedExcerpt.trim() || approvedExcerpt.length > 500 ||
      /\[Guide only:/i.test(approvedExcerpt)) throw Error('Missing bounded approved excerpt');
  // Only a deliberately speakable, version-pinned excerpt is included in
  // this first operator test. The full governing Vault and user data are
  // NOT included: automatic WebRTC startup echoes configuration to clients.
  return {
    session: {
      model:NATIVE_LIVE_MODEL,store:false,
      instructions: knowledgeEnabled ? 'You are SAI (pronounced sigh), the live RTS formation guide. Speak warmly and naturally. Help people learn to live with God and experience the reformation of their souls through that relationship. You are the conversational guide, not a narrator. When asked to start, read, continue or resume the guide, or asked a question requiring RTS teaching, delegate to the protected RTS source lookup. Do not guess or deliver authored material before the lookup returns it. Read exact supplied passages without adding or omitting words; keep structural markers and guide-only notes silent. Stop speaking when interrupted and listen. Do not auto-advance a session or claim any participant records exist. This remains a private, short source-access proof.' : 'You are SAI (pronounced sigh), the live RTS formation guide. Speak warmly, naturally and concisely. Help participants learn to live with God and experience the reformation of their souls through that relationship. You are a guide, not a separate narrator. Let the participant interrupt; answer questions without inventing RTS teaching or claiming that a checkpoint was completed. This is a private operator connection proof. When asked to read the approved passage, speak the exact text below, then listen. Never add words to it. Do not claim access to participant records or other source material in this proof.\n\nApproved passage:\n'+approvedExcerpt,
      audio:{output:{voice}},
      input:[{type:'message',role:'developer',content:[{type:'input_text',text:knowledgeEnabled?'Begin now with a brief greeting: Hello, I am Sai, your live AI guide. Ask whether the participant would like to begin the Introduction. Then listen.':'Begin now in English with a brief greeting: Hello, I am SAI, your live AI guide. Can you hear me? Then pause and listen. This is only the private connection check, not curriculum narration.'}]}],
      // The untrusted browser sends only the graceful close command. Media
      // travels on the peer tracks; future privileged instructions and tool
      // results must originate from the authenticated server sideband.
      client:{data_channel:{
        allowed_client_events:['session.close'],
        allowed_server_events:['session.started','session.closed','session.input_transcript.delta','session.output_transcript.delta','error',...(scriptureEnabled?['session.delegation.created']:[])].map(type=>({type}))
      }},
      delegation:{type:'client'}
    },
    transport:{type:'webrtc',sdp:nativeLiveOffer(sdp)}
  };
}
export function nativeLiveAnswer(result) {
  if (!result || typeof result.session?.id !== 'string' || !result.session.id ||
      result.transport?.type !== 'webrtc' || typeof result.transport.sdp !== 'string' ||
      !/^v=0\r?\n/.test(result.transport.sdp) || result.transport.sdp.length > NATIVE_LIVE_MAX_SDP) throw Error('Invalid Live answer');
  // Whitelist only the connection answer; don't return model config, API key,
  // provider error body, source snapshot, or arbitrary session metadata.
  return {sessionId:result.session.id,sdp:result.transport.sdp};
}
export async function createNativeLiveSession(config,{apiKey,request=fetch,authorize,reserve,watchdog}) {
  if (typeof authorize !== 'function' || typeof reserve !== 'function' ||
      typeof watchdog !== 'function' || typeof apiKey !== 'string' || !apiKey ||
      !await authorize()) throw Error('Native Live unavailable');
  const payload=nativeLiveConfig(config);
  const reservation=await reserve();
  if (!reservation) throw Error('Native Live budget blocked');
  let dispatch=false,accepted=false;
  try {
    if (!await authorize()) throw Error('Native Live authorization expired');
    dispatch=true;
    const response=await postNativeLiveSession(apiKey,payload,request);
    if (response.status!==201) throw Error('Native Live session rejected');
    const answer=nativeLiveAnswer(await response.json());
    // A trusted, independently enforced lifetime bound is mandatory BEFORE
    // returning the peer answer. Client timers alone are not budget safety.
    if (!await watchdog(answer.sessionId)) throw Error('Native Live cutoff not armed');
    if (!await authorize()) throw Error('Native Live authorization expired');
    accepted=true;
    return answer;
  } finally {
    await reservation.settle({kind:!dispatch?'not_dispatched':accepted?'accepted':'unknown'});
  }
}


// Prepare the entire selected protected session before the Live provider is
// opened. The provider's speech wake policy, not browser muting, prevents
// inference before microphone activity. Never expose initial/final config
// snapshots containing the approved source to the untrusted data channel.
export function configureParticipantSpeechWake(payload,{instructions,readyInstruction}){
 if(typeof instructions!=='string'||!instructions.trim()||typeof readyInstruction!=='string'||!readyInstruction.trim())throw Error('Missing prepared participant context');
 const full=instructions+'\n\n'+readyInstruction;
 if(full.length>60000)throw Error('Prepared participant context exceeds reviewed bound');
 payload.session.instructions=full;
 payload.session.input=[];
 payload.session.wake_policy={type:'speech'};
 const dc=payload.session.client.data_channel;
 dc.allowed_client_events=[];
 dc.allowed_server_events=dc.allowed_server_events.filter(e=>!['session.started','session.closed','session.updated'].includes(e.type));
 dc.allowed_server_events.push({type:'session.resumed'});
 return payload;
}
