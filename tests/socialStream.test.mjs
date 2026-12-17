import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { streamCounts } from '../api/_lib/socialStream.js';
import { tsImport } from 'tsx/esm/api';

const { subscribeSocial, publishSelection } = await tsImport('../src/lib/liveSocial.ts', import.meta.url);

test('stream only exposes counters and initial personal state, unsubscribes on disconnect', async () => {
  for (const abort of [true, false]) {
    const controller = new AbortController();
    const ref = new EventEmitter();
    const lines = [];
    const res = Object.assign(new EventEmitter(), {
      setHeader() {}, write(line) { lines.push(JSON.parse(line)); return true; }, end() {},
    });
    const done = streamCounts({signal:controller.signal}, res, ref, async () => ({ joined:true, uid:'private' }));
    await Promise.resolve();
    ref.emit('value', { val: () => null });
    ref.emit('value', { val: () => ({ like:3, interested:2, shares:4, members:{ private:true } }) });
    assert.deepEqual(lines, [
      { like:0, love:0, fire:0, interested:0, shares:0, joined:true, reaction:null },
      { like:3, love:0, fire:0, interested:2, shares:4 },
    ]);
    if (abort) controller.abort(); else res.emit('close');
    await done;
    assert.equal(ref.listenerCount('value'), 0);
  }
});

test('duplicate cards share one request, split frames preserve personal choices and last unsubscribe aborts', async t => {
  let signal, stream;
  const send = t.mock.method(globalThis, 'fetch', async (_, options) => {
    signal = options.signal;
    assert.equal(JSON.parse(options.body).live, true);
    return new Response(new ReadableStream({start(c) {stream=c;}}), {headers:{'content-type':'application/x-ndjson'}});
  });
  const receive = [];
  const watch = fn => subscribeSocial('test', {}, undefined, 'event', undefined, fn);
  const a = watch(() => {});
  const b = watch(data => receive.push(data));
  assert.equal(send.mock.callCount(), 1);
  const write = text => stream.enqueue(new TextEncoder().encode(text));
  write('{"like":0,"joined":false,"reaction":null}\n');
  await new Promise(resolve => setImmediate(resolve));
  publishSelection('test', receive[0], {like:1, reaction:'like', joined:true});
  write('\n{"like":2,"inter');
  write('ested":3}\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(receive.at(-1), {like:2, reaction:'like', joined:true, interested:3});
  a();
  assert.equal(signal.aborted, false);
  b();
  assert.equal(signal.aborted, true);
  stream.close();
});

test('one parallel member read gates the latest counters and detaches on failure or close', async () => {
  for (const mode of ['success','failure','closed']) {
    const ref = new EventEmitter();
    const lines = [];
    const res = Object.assign(new EventEmitter(), {
      setHeader() {}, write(line) { lines.push(JSON.parse(line)); return true; }, end() {},
    });
    const member = Promise.withResolvers();
    let reads = 0;
    const done = streamCounts({}, res, ref, () => { reads++; return member.promise; });
    assert.equal(reads, 1);
    assert.equal(ref.listenerCount('value'), 1);
    for (const like of [1, 2]) ref.emit('value', {val: () => ({like})});
    assert.equal(lines.length, 0);
    if (mode === 'closed') res.emit('close');
    if (mode === 'failure') member.reject(Error('offline'));
    else member.resolve({joined:true});
    await Promise.resolve();
    if (mode === 'success') {
      assert.equal(lines.length, 1);
      assert.equal(lines[0].like, 2);
      assert.equal(lines[0].joined, true);
      res.emit('close');
    } else assert.equal(lines.length, 0);
    await done;
    assert.equal(ref.listenerCount('value'), 0);
  }
});
