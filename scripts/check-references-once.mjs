import {getAdminDb} from '../api/_lib/firebaseAdmin.js';
if (process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve') {
 try {
 const db=getAdminDb();
 const users=await db.collection('users').select('accountReference','email','createdAt').get();
 const counter=await db.doc('system_counters/user_account_reference').get();
 const seen=new Set();let ownerCorrect=0,dupIsOwner=false,missingWithEmail=0,duplicateHasDates=false;let duplicates=0,missing=0,invalid=0,legacy=0,max=10000;
 users.forEach(d=>{
 const value=String(d.get('accountReference')||'').trim();
 if(!value) {missing++;if(d.get('email'))missingWithEmail++;return}
 if(!/^CE-?\d{5,}$/.test(value)&&value!=='CE1000') invalid++;
 if(value.includes('-'))legacy++;
 const key=value.replace('-','');
 if(key==='CE1000'&&d.get('email')?.toLowerCase()===(process.env.ADMIN_EMAIL||'waelvts@gmail.com').toLowerCase())ownerCorrect++;
 if(seen.has(key)){duplicates++;dupIsOwner=key==='CE1000';duplicateHasDates=users.docs.filter(row=>row.get('accountReference')===key).every(row=>!!row.get('createdAt'));}
 seen.add(key);max=Math.max(max,Number(key.slice(2))||0);
 });
 console.log('REFERENCE_CHECK',JSON.stringify({ownerCorrect,dupIsOwner,duplicateHasDates,missingWithEmail,delta:max-Number(counter.data()?.lastNumber),users:users.size,duplicates,missing,invalid,legacy,counterExists:counter.exists,caughtUp:Number(counter.data()?.lastNumber)>=max,defaultDB:!process.env.FIREBASE_DATABASE_ID||process.env.FIREBASE_DATABASE_ID==='(default)'}));
 await db.terminate()
 }catch(e){ console.log('REFERENCE_CHECK failed',Number(e.code)||'config') }
}
