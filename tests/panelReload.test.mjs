import test from 'node:test';
import assert from 'node:assert/strict';
import {handleUnlock} from '../api/_lib/handlers/admin-unlock.js';

test('only the same signed-in administrator can resume a panel unlock, without renewing its expiry', async t => {
  const prior = process.env.ADMIN_UNLOCK_CODE;
  process.env.ADMIN_UNLOCK_CODE = 'test-unlock';
  t.after(() => {
    if (prior === undefined) delete process.env.ADMIN_UNLOCK_CODE;
    else process.env.ADMIN_UNLOCK_CODE = prior;
  });
  const grants = new Map();
  const profiles = {one:{isAdmin:true}, other:{isAdmin:true}, member:{isAdmin:false}};
  const db = {collection: name => ({doc: uid => ({
    get:async()=>({exists:true,data:()=>name==='users'?profiles[uid]:grants.get(uid)}),
    set:async (value,options)=>grants.set(uid,options?.merge ? {...grants.get(uid),...value} : value),
  })})};
  async function run(body, cookie='', uid='one', auth_time=100) {
    const headers={};
    const res={setHeader:(k,v)=>headers[k]=v,status(n){this.n=n;return this;},
      json(data){return {status:this.n,data,headers}}};
    return handleUnlock({headers:{cookie},method:'POST',body},res,async()=>({uid,auth_time}),()=>db);
  }
  const resume={purpose:'resume_panel'};
  const code='test-unlock';
  assert.equal((await run(resume)).status,403);
  assert.equal((await run({code:'wrong'})).status,401);
  assert.equal((await run({code,purpose:'ad_reports'})).headers['Set-Cookie'],undefined);
  const result=await run({code});
  const raw=result.headers['Set-Cookie'];
  assert.match(raw,/HttpOnly; Secure; SameSite=Strict; Max-Age=900/);
  const cookie=raw.split(';')[0];
  const expires=grants.get('one').panelExpires;
  await run({code,purpose:'ad_reports'});
  assert.equal(grants.get('one').panelExpires,expires);
  assert.equal((await run(resume,cookie)).status,200);
  assert.equal(grants.get('one').panelExpires,expires);
  assert.equal((await run(resume,cookie+'1')).status,403);
  assert.equal((await run(resume,cookie,'member')).status,403);
  assert.equal((await run(resume,cookie,'other')).status,403);
  assert.equal((await run(resume,cookie,'one',101)).status,403);
  profiles.one.isSuspended=true;
  assert.equal((await run(resume,cookie)).status,403);
  profiles.one={isAdmin:false};
  assert.equal((await run(resume,cookie)).status,403);
  profiles.one={isAdmin:true};
  grants.get('one').panelExpires=Date.now()-1;
  assert.equal((await run(resume,cookie)).status,403);
});
