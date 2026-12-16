import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';

const { eventSocialRequest } = await tsImport('../src/lib/eventSocialRequest.ts', import.meta.url);
const read = { eventId: 'test', action: 'summary' };
const account = { uid: 'saved', getIdToken: async () => 'token' };

test('all visible cards wait for the saved session before requesting counts', async t => {
  const { promise, resolve } = Promise.withResolvers();
  const auth = { currentUser: null, authStateReady: () => promise };
  const send = t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.headers.Authorization, 'Bearer token');
    return Response.json({ interested: 1 });
  });
  const cards = ['a', 'b'].map(eventId => eventSocialRequest(auth, 'saved', { ...read, eventId }));
  await Promise.resolve();
  assert.equal(send.mock.callCount(), 0);
  auth.currentUser = account;
  resolve();
  assert.deepEqual(await Promise.all(cards), [{ interested: 1 }, { interested: 1 }]);
  assert.equal(send.mock.callCount(), 2);
});

test('guest summaries recover from temporary failures without replaying actions', async t => {
  let status = 503;
  const send = t.mock.method(globalThis, 'fetch', async () => new Response('', { status }));
  send.mock.mockImplementationOnce(async (_, options) => {
    assert.equal(options.headers.Authorization, undefined);
    status = 403;
    return new Response('', { status: 503 });
  });
  send.mock.mockImplementationOnce(async () => Response.json({ like: 2 }), 1);
  assert.deepEqual(await eventSocialRequest({}, undefined, read), { like: 2 });
  assert.equal(send.mock.callCount(), 2);
  const auth = { currentUser: account, authStateReady: async () => {} };
  await assert.rejects(eventSocialRequest(auth, 'saved', read), /403/);
  status = 503;
  for (const action of ['react', 'interest']) {
    await assert.rejects(eventSocialRequest(auth, 'saved', { ...read, action }), /503/);
  }
  assert.equal(send.mock.callCount(), 5);
});

test('stale cards and changed sessions never send requests under the wrong user', async t => {
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const auth = { currentUser: account, authStateReady: async () => {} };
  await eventSocialRequest(auth, 'saved', read, () => false);
  await assert.rejects(eventSocialRequest(auth, 'other', read), /Account changed/);
  assert.equal(send.mock.callCount(), 0);
});
