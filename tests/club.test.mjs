import test from 'node:test';
import assert from 'node:assert/strict';
import { handleClub } from '../api/_lib/handlers/club.js';

process.env.ADMIN_EMAIL = 'legacy@example.invalid';
process.env.VITE_ADMIN_EMAIL = 'owner@example.invalid';
const owner = { uid: 'one', email: process.env.VITE_ADMIN_EMAIL, email_verified: true };
for (const [label, actor, status] of [
  ['guest', null, 401],
  ['ordinary user', { ...owner, email: 'member@example.invalid', uid: 'two' }, 403],
  ['admin', { ...owner, email: 'admin@example.invalid', uid: 'three', isAdmin: true, admin: true }, 403],
  ['unverified', { ...owner, email_verified: false }, 403],
  ['different UID', { ...owner, uid: 'other' }, 403],
  ['suspended', owner, 403],
  ['legacy address', { ...owner, email: process.env.ADMIN_EMAIL }, 403],
  ['revoked', owner, 401],
  ['service unavailable', owner, 503],
  ['owner', owner, 200],
]) {
  test('club access: ' + label, async () => {
    const req = { headers: actor ? { authorization: 'Bearer test' } : {}, method: 'GET' };
    const res = {
      setHeader(key, value) { this[key] = value; },
      status(code) { this.code = code; return this; },
      end() {}, json(body) { this.body = body; },
    };
    const auth = () => ({
      verifyIdToken(token, checkRevoked) {
        assert.equal(token, 'test');
        assert.equal(checkRevoked, true);
        if (label === 'revoked') throw Object.assign(Error(), {code:'auth/id-token-revoked'});
        if (label === 'service unavailable') throw Error();
        return actor;
      },
      getUserByEmail: () => ({ uid: owner.uid, emailVerified: true }),
    });
    const snapshot = { exists: true, data: () => ({ isSuspended: label === 'suspended' }) };
    const db = () => ({ collection: () => ({ doc: () => ({ get: () => snapshot }) }) });
    await handleClub(req, res, auth, db);
    assert.equal(res.code, status);
    assert.match(res['Cache-Control'], /no-store/);
    assert.equal(res.body?.title, status === 200 ? 'CityEve Elite' : undefined);
  });
}
