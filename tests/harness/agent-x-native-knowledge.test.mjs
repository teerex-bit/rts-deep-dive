import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeKnowledgeIndex,retrieveNativeKnowledge,createNativeKnowledgeConversation} from '../../server/ai/agent-x-native-knowledge.mjs';
const data={governance:{standard:{paragraphs:['Follow participant agency.']},knowledge:{paragraphs:['The soul integrates our whole person.']},alignment:{paragraphs:['Formation is a lifelong relationship.']}},sections:[{sessionKey:'introduction',paragraphs:['God welcomes us.']},{sessionKey:'join',paragraphs:['The church is a community.','[Guide only: hidden marker]']}],introduction:[{text:'God welcomes us.'},{text:'We can learn to live with God.'}]};
const create=()=>{const sent=[];const handle=createNativeKnowledgeConversation(nativeKnowledgeIndex(data),{send:e=>sent.push(e)});const user=(delta,id)=>{handle({type:'session.input_transcript.delta',delta});handle({type:'session.delegation.created',delegation:{target:'client',id}})};return {sent,handle,user}};
test('indexes all authoritative sources, omits guide-only notes, selects matching question evidence',()=>{
 const index=nativeKnowledgeIndex(data);assert.equal(index.entries.length,5);assert.equal(retrieveNativeKnowledge(index,'What is the soul?')[0].label,'knowledge');assert.ok(!retrieveNativeKnowledge(index,'hidden marker').length);
});
test('native guide fetches the exact introduction and only advances when output transcript matches',()=>{
 const {sent,user,handle}=create();user('start the guide','one');assert.match(sent.at(-1).content,/<say>God welcomes us\.<\/say>/);user('continue','two');assert.match(sent.at(-1).content,/<say>God welcomes us\.<\/say>/);handle({type:'session.output_transcript.delta',delta:'God welcomes us.'});user('continue','three');assert.match(sent.at(-1).content,/<say>We can learn to live with God\.<\/say>/);
});
test('source questions return private same-session events with correct delegation, no fabricated result',()=>{
 const {sent,user}=create();user('What is the soul?','one');assert.equal(sent[0].type,'session.thinking.append');assert.equal(sent[0].delegation_id,'one');assert.match(sent[0].content,/The soul integrates our whole person/);assert.equal(sent.at(-1).type,'session.instructions.append');user('unmatchable nonsense','two');assert.match(sent.at(-1).content,/No relevant approved/);
});
