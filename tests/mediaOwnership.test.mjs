import test from 'node:test';
import assert from 'node:assert/strict';
import { v2 as cloudinary } from 'cloudinary';
import { cloudinarySettings, isOwnedAdMedia, isOwnedAsset, makeAdMediaPublicId, makeOwnedPublicId, parseCloudinaryAsset } from '../api/_lib/lifecycleMedia.js';
import { resolvePurgeMedia } from '../api/_lib/handlers/cleanup-expired-ads.js';

const config = { cloudName: 'qa-cloud', apiKey: 'provider-key', secret: 'old-provider-secret',
  ownershipSecret: 'independent-ownership-secret-0123456789' };
const nonce = '02bd795f-df77-48fe-b11b-001122334455';
const assetFor = (publicId, type = 'image') => parseCloudinaryAsset(`https://res.cloudinary.com/${config.cloudName}/${type}/upload/v12/${publicId}.${type === 'video' ? 'mp4' : 'jpg'}`, config.cloudName);
for (const type of ['image', 'video']) {
  test(`new ${type} ownership survives provider-key rotation and rejects different ads/scopes`, () => {
    const id = makeAdMediaPublicId('ad', 'ad-one', config.ownershipSecret, nonce, type);
    const asset = assetFor(id, type);
    assert.ok(asset.publicId.startsWith('cityeve-managed/v3/ad/'));
    assert.equal(isOwnedAdMedia(asset, 'ad', 'ad-one', config), true);
    const rotated = { ...config, secret: 'rotated-provider-secret', apiKey: 'rotated-provider-key' };
    assert.equal(isOwnedAdMedia(asset, 'ad', 'ad-one', rotated), true);
    assert.equal(isOwnedAdMedia(asset, 'ad', 'ad-two', rotated), false);
    assert.equal(isOwnedAdMedia(asset, 'ad-receipt', 'ad-one', rotated), false);
    assert.equal(isOwnedAdMedia(assetFor(id, type === 'image' ? 'video' : 'image'), 'ad', 'ad-one', rotated), false);
    const upload = { public_id: id, timestamp: 123, overwrite: false };
    assert.notEqual(cloudinary.utils.api_sign_request(upload, config.secret), cloudinary.utils.api_sign_request(upload, rotated.secret));
    assert.equal(makeAdMediaPublicId('ad', 'ad-one', rotated.ownershipSecret, nonce, type), id);
  });
}

test('new owner-bound receipt proof survives provider rotation and rejects another owner', () => {
  const asset = assetFor(makeOwnedPublicId('booking-receipt', 'buyer', config.ownershipSecret, nonce));
  const rotated = { ...config, secret: 'another-cloudinary-key' };
  assert.equal(isOwnedAsset(asset, 'booking-receipt', 'buyer', rotated), true);
  assert.equal(isOwnedAsset(asset, 'booking-receipt', 'other-buyer', rotated), false);
});

test('non-V3 media cannot establish ownership or be deleted', async () => {
  for (const id of ['cityeve-managed/ad/old', 'cityeve-managed/v2/ad/old', 'unmanaged']) {
    const asset = assetFor(id);
    assert.equal(isOwnedAsset(asset, 'booking-receipt', 'buyer', config), false);
    for (const scope of ['ad', 'ad-receipt']) {
      assert.equal(isOwnedAdMedia(asset, scope, 'ad-one', config), false);
      const file = { url: 'https://res.cloudinary.com/qa-cloud/image/upload/v12/' + id + '.jpg', scope, adId: 'ad-one' };
      await assert.rejects(resolvePurgeMedia([file], new Set(), () => assert.fail('unexpected lookup'), config), /AD_ASSET_OWNERSHIP_UNVERIFIED/);
    }
  }
});

test('a compromised provider key cannot mint new ownership proof', () => {
  const attacker = assetFor(makeAdMediaPublicId('ad', 'ad-one', 'known-compromised-cloudinary-secret-012345', nonce));
  assert.equal(isOwnedAdMedia(attacker, 'ad', 'ad-one', config), false);
  assert.equal(isOwnedAdMedia(attacker, 'ad', 'ad-one', { ...config, secret: 'known-compromised-cloudinary-secret-012345' }), false);
  assert.equal(isOwnedAdMedia(attacker, 'ad', 'ad-one', { ...config, ownershipSecret: config.secret }), false);
});

test('new uploads fail closed without an independent sufficiently long ownership key', () => {
  assert.throws(() => makeAdMediaPublicId('ad', 'ad-one', undefined), /MEDIA_OWNERSHIP_CONFIG_INVALID/);
  assert.throws(() => makeAdMediaPublicId('ad', 'ad-one', 'short'), /MEDIA_OWNERSHIP_CONFIG_INVALID/);
});

test('only unshared V3 media can be purged', async () => {
  const asset = assetFor(makeAdMediaPublicId('ad', 'ad-one', config.ownershipSecret, nonce));
  const url = `https://res.cloudinary.com/qa-cloud/image/upload/v12/${asset.publicId}.jpg`;
  const file = { url, adId: 'ad-one', owner: 'user-one', scope: 'ad' };
  let reads = 0;
  await assert.rejects(resolvePurgeMedia([file], new Set(['events/one']), async () => {
    reads++; return new Map([[asset.key, new Set(['events/one', 'events/other'])]]);
  }, config), /AD_ASSET_SHARED/);
  assert.equal(reads, 1);
  const plan = await resolvePurgeMedia([file], new Set(['events/one']), async () => new Map([[asset.key, new Set(['events/one'])]]), config);
  assert.equal(plan.media.length, 1);
});

test('server configuration never falls back to the provider secret for ownership', () => {
  const keys = ['MEDIA_OWNERSHIP_SECRET', 'CLOUDINARY_API_SECRET'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    delete process.env.MEDIA_OWNERSHIP_SECRET;
    process.env.CLOUDINARY_API_SECRET = 'provider-secret-01234567890123456789';
    assert.equal(cloudinarySettings().ownershipSecret, undefined);
    process.env.MEDIA_OWNERSHIP_SECRET = process.env.CLOUDINARY_API_SECRET;
    assert.throws(cloudinarySettings, /MEDIA_OWNERSHIP_CONFIG_INVALID/);
    process.env.MEDIA_OWNERSHIP_SECRET = config.ownershipSecret;
    assert.equal(cloudinarySettings().ownershipSecret, config.ownershipSecret);
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  }
});
