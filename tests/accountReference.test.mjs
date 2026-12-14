import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {getDoc,doc,updateDoc,setDoc} from 'firebase/firestore';
import {admin} from '../api/_lib/firebaseAdmin.js';
import {referenceHandler,allocateReference} from '../api/_lib/handlers/account-reference.js';

const host=process.env.FIRESTORE_EMULATOR_HOST;
const projectId='demo-ce-reference';
let app,db,env;
before(async()=>{
  if (!/^127\.0\.0\.1:\d+$/.test(host)) return;
  env=await initializeTestEnvironment({projectId,firestore:{rules:await fs.readFile('firestore.rules','utf8')}});
  await env.clearFirestore();
  app=admin.initializeApp({projectId},'references');
  db=app.firestore();
});
after(async()=>{await env?.cleanup();await app?.delete()});
const check=(name,fn)=>test(name,{skip:!/^127\.0\.0\.1:\d+$/.test(host)},fn);
const counter='system_counters/user_account_reference';
check('client cannot read or overwrite counter, edit or self-assign a reference',async()=>{
  const client=env.authenticatedContext('old',{email:'u@example.com'}).firestore();
  await db.doc('users/old').set({accountReference:'CE10001',isAdmin:false});
  await assertFails(getDoc(doc(client,counter)));
  await assertFails(setDoc(doc(client,counter),{lastNumber:0}));
  await assertFails(updateDoc(doc(client,'users/old'),{accountReference:'CE10002'}));
  await assertSucceeds(updateDoc(doc(client,'users/old'),{name:'Test'}));
  const pending=env.authenticatedContext('pending',{email_verified:false}).firestore();
  await assertFails(setDoc(doc(pending,'users/pending'),{isAdmin:false}));
  const owner=env.authenticatedContext('unverified',{email:'waelvts@gmail.com',email_verified:false}).firestore();
  await assertFails(getDoc(doc(owner,'users/old')));
  const fresh=env.authenticatedContext('fresh',{email_verified:true}).firestore();
  await assertFails(setDoc(doc(fresh,'users/fresh'),{password:'test'}));
  await assertFails(setDoc(doc(fresh,'users/fresh'),{isAdmin:true}));
  await assertFails(setDoc(doc(fresh,'users/fresh'),{accountReference:'CE10001'}));
  await assertSucceeds(setDoc(doc(fresh,'users/fresh'),{name:'Test',isAdmin:false}));
});
check('no allocation without login, on behalf of another member or before registration',async()=>{
  const invoke=async actor=>{
    const res={status(n){this.code=n;return this},json(){return this.code}};
    return referenceHandler(async()=>actor,()=>db)({method:'POST',body:{userId:'missing'}},res);
  };
  assert.equal(await invoke(null),401);
  assert.equal(await invoke({uid:'old'}),403);
  assert.equal(await invoke({uid:'missing'}),404);
});
check('preserve numbers and skip occupied slots even with a stale counter',async()=>{
  await db.doc(counter).set({lastNumber:10000});
  await db.doc('users/owner').set({accountReference:'CE1000'});
  assert.equal(await allocateReference(db,'old'),'CE10001');
  assert.equal(await allocateReference(db,'owner',true),'CE1000');
  assert.equal(await allocateReference(db,'fresh'),'CE10002');
  assert.equal(await allocateReference(db,'fresh'),'CE10002');
});
check('concurrent new accounts and repeated requests for the same account',async()=>{
  const ids=Array.from({length:8},(_,i)=>'new'+i);
  await Promise.all(ids.map(id=>db.doc('users/'+id).set({name:id})));
  const numbers=await Promise.all([...ids,'new0','new0'].map(id=>allocateReference(db,id)));
  assert.equal(new Set(numbers.slice(0,8)).size,8);
  assert.equal(numbers[0],numbers[8]);
  assert.equal(numbers[0],numbers[9]);
  assert.equal((await db.doc(counter).get()).get('lastNumber'),10010);
});
check('no reset or overwrite on missing counter or legacy collision',async()=>{
  await db.doc('users/legacy').set({accountReference:'CE-10001'});
  await assert.rejects(allocateReference(db,'legacy'),/REFERENCE_REVIEW/);
  await db.doc(counter).delete();
  await db.doc('users/blank').set({name:'Test'});
  await assert.rejects(allocateReference(db,'blank'),/COUNTER_REVIEW/);
});
