import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tsImport } from 'tsx/esm/api';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const { publishBadges, useProfileBadges } = await tsImport('../src/lib/profileBadges.ts', import.meta.url);

function read(user) {
  let result;
  function Profile() {
    result = useProfileBadges(user);
    return null;
  }
  renderToStaticMarkup(createElement(Profile));
  return result;
}

test('profile renders from existing data and follows live changes without reopening the page', () => {
  const user = {id:'a',accountReference:'CE10001'};
  publishBadges(null);
  assert.equal(read(user).reference, user.accountReference);
  assert.equal(read(user).showWallet, false);
  for (const status of ['active','paused','inactive']) {
    publishBadges({id:'a',accountReference:'CE10042',marketerStatus:status,marketerCode:'ABC'});
    assert.deepEqual(read(user),{reference:'CE10042',showWallet:true,status});
  }
  publishBadges({id:'a',isMarketer:false});
  assert.equal(read(user).showWallet, false);
});

test('switching accounts, sign out and admin view do not carry over badges', () => {
  publishBadges({id:'a',accountReference:'CE10001',isMarketer:true});
  assert.equal(read({id:'a'}).showWallet,true);
  assert.equal(read({id:'b'}).reference,undefined);
  assert.equal(read(null).showWallet,false);
  publishBadges(null);
  assert.equal(read({id:'a'}).showWallet,false);
});

test('no profile polling, page observation or additional Firestore subscription',async()=>{
  const load = file => readFile(new URL('../src/lib/'+file+'.ts',import.meta.url),'utf8');
  const source = await load('accountReferenceBootstrap') + await load('profileBadges');
  assert.doesNotMatch(source,/setInterval|MutationObserver|querySelector|addEventListener\(['"]click/);
  assert.equal(source.match(/onSnapshot\(/g)?.length,1);
});
