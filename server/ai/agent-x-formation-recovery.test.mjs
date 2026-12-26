import test from 'node:test';
import assert from 'node:assert/strict';
import {formationRecoveryInstruction,formationPrefill,formationWelcomeInstruction,fixedJesusResponse,returningIdentity} from './agent-x-formation-prefill.mjs';
const sessions=[['introduction','awaken','none','Introduction','Awaken'],['awaken','see-yourself','24h','Awaken','See Yourself Clearly'],['see-yourself','see-god','24h','See Yourself Clearly','See God Clearly'],['see-god','become-first','24h','See God Clearly','Become, first session'],['become-first','become-second','24h','Become, first session','Become, second session'],['become-second','join','none','Become, second session','Join'],['join',null,'none','Join',null]];
for(const [key,next,gate,label,nextLabel] of sessions)test(key+' recovery context',()=>{
 const prompt=formationRecoveryInstruction(key,next,gate);
 assert.ok(prompt.includes('Current session: '+label+'.'));
 assert.ok(prompt.includes('later session content is not available here'));
 assert.ok(prompt.includes('within five seconds'));
 assert.ok(prompt.includes('fifteen seconds'));
 assert.ok(prompt.includes('never repeat waiting messages'));
 assert.ok(prompt.includes('not participant reflection'));
 assert.ok(prompt.includes(nextLabel?'next session is '+nextLabel:'final guided session'));
 assert.equal(prompt.includes('24-hour practice boundary'),gate==='24h');
});
test('invalid session, next or gate fails closed',()=>{assert.throws(()=>formationRecoveryInstruction('bad',null,'none'));assert.throws(()=>formationRecoveryInstruction('join','bad','none'));assert.throws(()=>formationRecoveryInstruction('join',null,'invented'))});
test('authored packet contents and command count are unchanged',()=>{const commands=formationPrefill('introduction',['Approved test passage.'],'none');assert.equal(commands.length,2);assert.ok(commands[0].content.endsWith('Approved test passage.'));});

test('all guide paths use RTS attribution, no personal faith and honest referral',()=>{for(const [k,n,g] of sessions){const p=formationRecoveryInstruction(k,n,g);assert.match(p,/no personal theological beliefs/);assert.match(p,/Jesus Christ is the Son of God, Lord and Savior/);assert.match(p,/explicitly to RTS/);assert.match(p,/Contact Us/);assert.match(p,/Never invent a theological position/);}});

test('fixed Jesus response is complete in every recovery instruction but not either welcome',()=>{assert.equal(fixedJesusResponse,"I’m an AI, not a human being. I don’t have a soul or personal thoughts, feelings, emotions, or beliefs of my own. I’m here to communicate the teachings of Reforming the Soul. Reforming the Soul teaches that Jesus Christ is the Son of God, Lord and Savior. Through Jesus, we are invited into a restored relationship with God. Through the Holy Spirit, we learn to live with God and experience the reformation of our souls. That relationship is at the heart of everything we explore together on this journey.");for(const [k,n,g] of sessions)assert.ok(formationRecoveryInstruction(k,n,g).includes(fixedJesusResponse));assert.ok(!formationWelcomeInstruction(true).includes(fixedJesusResponse));assert.ok(formationWelcomeInstruction(false).includes(returningIdentity));assert.ok(!formationWelcomeInstruction(false).includes(fixedJesusResponse));});

test('initial welcome invites participant questions before teaching',()=>{let p=formationWelcomeInstruction(true);assert.ok(p.includes('Before we begin, is there anything you’d like to ask?'));assert.ok(p.includes('If you have concerns about AI, that’s understandable.'));assert.ok(!p.includes('You may have concerns'));assert.ok(formationWelcomeInstruction(false).includes('do you have any questions from our last conversation, or are you ready to get started?'));assert.ok(p.includes('Pause and listen'));});

test('spoken name is bracketed in both welcomes and every recovery context',()=>{for(const first of [true,false]){const p=formationWelcomeInstruction(first);assert.match(p,/I’m SAI \[Sai\], your AI/);assert.match(p,/say only Sai \(one syllable, rhymes with sigh\)/);assert.match(p,/Never spell the letters/);}for(const [k,n,g] of sessions){const p=formationRecoveryInstruction(k,n,g);assert.match(p,/SAI \[Sai\]/);assert.match(p,/Never spell the letters/);}});
