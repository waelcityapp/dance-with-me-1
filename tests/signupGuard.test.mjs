import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveAttempt, serializeProfile} from '../shared/signupGuard.js';
test('three attempts then rolling expiry, blocked attempts do not extend window',()=>{
  const data=new Map();
  const store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  for(const t of [0,60000,120000]) assert.equal(reserveAttempt(store,t),0);
  assert.equal(reserveAttempt(store,180000),1437);
  assert.equal(reserveAttempt(store,86400000),0);
  assert.equal(reserveAttempt(store,86400001),1);
});
test('strip legacy password without losing reference',()=>{
  assert.equal(serializeProfile({password:'secret',accountReference:'CE12345'}),'{"accountReference":"CE12345"}');
  assert.equal(serializeProfile(null),'null');
});
