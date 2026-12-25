import test from 'node:test';import assert from 'node:assert/strict';import {scryptSync} from 'node:crypto';
import {founderIdentity,validFounderIntent,validFounderHash,verifyFounderPasscode,founderGrantHash,createFounderHash,verifyFounderEnrollment} from './founder-review-security.mjs';
test('only exact verified founder identity qualifies',()=>{assert.equal(founderIdentity('a',{id:'a',email:'Owner@Example.com'},'owner@example.com'),true);for(const [id,u] of [['b',{id:'a',email:'owner@example.com'}],['a',{id:'a',email:'other@example.com'}],[null,{id:'a',email:'owner@example.com'}]])assert.equal(founderIdentity(id,u,'owner@example.com'),false)});
test('phrase is intent, not authorization',()=>{assert.equal(validFounderIntent('Founder correction'),true);assert.equal(validFounderIntent('continue'),false);assert.equal(verifyFounderPasscode('Founder correction',undefined),false)});
test('salted password verifier rejects wrong or malformed input',()=>{const salt='0123456789abcdef0123456789abcdef';const hash=salt+':'+scryptSync('synthetic-test-only',Buffer.from(salt,'hex'),64).toString('hex');assert.equal(validFounderHash(hash),true);assert.equal(verifyFounderPasscode('synthetic-test-only',hash),true);assert.equal(verifyFounderPasscode('synthetic-test-wrong',hash),false);assert.equal(verifyFounderPasscode('synthetic-test-only','bad'),false)});
test('grant digest accepts only fixed-length opaque tokens',()=>{const t='a'.repeat(64);assert.match(founderGrantHash(t),/^[a-f0-9]{64}$/);assert.notEqual(founderGrantHash(t),t);assert.equal(founderGrantHash('bad'),null)});

test('enrollment verifier expires and binds the one-time token',()=>{const token='a'.repeat(64),now=1798215333391;const config=founderGrantHash(token)+':'+(now+1000);assert.equal(verifyFounderEnrollment(token,config,now),true);assert.equal(verifyFounderEnrollment(token,config,now+1000),false);assert.equal(verifyFounderEnrollment('b'.repeat(64),config,now),false);assert.equal(verifyFounderPasscode('synthetic-only-passcode',createFounderHash('synthetic-only-passcode')),true)});

import {founderSessionKey,founderSessionMarker,founderSessionMatches,founderSessionGrantMatches} from './founder-review-security.mjs';
test('grant stays bound to one active founder live session, not correction panel',()=>{
 const token='a'.repeat(64),record='12345678-1234-4234-8234-123456789abc',key=founderSessionKey('test-secret','founder','session-a'),other=founderSessionKey('test-secret','founder','session-b'),marker=founderSessionMarker(key,record),state={active:true,grant_hash:marker+founderGrantHash(token)};
 for(let i=0;i<3;i++)assert.equal(founderSessionGrantMatches(marker,state,true,token),true);
 assert.equal(founderSessionGrantMatches(founderSessionMarker(other,record),state,true,token),false);
 assert.equal(founderSessionGrantMatches(marker,{...state,active:false},true,token),false);
 assert.equal(founderSessionGrantMatches(marker,state,false,token),false);
 assert.equal(founderSessionGrantMatches(marker,{active:true,grant_hash:null},true,token),false);
 assert.equal(founderSessionGrantMatches(marker,{active:true,grant_hash:marker},true,token),false);
 assert.equal(founderSessionGrantMatches(marker,state,true,'b'.repeat(64)),false);
 assert.equal(founderSessionMatches(marker,{active:true,grant_hash:marker},true),true);
 assert.notEqual(key,founderSessionKey('test-secret','other','session-a'));
 assert.equal(founderSessionMarker(key,'not-a-recording'),null);
});
