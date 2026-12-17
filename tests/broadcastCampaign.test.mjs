import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { campaign } from '../api/_lib/broadcastCampaign.js';
import { createPushHandlers } from '../api/_lib/handlers/push.js';
import { isHeaderBroadcast, isLiveBroadcast } from '../shared/publicNotifications.js';

function fixture() {
  const data = new Map();
  let tail = Promise.resolve();
  const db = {
    collection(name) {
      return {
        doc: id => {
          const path = name + '/' + id;
          return { path, get: async () => ({
            exists: data.has(path), data: () => data.get(path), get: key => data.get(path)?.[key],
          }) };
        },
        orderBy() {return this;}, limit(){return this;},
        async get() {
          return {docs: [...data].filter(([key])=>key.startsWith(name+'/')).map(([,v])=>({data:()=>v}))};
        },
      };
    },
    runTransaction(fn) {
      const op = tail.then(async () => {
        const writes = new Map();
        const answer = await fn({
          get: ref => ref.get(), create(ref,value) { assert.ok(!data.has(ref.path)); writes.set(ref.path,value); },
          set: (ref,value)=>writes.set(ref.path,value),
          update: (ref,value)=>writes.set(ref.path,{...data.get(ref.path), ...value}),
        });
        for (const [key,v] of writes) data.set(key,v);
        return answer;
      });
      tail=op.catch(()=>{});
      return op;
    },
  };
  const sends=[];
  const run=(input,options={})=>campaign(db,input,{
    enabled:true, preview:false, count:async()=>2,
    deliver:async payload=>{sends.push(payload);return {totalSubscribers:2, sentCount:1, failCount:1, success:false};}, ...options,
  });
  const base={action:'send',id:randomUUID(),type:'system',mobile:true,titleAr:'عنوان',titleEn:'Title',bodyAr:'رسالة',bodyEn:'Message'};
  return {base,data,run,sends,db};
}

test('one claim, one inbox record and one delivery across simultaneous requests, refresh and retry',async()=>{
  const {base,data,run,sends}=fixture();
  await Promise.all([run(base),run(base),run({...base,id:randomUUID()})]);
  assert.equal(sends.length,1);
  const {record}=await run(base);
  assert.equal(record.state,'complete');
  assert.equal(record.result.failCount,1);
  assert.equal((await run({...base,titleAr:'تغيير'})).error,'KEY_CONFLICT');
  assert.equal((await run({action:'status',id:base.id})).record.result.sentCount,1);
  assert.equal((await run({action:'history'})).items.length,1);
  const notice=data.get('notifications/'+record.tag);
  assert.ok(isHeaderBroadcast(notice) && notice.managedPush);
  assert.equal(sends.length,1);
  const second={...base,id:randomUUID()};
  assert.equal((await run(second)).error,'RECENT');
  await run({...second,confirmPrevious:base.id});
  assert.equal(sends.length,2);
});

test('preview never writes public inbox or production history and bell-only never sends push',async()=>{
  const {base,data,run,sends}=fixture();
  await run(base,{preview:true});
  assert.ok([...data.keys()].every(k=>k.includes('_preview/')));
  assert.equal((await run({action:'history'})).items.length,0);
  const {record}=await run({...base,mobile:false},{enabled:false});
  assert.equal(record.result,null);
  assert.equal(sends.length,1);
  assert.equal((await run({action:'inspect'})).last.id,base.id);
});

test('event language, edition, image and bell isolation; uncertain deliveries never automatically repeat',async()=>{
  const {base,data,run,sends}=fixture();
  data.set('events/abc',{eventRef:3889,edition:'new',contentLangMode:'ar',mediaType:'video',thumbnailUrl:'https://example.test/icon'});
  const ad={...base,eventId:'abc',edition:'new',titleEn:'',bodyEn:''};
  assert.equal((await run({...ad,edition:'old'})).error,'AD_CHANGED');
  assert.equal((await run({...ad,bodyEn:'wrong'})).error,'AD_CHANGED');
  const {record}=await run(ad);
  const notice=data.get('notifications/'+record.tag);
  assert.ok(isLiveBroadcast(notice) && !isHeaderBroadcast(notice));
  assert.equal(sends[0].image,'https://example.test/icon');
  assert.equal(record.eventRef,3889);
  const lost={...base,id:randomUUID()};
  await run(lost,{deliver:async()=>{throw Error('timeout');}});
  assert.equal((await run(lost)).record.state,'unknown');
  assert.equal(sends.length,1);
});

test('campaign handler rejects guests and non-admin accounts before campaign reads',async()=>{
  const {db}=fixture();
  const handler=createPushHandlers({getDb:()=>db,verifyUser:async req=>{if(!req.actor) throw Error();return {uid:'member'};}})['/push-campaigns'];
  const res={status(code){this.code=code;return this;},json(){},end(){}};
  for(const action of ['send','history','inspect','status']){
    await handler({method:'POST',body:{action}},res); assert.equal(res.code,401);
    await handler({method:'POST',actor:true,body:{action}},res); assert.equal(res.code,403);
  }
});

test('real campaign route uses only preview subscriptions and skips shared bell writes', async () => {
  const previous = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV='preview';
  try {
    const { createPushHandlers: previewHandlers } = await import('../api/_lib/handlers/push.js?isolated-test');
    const {db,base,data}=fixture();
    data.set('users/admin',{isAdmin:true});
    for (const name of ['push_subscribers','push_subscribers_preview']) {
      data.set(name+'/device',{language:'en',active:true,subscription:{
        endpoint:'https://fcm.googleapis.com/fcm/send/'+name,
        keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)},
      }});
    }
    const devices=[];
    const route=previewHandlers({
      getDb:()=>db, verifyUser:async()=>({uid:'admin'}),
      getConfig:()=>({enabled:true,broadcast:true,publicKey:'mock',privateKey:'mock'}),
      send:async (device,payload)=>devices.push([device.endpoint,payload.title]),
    })['/push-campaigns'];
    const res={status(code){this.code=code;return this;},json(body){this.body=body;},setHeader(){}};
    await route({method:'POST',body:base},res);
    assert.equal(res.code,200);
    assert.equal(res.body.record.preview,true);
    assert.deepEqual(devices,[['https://fcm.googleapis.com/fcm/send/push_subscribers_preview','Title']]);
    assert.ok(![...data.keys()].some(path=>path.startsWith('notifications/')));
  } finally {
    if (previous===undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV=previous;
  }
});
