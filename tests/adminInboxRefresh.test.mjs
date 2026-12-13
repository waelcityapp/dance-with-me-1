import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { transformSync } from 'esbuild';

const source = await readFile(new URL('../src/lib/adminInboxRefresh.ts', import.meta.url), 'utf8');
const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup({ hidden = false, fetch = async () => {} } = {}) {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden });
  const serviceWorker = new EventTarget();
  const module = { exports: {} };
  let time = 0, calls = 0;
  const noTimer = () => assert.fail('idle polling is not allowed');
  window.setInterval = window.setTimeout = noTimer;
  vm.runInNewContext(code, { module, window, document, navigator: { serviceWorker },
    performance: { now: () => time }, queueMicrotask, setTimeout: noTimer, setInterval: noTimer });
  const watcher = module.exports.watchAdminInbox(async () => { calls++; await fetch(); });
  return {
    ...watcher, calls: () => calls,
    advance(ms) { time += ms; },
    focus() { window.dispatchEvent(new Event('focus')); },
    hide(value) { document.hidden = value; document.dispatchEvent(new Event('visibilitychange')); },
    push(type = 'ADMIN_INBOX') { serviceWorker.dispatchEvent(Object.assign(new Event('message'), { data: { type } })); },
  };
}

test('one startup request, zero timed requests, merged return and bell, then a fresh bell refresh', async () => {
  const page = setup();
  await tick();
  assert.equal(page.calls(), 1);
  page.advance(8 * 3600 * 1000);
  page.push('OTHER');
  await tick();
  assert.equal(page.calls(), 1);
  page.hide(true);
  page.hide(false);
  page.focus();
  await page.openBell();
  await tick();
  await page.openBell();
  assert.equal(page.calls(), 2);
  page.advance(1600);
  await page.openBell();
  assert.equal(page.calls(), 3);
  page.push();
  await tick();
  assert.equal(page.calls(), 4);
});

test('hidden tabs defer pushes until visible, and logout detaches all listeners', async () => {
  const page = setup({ hidden: true });
  page.push();
  page.push();
  await tick();
  assert.equal(page.calls(), 0);
  page.hide(false);
  page.focus();
  await tick();
  assert.equal(page.calls(), 1);
  page.stop();
  page.advance(5000);
  page.push();
  page.focus();
  page.hide(false);
  await page.openBell();
  assert.equal(page.calls(), 1);
  const remount = setup();
  remount.stop();
  await tick();
  assert.equal(remount.calls(), 0);
});

test('a burst of admin pushes during a request triggers only one follow-up', async () => {
  let finish;
  const page = setup({ fetch: () => new Promise(resolve => { finish = resolve; }) });
  await tick();
  page.push();
  page.push();
  page.focus();
  assert.equal(page.calls(), 1);
  finish();
  await tick();
  assert.equal(page.calls(), 2);
  finish();
  await tick();
  assert.equal(page.calls(), 2);
});

test('failure never schedules retries and a manual bell open can retry immediately', async () => {
  const page = setup({ fetch: async () => { throw new Error('offline'); } });
  await tick();
  assert.equal(page.calls(), 1);
  await page.openBell();
  assert.equal(page.calls(), 2);
});
