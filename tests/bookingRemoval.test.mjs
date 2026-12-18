import test from 'node:test';
import assert from 'node:assert/strict';
import { handleBooking } from '../api/_lib/handlers/bookings.js';
import { admin } from '../api/_lib/firebaseAdmin.js';

function fixture(extra = {}) {
  const record = { userId:'buyer', status:'approved', specialCode:'00105', ...extra };
  const deleted = [];
  const snap = () => ({exists:true, data:()=>record});
  const db = {
    collection:name=>({doc:id=>({path:name+'/'+id, get:async()=>name==='users'
      ? {data:()=>({isAdmin:id==='owner'})} : snap()})}),
    runTransaction:fn=>fn({
      get:async()=>snap(),
      update(ref,patch){
        assert.equal(ref.path,'bookings/ticket');
        for(const [key,value] of Object.entries(patch)){
          if(admin.firestore.FieldValue.delete().isEqual(value)) delete record[key];
          else record[key]=value;
        }
      },
      delete:ref=>deleted.push(ref.path),
    }),
  };
  const send=(uid,action)=>handleBooking(
    {method:'POST',body:{action,booking:{id:'ticket',status:'cancelled',specialCode:'999'}}},
    {status:code=>({json:()=>code})},async()=>({uid}),()=>db
  );
  return {record,deleted,send};
}

test('cancelling a ticket removes its code in the same write without touching its receipt',async()=>{
  const {record,send}=fixture({receiptImage:'retained'});
  assert.equal(await send('other','save'),403);
  assert.equal(record.specialCode,'00105');
  assert.equal(await send('buyer','save'),200);
  assert.equal(record.status,'cancelled');
  assert.equal(record.receiptImage,'retained');
  assert.equal('specialCode' in record,false);
});

test('owner and administrator deletions strip codes immediately while retaining either receipt field',async()=>{
  for(const uid of ['buyer','owner']) for(const field of ['receiptUrl','receiptImage']){
    const {record,send,deleted}=fixture({[field]:'retained'});
    assert.equal(await send('other','delete'),403);
    assert.equal(record.specialCode,'00105');
    assert.equal(await send(uid,'delete'),200);
    assert.ok(record.deletedFromBookingsAt);
    assert.equal(record[field],'retained');
    assert.equal('specialCode' in record,false);
    assert.deepEqual(deleted,[]);
  }
});

test('deletion without a receipt removes both the ticket and its scope',async()=>{
  const {deleted,send}=fixture();
  assert.equal(await send('buyer','delete'),200);
  assert.deepEqual(deleted,['booking_ticket_scopes/ticket','bookings/ticket']);
});
