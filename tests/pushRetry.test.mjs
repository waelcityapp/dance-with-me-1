import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliverPush} from '../api/_lib/pushRetry.js';

test('each device stops on success and gets at most two retries', async () => {
  const attempts = [0,0,0,0];
  const result = await Promise.allSettled(attempts.map((_,id)=>deliverPush(async()=>{
    if (++attempts[id] <= id) throw {statusCode:503};
  },async()=>{})));
  assert.deepEqual(attempts,[1,2,3,3]);
  assert.equal(result.filter(r=>r.status==='rejected').length,1);
});
test('no retries on permanent errors, ambiguous disconnects or long rate limits', async()=>{
  for(const err of [{statusCode:410},{statusCode:404},{statusCode:403},{code:'ECONNRESET'},{statusCode:429,headers:{'retry-after':'60'}}]){
    let calls=0;
    await assert.rejects(deliverPush(async()=>{calls++;throw err},async()=>{}));
    assert.equal(calls,1);
  }
});
