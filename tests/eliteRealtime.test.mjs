import assert from 'node:assert/strict';
import {openEliteStore} from '../api/_lib/eliteStore.js';
import {test} from 'node:test';

test('Elite preview migration, concurrent updates, day boundaries and referrals',async()=>{
  const key='a'.repeat(64), id='b'.repeat(64), day='2026-12-01', code='12345678-1234-1234-1234-123456789012';
  const legacy={daily:{[day+'_'+key]:{key,day,name:null,first:1,last:1,clicks:2}},
    visits:{[id]:{key,day,name:'A',seconds:20,code}}};
  let streams=0, data={};
  const db=()=>({collection:()=>({doc:()=>({collection:g=>({async *stream(){
    streams++;
    for(const [id,row] of Object.entries(legacy[g])) yield {id,data:()=>row};
  }})})})});
  async function request(path,method,headers,body,params){
    let node=data;
    const parts=path.split('/'), field=parts.pop();
    for(const part of parts) node=method==='PUT'?(node[part]??={}):(node[part]??{});
    const value=node[field]??null, tag=value===null?'null_etag':JSON.stringify(value);
    if(method==='PUT'){
      if(headers['if-match'] && headers['if-match']!==tag) return new Response(null,{status:412});
      node[field]=JSON.parse(body,(_,v)=>v===null?undefined:v);
      return new Response(null,{status:204});
    }
    return Response.json(params?.shallow && value ? Object.fromEntries(Object.keys(value).map(k=>[k,true])) : value,{headers:{etag:tag}});
  }
  const open=()=>openEliteStore(request,'elite',db,'production');
  const [store]=await Promise.all([open(),open()]);
  assert.equal(data.elite.verified,true);
  const count=streams;
  await open();
  assert.equal(streams,count);
  assert.deepEqual(await store.code(code),{key,name:'A'});
  await Promise.all([2000,2000].map(now=>store.click(day,key,null,now)));
  const rows=await Array.fromAsync(store.rows('daily',''));
  assert.equal(rows.length,1);
  assert.equal(rows[0].clicks,3);
  assert.equal(rows[0].name,null);
  await Promise.all([45,30].map(s=>store.visit(id,'2026-12-02',old=>({...old,seconds:Math.max(old.seconds,s)}))));
  assert.deepEqual(await Array.fromAsync(store.rows('visits','')),[{...legacy.visits[id],seconds:45}]);
  assert.deepEqual(await Array.fromAsync(store.rows('visits','2026-12-02')),[]);
  assert.equal(legacy.visits[id].seconds,20);
  data={elite:{ready:true}};
  await assert.rejects(open(),/mismatch/);
  assert.equal(data.elite.verified,undefined);
  data={};
  await openEliteStore(request,'elite',db,'preview');
  assert.equal(data.elite.ready,true);
});
