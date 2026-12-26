import test from 'node:test';
import assert from 'node:assert/strict';
import {createResponseDeadline,RECOVERY_MESSAGE} from '../../server/services/agent-x-response-deadline.mjs';
test('does not interrupt ordinary silence or teaching',()=>{const d=createResponseDeadline();d.output('Teaching continues.');assert.equal(d.check(60000),false);});
test('ten second timeout after participant question; bare acknowledgement is not an answer',()=>{const d=createResponseDeadline();d.input('Can you read that in KJV?',0);d.output(' Sure.');assert.equal(d.check(9999),false);assert.equal(d.check(10000),true);assert.equal(d.check(40000),false);assert.ok(RECOVERY_MESSAGE.includes('continue'));});
test('substantive answer dismisses deadline while short ack fragments do not',()=>{const d=createResponseDeadline();d.input('Can you read that?',0);assert.equal(d.output(' Sure'),false);assert.equal(d.output('.'),false);assert.equal(d.output(' And be not conformed to this world:'),true);assert.equal(d.check(20000),false);});
test('explicit pause never triggers recovery',()=>{const d=createResponseDeadline();d.input('Wait',0);assert.equal(d.check(20000),false);});
test('new input and explicit continuation re-arm once',()=>{const d=createResponseDeadline();d.input('Can you',0);d.input(' answer?',1000);assert.equal(d.check(10000),false);assert.equal(d.check(11000),true);d.retry(12000);assert.equal(d.check(21999),false);assert.equal(d.check(22000),true);d.reset();assert.equal(d.check(90000),false);});

test('check promises and reassurance are not completed responses',()=>{for(const s of ["Okay, I'll check the last session.","I'm still here, just looking.","Let me think for a second.","Sure. I'm looking at it now."]){const d=createResponseDeadline();d.input('Read the previous transcript?',0);assert.equal(d.output(s),false,s);assert.equal(d.check(10000),true,s);}});
