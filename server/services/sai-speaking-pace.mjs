// Development-only participant preference; the server supplies the verified actor.
export function validateSpeakingPace(value) {
 if (typeof value !== 'number' || !Number.isInteger(value) || value < 75 || value > 150 || value % 5 !== 0) throw new RangeError('Invalid speaking pace');
 return value;
}
export function speakingPaceInstruction(value) {
 const pace=validateSpeakingPace(value);
 return 'Participant speaking pace preference: '+pace+' percent of your natural speaking rate. '+(pace===100?'Use your natural speaking pace.':pace<100?'Speak more slowly, with natural phrasing.':'Speak more quickly, with natural phrasing.')+' Maintain this pace until the participant changes it. Preserve authored wording, pitch, intelligibility, and interruption rights. Do not announce this setting.';
}
async function withActor(database,actor,operation){
 const db=await database.connect();
 try{
  await db.query('begin');
  await db.query("select set_config('rts.recording_actor',$1,true)",[actor]);
  const result=await operation(db);
  await db.query('commit');
  return result;
 }catch(error){await db.query('rollback').catch(()=>{});throw error;}
 finally{db.release();}
}
export async function readSpeakingPace(database,actor){
 return withActor(database,actor,async db=>{
  const result=await db.query('select pace from rts_agent_x.participant_pace_history where actor_id=$1 order by id desc limit 1',[actor]);
  return validateSpeakingPace(result.rows[0]?.pace??100);
 });
}
export async function saveSpeakingPace(database,actor,value){
 const pace=validateSpeakingPace(value);
 return withActor(database,actor,async db=>{
  await db.query('insert into rts_agent_x.participant_pace_history(actor_id,pace) values ($1,$2)',[actor,pace]);
  return pace;
 });
}
