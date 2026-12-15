import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDeletion, deletionError, deletionMessage } from '../src/lib/adDeletion.ts';
import { deletionReason, deletionSuccess } from '../shared/adDeletion.js';

test('only a verified server success removes a card', () => {
  for (const body of [null, {}, {success:false}, {success:true}, {success:true,skipped:-1}, {success:true,skipped:'0'}]) {
    assert.throws(() => checkDeletion(200,body), /INVALID_RESPONSE/);
  }
  assert.deepEqual(checkDeletion(200,deletionSuccess({skipped:[]})), {skipped:0,reasons:[]});
  assert.throws(() => checkDeletion(409,{success:true,skipped:0,reason:'BUSY'}), /BUSY/);
});
test('skipped files are reported without revealing provider data', () => {
  const body=deletionSuccess({skipped:[{asset:'private',reason:'AD_ASSET_SHARED'},{reason:'AD_ASSET_PROVIDER_UNAVAILABLE'}]});
  assert.deepEqual(checkDeletion(200,body),{skipped:2,reasons:['SHARED_MEDIA','MEDIA_SERVICE']});
  assert.ok(!JSON.stringify(body).includes('private'));
});
test('auth, timeout, network and unknown failures are distinguished safely', () => {
  for (const [status,reason] of [[401,'UNAUTHENTICATED'],[403,'FORBIDDEN'],[429,'RATE_LIMIT'],[504,'TIMEOUT']]) {
    assert.throws(() => checkDeletion(status,null),new RegExp(reason));
  }
  assert.throws(() => checkDeletion(503,{error:'AD_PURGE_DISABLED',reason:'PREVIEW_DISABLED'}), /PREVIEW_DISABLED/);
  assert.equal(deletionError(new TypeError('fetch failed')),'NETWORK');
  assert.equal(deletionError(new Error('private path')),'AD_LIFECYCLE_UNAVAILABLE');
  assert.equal(deletionReason('private path'),undefined);
  assert.equal(deletionReason('COMPETING_LEGACY_REQUESTS'),'DUPLICATE');
  assert.match(deletionMessage('DUPLICATE',true), /الرقم المرجعي/);
  assert.match(deletionMessage('DUPLICATE',false), /reference/);
});
