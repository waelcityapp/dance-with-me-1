import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tsImport } from 'tsx/esm/api';
import { admin } from '../api/_lib/firebaseAdmin.js';
const {createViewSession,commitView,viewPath} = await tsImport('../src/lib/viewCounter.ts',import.meta.url);

test('one reservation across banner, card and details; baseline never compounded',async()=>{
  let requests=0, updates=0;
  const session=createViewSession(async()=>{requests++;return 7});
  const unsubscribe=session.subscribe('a',()=>updates++);
  await Promise.all(['a','a','a'].map(id=>session.visit(id)));
  assert.equal(requests,1);
  assert.equal(updates,1);
  assert.equal(session.total('a',1500),1507);
  assert.equal(session.total('a',1501),1508);
  assert.equal(session.total('other',200),200);
  unsubscribe();
});
test('a lost response never retries the same increment or resets history',async()=>{
  let calls=0;
  const session=createViewSession(async()=>{calls++;throw Error('network')});
  await assert.rejects(session.visit('a'),/network/);
  await session.visit('a');
  assert.equal(calls,1);
  assert.equal(session.total('a',123),123);
});
test('normal view uses one direct Firestore commit with no Vercel requests',async t=>{
  const send=t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(new URL(url).origin,'https://firestore.googleapis.com');
    assert.equal(init.method,'POST');
    const {writes}=JSON.parse(init.body);
    assert.equal(writes.length,1);
    assert.ok(writes[0].update.name.endsWith('/ad_reports/a/public/views'));
    return Response.json({writeResults:[{transformResults:[{integerValue:'8'}]}]});
  });
  assert.equal(await commitView('https://firestore.googleapis.com','demo-ce-views','a','demo-key'),8);
  assert.equal(send.mock.callCount(),1);
});

const host=process.env.FIRESTORE_EMULATOR_HOST;
test('simultaneous views leave event and advertiser data untouched and reject overwrites',
  {skip:!/^127\.0\.0\.1:\d+$/.test(host)},async t=>{
    const project='demo-ce-views';
    const app=admin.initializeApp({projectId:project},project);
    t.after(()=>app.delete());
    const db=app.firestore(), id=randomUUID(), origin='http://'+host;
    const event=db.doc('events/'+id);
    const report=db.doc('ad_reports/'+id);
    const daily=report.collection('days').doc('2026-12-13');
    await event.set({viewsCount:1500});
    await report.set({campaigns:{sample:{name:'test'}}});
    await daily.set({facebook_paid_visit:33,google_whatsapp:4});
    const snapshots=()=>Promise.all([event,report,daily].map(async ref=>(await ref.get()).updateTime.toMillis()));
    const before=await snapshots();
    const results=await Promise.all(Array.from({length:12},()=>commitView(origin,project,id,'demo-key')));
    assert.deepEqual(results.sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i+1));
    assert.deepEqual(await snapshots(),before);
    assert.equal((await db.doc(viewPath(id)).get()).get('delta'),12);
    const url=origin+'/v1/projects/'+project+'/databases/(default)/documents/';
    const overwrite=await fetch(url+viewPath(id),{method:'PATCH',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({fields:{delta:{integerValue:'999'}}})});
    assert.equal(overwrite.status,403);
    assert.equal((await fetch(url+daily.path)).status,403);
    await assert.rejects(commitView(origin,project,'absent','demo-key'),/403/);
  });
