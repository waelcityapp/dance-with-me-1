import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { viewHandler } from '../api/_lib/handlers/ad-views.js';
import { viewState, socialSnapshot } from '../api/_lib/viewState.js';
import { realtimeSocial } from '../api/_lib/realtimeSocial.js';
import { reserveView, observeView } from '../src/lib/viewCounter.ts';

function fixture(environment = 'preview') {
  const ad = { eventDate: '2099-12-02', mediaUrl: 'https://example.test/poster.jpg', creatorId: 'member',
    viewsCount: 40, showViewsCountToAdvertiser: true };
  const records = new Map(Object.entries({
    'events/id': ad, 'users/owner': { isAdmin: true }, 'users/member': { name: 'Sample', accountReference: 'CE42', email: 'hidden' },
    'users/blocked': { isSuspended: true }, 'users/bob': {}, 'ad_reports/id/public/views': { delta: 7 },
    'preview_pwa_accounts/member': { installedAt: null },
  }));
  const ref = path => ({ path, collection: key => ref(path + '/' + key), doc: key => ref(path + '/' + key),
    get: async () => ({ readTime:{seconds:1000000000,nanoseconds:0}, data: () => records.get(path), exists: records.has(path), get: k => records.get(path)?.[k] }) });
  const db = { collection: ref, getAll: (...refs) => Promise.all(refs.filter(r => r.path).map(r => r.get())) };
  const totals = { guests: 0, members: 0 };
  const rows = new Map();
  const roles = new Map();
  const handler = viewHandler({ environment, database: () => db,
    saveRole: async (uid,preview,allowed)=>roles.set(uid,allowed),
    verify: async req => ({uid:req.headers.authorization}), unlocked: async (_,actor) => actor.uid === 'owner',
    social: async (_,edition,preview,uid) => {
      assert.equal(preview,environment === 'preview');
      return {
        async view() {
          if (uid && !roles.get(uid)) return 403;
          if (edition !== (preview ? ad.previewEdition : ad.edition)) return 409;
          if (ad.isPaused) return 410;
          if (!uid) { totals.guests++; return 204; }
          totals.members++;
          rows.set(uid, {uid, count:(rows.get(uid)?.count || 0)+1,last:123});
          return 204;
        },
        viewTotals: () => totals, viewers: () => ({unique: rows.size,rows:[...rows.values()],next:null}),
      };
    },
  });
  async function send(authorization, action='view', extra={}, headers={}) {
    const res = {code:200,setHeader(){},status(n){this.code=n;return this},end(){},json(value){this.value=value}};
    await handler({ method:'POST', headers:{authorization, 'sec-fetch-site':'same-origin',
      cookie:'__Host-cityeve-panel='+'a'.repeat(64), ...headers},
      body:{eventId:'id',requestId:randomUUID(),action,...extra}},res);
    return [res.code,res.value];
  }
  return {send,ad,records,totals,rows};
}

test('historical baseline plus delta preserved separately from distinct members and guests',async()=>{
  const {send,ad}=fixture();
  assert.equal((await send('member','session'))[0],204);
  assert.equal((await send())[0],204);
  for (let i=0;i<2;i++) assert.equal((await send('member','view',{uid:'bob'}))[0],204);
  assert.deepEqual(await send('member','total'),[200,{total:50}]);
  assert.deepEqual(await send('owner','viewers'),[200,{history:47,preview:true,guests:1,members:2,unique:1,total:50,
    items:[{count:2,last:123,name:'Sample',reference:'CE42',installed:true}],next:null}]);
  assert.equal(ad.viewsCount,40);
});
test('viewers require administrator profile and current panel proof; advertiser only gets allowed total',async()=>{
  const {send,ad}=fixture();
  assert.equal((await send(undefined,'viewers'))[0],401);
  for (const uid of ['member','bob','blocked']) assert.equal((await send(uid,'viewers'))[0],403);
  assert.equal((await send('owner','viewers',{}, {cookie:''}))[0],423);
  assert.equal((await send('bob','total'))[0],403);
  ad.showViewsCountToAdvertiser=false;
  assert.equal((await send('member','total'))[0],403);
});
test('rejects admins, blocked profiles, prefetch, replay and wrong editions',async()=>{
  const {send,ad,totals}=fixture();
  for(const id of ['owner','blocked','member']) assert.equal((await send(id,'session'))[0],204);
  for (const uid of ['owner','blocked']) assert.equal((await send(uid))[0],403);
  assert.equal((await send(undefined,'view',{}, {purpose:'prefetch'}))[0],400);
  assert.equal((await send(undefined,'view',{}, {'sec-fetch-site':'cross-site'}))[0],403);
  const requestId=randomUUID();
  assert.equal((await send('member','view',{requestId}))[0],204);
  assert.equal((await send('member','view',{requestId}))[0],409);
  ad.previewEdition='a'.repeat(32);
  assert.equal((await send('member'))[0],409);
  ad.isPaused=true;
  assert.equal((await send('member','view',{edition:ad.previewEdition}))[0],410);
  assert.deepEqual(totals,{guests:0,members:1});
});
test('one private atomic RTDB patch per visit and deletion of edition and parent',async t=>{
  const env={VERCEL_ENV:'',GCLOUD_PROJECT:'demo-cityeve-ad-reports',FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9105'};
  const prev={...process.env};
  Object.assign(process.env,env);
  t.after(()=>{for (const k of Object.keys(env)) if(prev[k]===undefined)delete process.env[k];else process.env[k]=prev[k]});
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url.host,'127.0.0.1:9105');
    if(url.pathname.includes('.settings'))return Response.json({rules:{'.read':false,'.write':false}});
    if(url.pathname.endsWith('/viewState.json'))return Response.json({edition:'original',until:Date.now()+60000,checkedAt:Date.now()});
    if(url.pathname.includes('/viewerRoles/'))return Response.json({allowed:true});
    calls.push([url.pathname,opts.method,opts.body && JSON.parse(opts.body)]);
    if(opts.method==='GET'){
      const start=url.searchParams.has('startAt')?19:0;
      return Response.json(Object.fromEntries(Array.from({length:21-start},(_,i)=>[String(i+start).padStart(64,'0'),{count:1}])));
    }
    return Response.json(null);
  });
  const member=await realtimeSocial('id',undefined,true,'member');
  await member.view();
  await (await realtimeSocial('id',undefined,true)).view();
  assert.equal(calls.length,2);
  assert.match(calls[0][0],/^\/cityeve\/engagementPreview\/[a-f0-9]{64}\/views_original.json$/);
  assert.equal(calls[0][1],'PATCH');
  assert.equal(calls[0][2]['totals/members']['.sv'].increment,1);
  assert.ok(Object.values(calls[0][2]).includes('member'));
  assert.deepEqual(calls[1][2],{'totals/guests':{'.sv':{increment:1}}});
  const first=await member.viewers();
  assert.equal(first.unique,21);
  assert.equal(first.rows.length,20);
  assert.equal((await member.viewers(first.next)).rows.length,1);
  await member.remove();
  assert.equal(calls.at(-1)[0],calls[0][0]);
  await member.remove(true);
  assert.match(calls.at(-1)[0],/engagementPreview\/[a-f0-9]{64}\.json$/);
});
test('tab reservations persist across reload, across surfaces, and separate accounts',()=>{
  const storage={getItem:k=>k.endsWith('old'),setItem(){}};
  assert.equal(reserveView('old',storage),false);
  assert.equal(reserveView('member',storage),true);
  assert.equal(reserveView('member',storage),false);
  assert.equal(reserveView('other',storage),true);
});
test('requires 50 percent for two continuous foreground seconds and cancels on detach',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let notify,views=0;
  const doc=Object.assign(new EventTarget(),{visibilityState:'visible',elementFromPoint:()=>node});
  const node={isConnected:true,contains:x=>x===node,getBoundingClientRect:()=>({left:0,right:40,top:0,bottom:50})};
  Object.assign(globalThis,{document:doc,innerWidth:100,innerHeight:100,
    IntersectionObserver:class {constructor(fn){notify=ratio=>fn([{isIntersecting:ratio>0,intersectionRatio:ratio}])}observe(){}disconnect(){}}});
  t.after(()=>{for(const k of ['document','innerWidth','innerHeight','IntersectionObserver'])delete globalThis[k]});
  observeView(node,()=>views++);
  notify(.49);t.mock.timers.tick(3000);notify(.5);t.mock.timers.tick(1999);
  notify(.1);notify(.75);t.mock.timers.tick(1000);
  doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));t.mock.timers.tick(3000);
  doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));t.mock.timers.tick(1999);
  assert.equal(views,0);t.mock.timers.tick(1);assert.equal(views,1);
  const stop=observeView(node,()=>views++);
  notify(1);stop();t.mock.timers.tick(2500);assert.equal(views,1);
});

test('real recording handler never opens Firestore, including rejection and concurrent purge',async t=>{
  const env={VERCEL_ENV:'',GCLOUD_PROJECT:'demo-cityeve-ad-reports',FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9105'};
  const prev={...process.env};
  Object.assign(process.env,env);
  t.after(()=>{for(const k of Object.keys(env)) if(prev[k]===undefined)delete process.env[k];else process.env[k]=prev[k]});
  let dbCalls=0, writes=0, deleted=0, allowed=true, state=null, retiring=false, deny=false;
  const handler=viewHandler({environment:'preview',database(){dbCalls++;throw Error('unexpected Firestore')},
    verify:async req=>({uid:req.headers.authorization})});
  const now=Date.now();
  const active={eventDate:'2099-12-02',mediaUrl:'https://example.test/photo.jpg'};
  const snapshot=(ad,ms=now)=>({id:'id',readTime:{seconds:Math.floor(ms/1000),nanoseconds:(ms%1000)*1e6},data:()=>ad});
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url.host,'127.0.0.1:9105');
    if(url.pathname.includes('.settings'))return Response.json({rules:{'.read':false,'.write':false}});
    if(!url.pathname.startsWith('/cityeve/engagementPreview/')) throw Error('wrong environment');
    if(url.pathname.includes('/viewerRoles/'))return Response.json({allowed});
    if(url.pathname.endsWith('/viewState.json')){
      if(deny)throw Error('connection');
      if(opts.method==='PUT'){
        assert.equal(opts.headers['if-match'],'old');
        state=JSON.parse(opts.body);
      }
      return Response.json(state,{headers:{etag:'old'}});
    }
    if(opts.method==='PATCH'){
      writes++;
      if(retiring) state=null;
    }
    if(opts.method==='DELETE') deleted++;
    return Response.json(null);
  });
  const store=await realtimeSocial('id',undefined,true);
  const send=async(uid,edition)=>{
    const res={setHeader(){},status(n){this.code=n;return this},end(){},json(){}};
    await handler({method:'POST',headers:{authorization:uid,'sec-fetch-site':'same-origin'},
      body:{eventId:'id',edition,action:'view',uid:'forged',active:true,requestId:randomUUID()}},res);
    return res.code;
  };
  assert.equal(await send(),425);
  await store.syncViews(viewState(snapshot(active),true));
  assert.equal(await send(),204);
  assert.equal(await send('member'),204);
  assert.equal(await (await realtimeSocial('id',undefined,true,'member')).view(2000000000),425);
  allowed=false;
  assert.equal(await send('blocked'),403);
  allowed=true;
  assert.equal(await send('member','a'.repeat(32)),409);
  await store.syncViews(viewState(snapshot({...active,isPaused:true},now+1000),true));
  await store.syncViews(viewState(snapshot(active,now-1000),true));
  assert.equal(await send(),410);
  await store.syncViews(viewState(snapshot(active,now+1800),true));
  await store.syncViews(viewState(snapshot({...active,isPaused:true},now+1500),true));
  assert.ok(state.until > now);
  state.checkedAt=now-300000;
  assert.equal(await send(),425);
  state.checkedAt=now;
  state.until=now-100;
  assert.equal(await send(),410);
  deny=true;
  assert.equal(await send(),503);
  deny=false;
  assert.equal(writes,2);
  await store.syncViews(viewState(snapshot(active,now+2000),true));
  retiring=true;
  assert.equal(await send('member'),410);
  assert.equal(deleted,1);
  assert.equal(await send(),425);
  assert.equal(dbCalls,0);
});

test('the live social snapshot forwards lifecycle changes in order and detaches',async()=>{
  let emit,closed=false;
  const updates=[];
  const event={onSnapshot(next){emit=next;return ()=>{closed=true}}};
  const watcher=socialSnapshot(event,true,async snapshot=>updates.push(snapshot));
  emit('active');
  assert.equal(await watcher.initial,'active');
  emit('paused');emit('deleted');
  await watcher.close();
  assert.deepEqual(updates,['active','paused','deleted']);
  assert.ok(closed);
});

test('synchronization cannot be used by a member to grant a role or modify an ad',async()=>{
  const {send}=fixture();
  assert.equal((await send('member','sync',{active:true}))[0],403);
  assert.equal((await send('member','session',{target:'owner',allowed:true}))[0],403);
  assert.equal((await send(undefined,'session'))[0],401);
  assert.equal((await send('blocked','session',{allowed:true}))[0],204);
  assert.equal((await send('blocked'))[0],403);
});

test('production ignores preview editions and installation data, retaining the legacy total', async () => {
  const {send, ad} = fixture('production');
  ad.previewEdition = 'a'.repeat(32);
  assert.equal((await send('member', 'session'))[0], 204);
  assert.equal((await send('member', 'view', {edition: ad.previewEdition}))[0], 409);
  assert.equal((await send('member'))[0], 204);
  const [status, report] = await send('owner', 'viewers');
  assert.equal(status, 200);
  assert.equal(report.preview, false);
  assert.equal(report.history, 47);
  assert.equal(report.total, 48);
  assert.equal(report.items[0].installed, false);
});
