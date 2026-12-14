import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
const {createPrompt,week,promptKey}=await tsImport('../src/lib/pushPrompt.ts',import.meta.url);
function setup(){
  let time=100;
  const data=new Map();
  const open=()=>createPrompt({getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},()=>time);
  return {data,open,advance:n=>{time+=n}};
}
test('two distinct ads or a successful favorite',()=>{
  const {open,data}=setup();
  const p=open();
  assert.equal(p.interest('a'),false);
  assert.equal(p.interest('a'),false);
  assert.equal(p.interest('b'),true);
  assert.equal(open().interest('a',true),true);
  assert.equal(data.size,0);
});
test('Later blocks for seven days and second dismissal permanently suppresses prompts',()=>{
  const {open,data,advance}=setup();
  const first=open();
  first.later();
  first.later();
  assert.deepEqual([...data.keys()],[promptKey]);
  advance(week-1);
  assert.equal(open().interest('a',true),false);
  advance(1);
  const next=open();
  assert.equal(next.interest('a',true),true);
  next.later();
  advance(week*90);
  assert.equal(open().interest('b',true),false);
});
test('storage unavailable suppresses prompt',()=>{
  assert.equal(createPrompt({getItem(){throw Error()}}).interest('a',true),false);
});
