import type pg from 'pg';
import type {resolveApprovedAgentXSession} from '../ai/agent-x-approved-source';
import {splitVoiceChunks} from './agent-x-voice-chunks';
import {createPreparedIntroductionAudio,preparedIntroductionOpening,type PreparedIntroKey,type PreparedIntroRow} from './agent-x-voice/prepared-introduction.mjs';

type Source=ReturnType<typeof resolveApprovedAgentXSession>;
type Database=Pick<pg.Pool,'query'>;
export function preparedIntroductionStore(database:Database){
  return {
    async listHashes(scriptVersion:string):Promise<string[]>{
      const result=await database.query<{text_hash:string}>(
        "select text_hash from rts_agent_x.prepared_introduction_audio where script_version=$1 and model='gpt-live-1.1' and voice='vesper' and verified",
        [scriptVersion]);
      return result.rows.map(row=>row.text_hash);
    },
    async read(key:PreparedIntroKey):Promise<PreparedIntroRow|null>{
      const result=await database.query<PreparedIntroRow>(
        'select script_version as "scriptVersion", model, voice, text_hash as "textHash", audio_hash as "audioHash", verified, audio as bytes from rts_agent_x.prepared_introduction_audio where script_version=$1 and model=$2 and voice=$3 and text_hash=$4 and verified',
        [key.scriptVersion,key.model,key.voice,key.textHash]);
      return result.rows.length===1?result.rows[0]:null;
    },
    async write(row:PreparedIntroRow):Promise<void>{
      await database.query('insert into rts_agent_x.prepared_introduction_audio(script_version,model,voice,text_hash,audio_hash,verified,audio) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing',
        [row.scriptVersion,row.model,row.voice,row.textHash,row.audioHash,row.verified,Buffer.from(row.bytes)]);
    },
  };
}
export function createPreparedIntroductionRuntime(database:Database){
  const store=preparedIntroductionStore(database);
  return {
    opening:(source:Source,mode:string)=>preparedIntroductionOpening(source,splitVoiceChunks,mode,()=>store.listHashes(source.scriptVersion)),
    lookup:(source:Source,text:string)=>createPreparedIntroductionAudio(source,splitVoiceChunks,key=>store.read(key))(text),
  };
}
export type PreparedIntroductionRuntime=ReturnType<typeof createPreparedIntroductionRuntime>;
