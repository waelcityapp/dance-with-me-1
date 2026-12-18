import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { installationHandler } from '../api/_lib/handlers/installations.js';

function fixture() {
  const preview = new Map(), live = new Map();
  const profiles = {a:{}, b:{}, owner:{isAdmin:true}, suspended:{isAdmin:true,isSuspended:true}};
  const db = {collection(name) {
    if (name === 'users') return {doc:id => ({get:async()=>({data:()=>profiles[id]})})};
    assert.ok(['preview_pwa_accounts','pwa_accounts'].includes(name));
    const records = name === 'preview_pwa_accounts' ? preview : live;
    return {
      doc:id=>({create:async data=>{
        if(records.has(id)) throw Object.assign(Error(),{code:6});
        records.set(id,data);
      }}),
      count:()=>({get:async()=>({data:()=>({count:records.size})})}),
      where(field,op,min){
        assert.deepEqual([field,op,min],['installedAt','>',0]);
        return {count:()=>({get:async()=>({data:()=>({count:[...records.values()].filter(r=>r.installedAt>0).length})})})};
      },
      orderBy(){return this;},
      startAfter(id){this.after=id; return this;},
      limit(n){return {get:async()=>({docs:[...records.keys()].sort().filter(id=>!this.after||id>this.after)
        .slice(0,n).map(id=>({id,createTime:{toMillis:()=>1700000000000},get:key=>records.get(id)[key]}))})};}
    };
  }};
  async function send(uid,body,query={},environment='preview') {
    const handler = installationHandler({environment,database:()=>db,verify:async uid=>({uid})});
    const res={setHeader(){},status(code){this.code=code;return this;},json(value){return [this.code||200,value];}};
    return handler({method:body?'POST':'GET',headers:{authorization:uid?'Bearer '+uid:''},query,body},res);
  }
  return {send,preview,live};
}

test('only administrators can read, users can only register their own account',async()=>{
  const {send,preview,live}=fixture();
  for (const id of ['', 'suspended','a','missing']) assert.ok([401,403].includes((await send(id))[0]));
  assert.equal((await send('suspended',{source:'standalone'}))[0],403);
  assert.equal((await send('a',{source:'prompt'}))[0],400);
  const at=Date.now();
  await Promise.all([1,2].map(()=>send('a',{uid:'b',source:'appinstalled',at})));
  await send('a',{source:'standalone'});
  await send('b',{source:'standalone',at});
  await send('b',{source:'appinstalled',at});
  assert.equal(preview.size,2);
  assert.equal(live.size,0);
  const [code,page]=await send('owner');
  assert.equal(code,200);
  assert.deepEqual(page,{preview:true,total:2,installs:1,items:[{id:'a',installedAt:at,firstSeenAt:null},{id:'b',installedAt:null,firstSeenAt:1700000000000}],next:null});
  assert.equal((await send('owner',null,{},'production'))[1].total,0);
});

test('manual account list is paginated without repeating the last name',async()=>{
  const {send,preview}=fixture();
  for(let i=0;i<55;i++)preview.set('account'+i,{installedAt:null});
  preview.set('account9',{installedAt:Date.now()});
  const first=(await send('owner'))[1];
  const second=(await send('owner',null,{after:first.next}))[1];
  assert.equal(first.total,55);
  assert.equal(first.installs,1);
  assert.equal(first.items.length,50);
  assert.equal(second.next,null);
  assert.equal(new Set([...first.items,...second.items].map(r=>r.id)).size,55);
});

test('legacy flag never blocks standalone recognition or proves that a browser visitor installed', async t=>{
  const {watchInstallation}=await tsImport('../src/lib/installation.ts',import.meta.url);
  const local=new Map([['dwm_pwa_tracked','true']]);
  let standalone=false;
  const target=Object.assign(new EventTarget(), {matchMedia:()=>({matches:standalone})});
  for (const [key,value] of Object.entries({window:target,localStorage:local,navigator:{onLine:true}})) {
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>original ? Object.defineProperty(globalThis,key,original) : delete globalThis[key]);
  }
  local.getItem=local.get.bind(local);local.setItem=local.set.bind(local);
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_,options)=>{
    sent.push([options.headers.Authorization,JSON.parse(options.body)]);
    return Response.json({ok:true});
  });
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const account=uid=>({uid,getIdToken:async()=>uid});
  const auth={currentUser:account('one')};
  let stop=watchInstallation(auth,'one');
  await tick();assert.equal(sent.length,0);stop();
  standalone=true;
  stop=watchInstallation(auth,'one');
  await tick();target.dispatchEvent(new Event('pageshow'));await tick();
  assert.deepEqual(sent,[['Bearer one',{source:'standalone'}]]);
  stop();
  standalone=false;
  auth.currentUser=account('two');
  stop=watchInstallation(auth,'two');
  navigator.onLine=false;
  target.dispatchEvent(new Event('appinstalled'));
  const time=Number(local.get('cityeve:installation:v1:two'));
  auth.currentUser=account('three');navigator.onLine=true;
  target.dispatchEvent(new Event('online'));await tick();
  assert.equal(sent.length,1);
  stop();
  auth.currentUser=account('two');stop=watchInstallation(auth,'two');
  await tick();stop();
  assert.ok(time>0);
  assert.deepEqual(sent[1],['Bearer two',{source:'appinstalled',at:time}]);
  assert.equal(local.get('dwm_pwa_tracked'),'true');
});

test('a fresh install offer supersedes only the device hint and is usable once', async t=>{
  const {createInstallOffer}=await tsImport('../src/lib/installOffer.ts',import.meta.url);
  const flag='dwm_pwa_tracked', account='cityeve:installation:v1:one';
  const local=new Map([[flag,'true'],[account,'done']]);
  let standalone=false, calls=0;
  const target=Object.assign(new EventTarget(),{matchMedia:()=>({matches:standalone})});
  local.getItem=local.get.bind(local);
  local.removeItem=local.delete.bind(local);
  for(const [key,value] of Object.entries({window:target,localStorage:local,navigator:{}})){
    const prev=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>prev?Object.defineProperty(globalThis,key,prev):delete globalThis[key]);
  }
  const offer=createInstallOffer();
  const stop=offer.subscribe(()=>{});
  const available=()=>target.dispatchEvent(Object.assign(new Event('beforeinstallprompt',{cancelable:true}),{
    prompt:async()=>{calls++},userChoice:Promise.resolve({outcome:'dismissed'})
  }));
  assert.equal(offer.snapshot().installed,true);
  assert.equal(available(),false);
  assert.equal(offer.snapshot().installed,false);
  assert.equal(local.has(flag),false);
  assert.equal(local.get(account),'done');
  await Promise.all([offer.request(),offer.request()]);
  assert.equal(calls,1);
  assert.equal(offer.snapshot().installed,false);
  available();
  target.dispatchEvent(new Event('appinstalled'));
  assert.deepEqual(offer.snapshot(),{installed:true,prompt:null});
  standalone=true;
  available();
  assert.deepEqual(offer.snapshot(),{installed:true,prompt:null});
  stop();
  standalone=false;
  assert.equal(available(),true);
});

test('old accounts keep their original record through reinstall, next page and a second device',async()=>{
  const {send,preview}=fixture();
  for(let i=0;i<50;i++)preview.set('0'+i,{installedAt:1700000000000});
  const original={installedAt:null};
  preview.set('a',original);
  await send('a',{source:'standalone'});
  await send('a',{source:'appinstalled',at:Date.now()});
  const page=(await send('owner'))[1];
  assert.equal(page.total,51);
  assert.equal(page.installs,50);
  assert.equal(preview.get('a'),original);
  const more=(await send('owner',null,{after:page.next}))[1];
  assert.deepEqual(more.items,[{id:'a',installedAt:null,firstSeenAt:1700000000000}]);
});
