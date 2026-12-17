import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';

test('cached counters isolate editions, omit account data, expire and survive blocked storage', async t => {
  let saved;
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:{
    getItem: () => 'bad json', setItem: (_, value) => { saved = value; },
  }});
  t.after(() => {
    if (original) Object.defineProperty(globalThis,'localStorage', original);
    else delete globalThis.localStorage;
  });
  const { cachedCounts, rememberCounts } = await tsImport('../src/lib/socialCounts.ts', import.meta.url);
  const totals = {like:2,love:0,fire:1,interested:4,shares:0};
  assert.equal(cachedCounts('ad'), undefined);
  rememberCounts('ad', undefined, {...totals, reaction:'like', joined:true, uid:'private'});
  assert.deepEqual(cachedCounts('ad'), totals);
  assert.doesNotMatch(saved, /reaction|joined|private/);
  assert.equal(cachedCounts('ad','new'), undefined);
  rememberCounts('ad', undefined, {...totals, like:-1});
  assert.deepEqual(cachedCounts('ad'), totals);
  clock.mock.mockImplementation(() => now + 86400001);
  assert.equal(cachedCounts('ad'), undefined);
  for(let i=0;i<125;i++) rememberCounts(String(i),'new',totals);
  assert.equal(JSON.parse(saved).length,120);
  assert.equal(cachedCounts('0','new'),undefined);
  globalThis.localStorage.setItem = () => { throw Error('blocked'); };
  rememberCounts('ad','new',totals);
  assert.deepEqual(cachedCounts('ad','new'),totals);
});
