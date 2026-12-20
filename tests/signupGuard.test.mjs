import test from 'node:test';
import assert from 'node:assert/strict';
import {serializeProfile} from '../shared/signupGuard.js';
import { readFileSync } from 'node:fs';
test('Google signup keeps legacy email login and recovery', () => {
  const modal = readFileSync(new URL('../src/components/modals/AuthModal.tsx', import.meta.url),'utf8');
  const service = readFileSync(new URL('../src/lib/firebase.ts', import.meta.url),'utf8');
  assert.doesNotMatch(modal + service, /registerWithFirebaseEmail|createUserWithEmailAndPassword|registerStep/);
  for (const action of ['loginWithFirebaseGoogle()', 'loginWithFirebaseEmail(cleanEmail, password)', 'resetFirebasePassword(cleanEmail)']) assert.ok(modal.includes(action));
});
test('strip legacy password without losing reference',()=>{
  assert.equal(serializeProfile({password:'secret',accountReference:'CE12345'}),'{"accountReference":"CE12345"}');
  assert.equal(serializeProfile(null),'null');
});
