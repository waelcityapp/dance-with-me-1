import test from 'node:test';
import assert from 'node:assert/strict';
import { realtimeSocial } from '../api/_lib/realtimeSocial.js';

test('unique shares survive simultaneous writes, old totals and clearing reactions and interest', async t => {
  const env = process.env;
  t.mock.property(process, 'env', {...env, VERCEL_ENV:'', GCLOUD_PROJECT:'demo-cityeve-ad-reports',
    FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9105'});
  let version = 0;
  let state = {counts:{like:0,love:0,fire:0,interested:0}};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.pathname.includes('.settings')) return Response.json({rules:{'.read':false,'.write':false}});
    if (options.method === 'GET') return Response.json(state,{headers:{etag:String(version)}});
    if (options.headers['if-match'] !== String(version)) return new Response(null,{status:412});
    version++;
    state = JSON.parse(options.body);
    return new Response(null);
  });
  const a = await realtimeSocial('ad', undefined, true, 'user-one');
  const b = await realtimeSocial('ad', undefined, true, 'user-two');
  await Promise.all([a.commit('share'), a.commit('share'), b.commit('share')]);
  assert.equal(version, 2);
  assert.equal(state.counts.shares, 2);
  assert.ok(!JSON.stringify(state).includes('user-one'));
  await a.commit('interest',true);
  await a.commit('react','love');
  await a.commit('interest',false);
  await a.commit('react',null);
  const saved = await a.commit('share');
  assert.equal(saved.shares, 2);
  assert.equal(saved.interested, 0);
  assert.equal(saved.love, 0);
  assert.equal(version, 6);
});
