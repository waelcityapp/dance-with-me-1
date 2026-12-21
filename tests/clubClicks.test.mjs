import test from 'node:test';
import assert from 'node:assert/strict';
import { handleClub } from '../api/_lib/handlers/club.js';
import { ownerLink, startDay } from '../api/_lib/clubClicks.js';

test('Cairo calendar rolls over on Saturday and the first of the month', () => {
  const time = Date.parse('2026-12-18T22:05:00Z');
  assert.equal(startDay('today',time), '2026-12-19');
  assert.equal(startDay('week',time), '2026-12-19');
  assert.equal(startDay('month',time), '2026-12-01');
  assert.equal(startDay('all',time), '');
  assert.equal(startDay('invalid',time), null);
});

test('club counts separate browsers and accounts and restricts reports to owner', async t => {
  process.env.VERCEL_ENV = 'preview';
  process.env.VERCEL_GIT_COMMIT_REF = 'ai-studio-cityeve';
  process.env.ADMIN_EMAIL = 'owner@example.invalid';
  const rows = new Map();
  const daily = {
    doc: key => key,
    where: (_,op,day) => ({orderBy: () => ({async *stream() {
      for (const row of rows.values()) if (row.day >= day) yield {data: () => row};
    }})}),
  };
  const db = () => ({
    collection: name => ({doc: uid => name === 'users' ?
      {get: () => ({exists:true, data: () => ({name:uid,isAdmin:uid === 'admin'})})} :
      {collection: () => {assert.equal(uid,'preview'); return daily;}}}),
    runTransaction: fn => fn({get: id => ({data: () => rows.get(id)}),set: (id,data) => rows.set(id,data)}),
  });
  const auth = () => ({
    verifyIdToken: uid => ({uid,email:uid+'@example.invalid',email_verified:true}),
    getUserByEmail: () => ({uid:'owner',emailVerified:true}),
  });
  async function call(uid,range,body,marketing) {
    const headers = {host:'test.invalid',origin:'https://test.invalid','x-club-action':body?'visit':'click',
      'x-club-guest':'00000000-0000-4000-8000-000000000000'};
    if (uid) headers.authorization = 'Bearer '+uid;
    const res = {setHeader(){}, status(code){this.code=code;return this;},end(){},json(data){this.data=data;}};
    await handleClub({method:range||marketing?'GET':'POST',body,query:{range,marketing},headers},res,auth,db);
    return res;
  }
  let now = Date.parse('2026-12-20T08:00:00Z');
  t.mock.method(Date,'now',()=>now);
  for (const uid of ['owner','admin','member','member',null]) assert.equal((await call(uid)).code,204);
  now += 86400000;
  await call('member'); await call(null);
  assert.equal((await call(null,'all')).code,401);
  assert.equal((await call('admin','all')).code,403);
  assert.equal((await call('member','all')).code,403);
  assert.equal((await call('owner','today')).data.total,2);
  assert.deepEqual((await call('owner','all')).data,{total:4,guests:1,users:[
    {name:'member',clicks:2,first:now-86400000,last:now},
  ]});
  rows.clear();
  const id='00000000-0000-4000-8000-000000000000';
  const visit={id,source:'cityeve',sections:1,seconds:0,shares:1,sent:1,copies:1,code:id};
  for(const uid of ['owner','admin','member']) assert.equal((await call(uid,null,visit)).code,204);
  assert.equal(rows.size,1);
  await call('member',null,{...visit,seconds:20,sections:3});
  await call(null,null,{...visit,code:null,shares:0,sent:0,copies:0,source:'copy',ref:id,sections:4});
  assert.equal((await call('admin',null,null,'all')).code,403);
  const report=(await call('owner',null,null,'all')).data;
  assert.equal(report.total,2);
  assert.equal(report.seconds,10);
  assert.equal(report.sources.copy,1);
  assert.deepEqual(report.sections,[1,1,1]);
  assert.deepEqual(report.people,[{name:'member',sent:1,visits:1}]);
  const incoming={...visit,ref:ownerLink('owner'),source:'whatsapp',code:null,sent:0,shares:0,copies:0};
  for(const uid of ['owner','admin','visitor','visitor'])await call(uid,null,incoming);
  await call('visitor',null,{...incoming,id:crypto.randomUUID(),source:'facebook'});
  await call(null,null,{...incoming,id:crypto.randomUUID()});
  const after=(await call('owner',null,null,'all')).data;
  assert.equal(after.total,5);
  assert.deepEqual(after.people,report.people);
  assert.equal(after.ownerShares.visits,3);
  assert.equal(after.ownerShares.unique,2);
  assert.deepEqual(after.ownerShares.accounts,[{name:'visitor',visits:2}]);
  assert.deepEqual(after.ownerShares.channels[0],{channel:'whatsapp',visits:2,unique:2});
});
