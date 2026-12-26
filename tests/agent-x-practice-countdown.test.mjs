import test from 'node:test';
import assert from 'node:assert/strict';
import {remainingPracticeSeconds,formatPracticeCountdown} from '../server/services/agent-x-practice-countdown.mjs';
import {formationRecoveryInstruction} from '../server/ai/agent-x-formation-prefill.mjs';
const end='2026-12-27T13:00:00Z',at=Date.parse(end);
test('countdown displays 24 hours, rounds up and stops at zero',()=>{assert.equal(formatPracticeCountdown(remainingPracticeSeconds(end,at-86400000)),'24:00:00');assert.equal(formatPracticeCountdown(remainingPracticeSeconds(end,at-1)),'00:00:01');assert.equal(remainingPracticeSeconds(end,at),0);assert.equal(remainingPracticeSeconds(end,at+1000),0);assert.equal(remainingPracticeSeconds('invalid',at),null);});
test('Introduction immediately names Begin Awaken; practice handoff names countdown and does not teach',()=>{const intro=formationRecoveryInstruction('introduction','awaken','none');assert.match(intro,/Begin Awaken on the next screen when ready; no waiting period/);const p=formationRecoveryInstruction('awaken','see-yourself','24h');assert.match(p,/Begin See Yourself Clearly button is visible/);assert.match(p,/pressing early shows the remaining practice countdown, not the lesson/);assert.match(p,/24-hour practice boundary/);assert.match(formationRecoveryInstruction('join',null,'none'),/not introducing a new session/);});
