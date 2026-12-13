import {getAdminDb} from '../api/_lib/firebaseAdmin.js';
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve' &&
   process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith('Authorized reference maintenance 93bc1ad6')) {
const db=getAdminDb();
try {
 const users=db.collection('users').select('accountReference','createdAt','email');
 const counter=db.doc('system_counters/user_account_reference');
 const owner=(process.env.ADMIN_EMAIL||'waelvts@gmail.com').toLowerCase();
 function inspect(snapshot) {
  const rows=snapshot.docs.map(d=>({ref:d.ref,number:String(d.get('accountReference')||'').trim(),owner:d.get('email')?.toLowerCase()===owner,time:d.get('createdAt')?.toMillis?.()?? Date.parse(d.get('createdAt'))})).sort((a,b)=>(a.time||Infinity)-(b.time||Infinity));
  let max=10000;const seen=new Map(),empty=[],duplicates=[];
  for(const r of rows){
   if(r.owner!== (r.number==='CE1000'))throw Error('owner');
   if(!r.number){empty.push(r);continue}
   if(!r.owner&&!/^CE\d{5,}$/.test(r.number)) throw Error('format');
   if(seen.has(r.number)){
    if(!(seen.get(r.number).time<r.time)) throw Error('dates');
    duplicates.push(r)
   }else seen.set(r.number,r);
   max=Math.max(max,Number(r.number.slice(2)))
  }
  if(!seen.has('CE1000')||!Number.isSafeInteger(max+5))throw Error('invalid');
  return {empty,duplicates,max}
 }
 const updated=await db.runTransaction(async tx=>{
  const c=await tx.get(counter), snap=await tx.get(users);
  const {empty,duplicates,max}=inspect(snap);
  if(snap.size!==40||empty.length!==4||duplicates.length!==1||max-Number(c.data()?.lastNumber)!==33)return 0;
  let n=max;const now=new Date().toISOString();
  for(const r of [...duplicates,...empty]){
   tx.update(r.ref,{accountReference:'CE'+(++n),accountReferenceUpdatedAt:now,...(!r.number?{accountReferenceCreatedAt:now}:{})})
  }
  tx.update(counter,{lastNumber:n,updatedAt:now});
  return n-max;
 });
 const after=await users.get(), {empty,duplicates,max}=inspect(after);
 console.log('REFERENCE_CHECK',JSON.stringify({updated,total:after.size,missing:empty.length,duplicates:duplicates.length,counterMatches:(await counter.get()).get('lastNumber')===max}));
} catch(e){console.log('REFERENCE_CHECK stopped',String(e.message).slice(0,12))}finally{await db.terminate()}
}
