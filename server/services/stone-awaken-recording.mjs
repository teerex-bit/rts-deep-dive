// Founder's temporary private diagnostic: the first authored Awaken block only.
export function firstAwakenBlock(paragraphs) {
  if (!Array.isArray(paragraphs)) throw Error('Missing Awaken source');
  const normalize = text => text.trim().replace(/[’‘]/g,"'");
  const start = paragraphs.findIndex(p => normalize(p) === "It's hard to bring something to God when we don't even know it's there. That's why we begin with Awaken.");
  const end = paragraphs.findIndex((p,i) => i>start && normalize(p) === 'Did anything in that stand out to you?');
  if(start<0||end<=start) throw Error('Approved Awaken block boundaries missing');
  const block=paragraphs.slice(start,end+1).filter(p=>p.trim());
  if(block.some(p=>p.trim().startsWith('[')))throw Error('Unexpected guide-only note');
  return block;
}
export function diagnosticDeadline(env=process.env,now=Date.now()){
  const until=Number(env.RTS_AGENT_X_STONE_DIAGNOSTIC_UNTIL??0);
  return env.VERCEL_ENV==='preview'&&env.RTS_AGENT_X_GPT_LIVE_ENABLED==='1'&&Number.isFinite(until)&&until>now&&until-now<=3600000?until:0;
}

// Presence of provider captions is only a capture-start signal in the unverified recording.
export function diagnosticSpeechStarted(_expected,heard){return typeof heard==='string'&&heard.trim().length>0;}
