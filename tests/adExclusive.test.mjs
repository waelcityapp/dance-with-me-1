import assert from 'node:assert/strict';
import test from 'node:test';
import { adDisplayTier, selectExclusiveAd } from '../shared/adPricing.js';

test('the exclusive banner requires explicit selection and admin creation', () => {
  const rankedVip = { position: 1, adType: 'vip', createdSource: 'admin' };
  const approvedVip = { position: 1, adType: 'vip', createdSource: 'approved_submission', isWeeklyPromo: true };
  const unverified = { position: 1, adType: 'vip', isWeeklyPromo: true };
  const exclusive = { position: 8, adType: 'vip', createdSource: 'admin', isWeeklyPromo: true };
  assert.equal(selectExclusiveAd([]), undefined);
  assert.equal(selectExclusiveAd([rankedVip, approvedVip, unverified]), undefined);
  assert.equal(adDisplayTier(rankedVip), 0);
  assert.equal(selectExclusiveAd([rankedVip, approvedVip, unverified, exclusive]), exclusive);
});

test('paid ads precede free listings even with a legacy featured flag or position', () => {
  const ads = [{ adType: 'free', isFeatured: true, position: 1 }, { adType: 'standard' }, { adType: 'vip' }];
  ads.sort((a, b) => adDisplayTier(a) - adDisplayTier(b));
  assert.deepEqual(ads.map(ad => ad.adType), ['vip', 'standard', 'free']);
});
