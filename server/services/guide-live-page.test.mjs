import test from 'node:test';import assert from 'node:assert/strict';import {advanceGuidePage} from './guide-live-page.mjs';
const sentence='This is a complete sentence containing ten simple spoken words.';
test('new paragraph replaces old only when next speech begins',()=>{
 let page=advanceGuidePage('','The first paragraph.\n\n');
 assert.equal(page,'The first paragraph.\n\n');
 page=advanceGuidePage(page,'The next paragraph');
 assert.equal(page,'The next paragraph');
});
test('natural page turn at complete sentence, not partway through a streaming word',()=>{
 let page='';
 for(let i=0;i<5;i++)page=advanceGuidePage(page,(i?' ':'')+sentence);
 assert.equal(page.trim().split(/\s+/).length,50);
 page=advanceGuidePage(page,' ');
 assert.match(page,/This is a complete/);
 page=advanceGuidePage(page,'The next thought begins');
 assert.equal(page,'The next thought begins');
 page=advanceGuidePage(page,' with ordinary speech.');
 assert.equal(page,'The next thought begins with ordinary speech.');
});
test('short sentences stay together without flicker',()=>{assert.equal(advanceGuidePage('Hello.',' Welcome back. How are you?'),'Hello. Welcome back. How are you?')});
test('long uninterrupted speech uses a bounded clause page or word fallback',()=>{
 const long=Array.from({length:111},(_,i)=>'word'+(i+1)).join(' ');
 const page=advanceGuidePage('',long);assert.ok(page.split(/\s+/).length<=90);assert.ok(page.endsWith('word111'));assert.ok(!page.includes('word1 '));
});
test('a burst covering several paragraphs keeps latest complete display page',()=>{assert.equal(advanceGuidePage('','One.\n\nTwo.\n\nThree.'),'Three.')});
