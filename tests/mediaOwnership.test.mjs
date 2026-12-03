import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { cloudinarySettings, isAdBoundMedia, isOwnedAdMedia, isOwnedAsset, makeAdMediaPublicId, makeOwnedPublicId, parseCloudinaryAsset } from '../api/_lib/lifecycleMedia.js';
import { resolvePurgeMedia } from '../api/_lib/handlers/cleanup-expired-ads.js';

const config = { cloudName: 'qa-cloud', apiKey: 'provider-key', secret: 'old-provider-secret',
  ownershipSecret: 'independent-ownership-secret-0123456789', legacyBindings: [] };
const nonce = '02bd795f-df77-48fe-b11b-001122334455';
const assetFor = (publicId, type = 'image') => parseCloudinaryAsset(`https://res.cloudinary.com/${config.cloudName}/${type}/upload/v12/${publicId}.${type === 'video' ? 'mp4' : 'jpg'}`, config.cloudName);
const binding = (asset, scope, ownerId) => ({ cloudName: config.cloudName, publicId: asset.publicId, type: asset.type, scope, ownerId });
function oldId(scope, owner, version = 2, idNonce = nonce) {
  const mac = createHmac('sha256', config.secret).update(JSON.stringify([scope, owner, idNonce])).digest('hex').slice(0, 32);
  const ownerHash = createHash('sha256').update(owner).digest('hex').slice(0, 24);
  return version === 2 ? `cityeve-managed/v2/${scope}/${ownerHash}/${idNonce}-${mac}` : `cityeve-managed/${scope}/${idNonce}-${mac}`;
}

for (const type of ['image', 'video']) {
  test(`new ${type} ownership survives provider-key rotation and rejects different ads/scopes`, () => {
    const id = makeAdMediaPublicId('ad', 'ad-one', config.ownershipSecret, nonce, type);
    const asset = assetFor(id, type);
    assert.equal(isAdBoundMedia(asset), true);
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

for (const version of [1, 2]) {
  test(`legacy v${version} requires independently approved exact binding and survives provider rotation`, () => {
    const owner = version === 1 ? 'buyer' : 'ad-one';
    const scope = version === 1 ? 'booking-receipt' : 'ad';
    const asset = assetFor(oldId(scope, owner, version));
    const verify = version === 1 ? isOwnedAsset : isOwnedAdMedia;
    assert.equal(verify(asset, scope, owner, config), false);
    const verified = { ...config, legacyBindings: [binding(asset, scope, owner)] };
    assert.equal(verify(asset, scope, owner, verified), true);
    assert.equal(verify(asset, scope, owner, { ...verified, secret: 'new-provider-secret' }), true);
    assert.equal(verify(asset, scope, 'another-owner', verified), false);
    assert.equal(verify(assetFor(asset.publicId, 'video'), scope, owner, verified), false);
    const forged = assetFor(oldId(scope, owner, version, '99bd795f-df77-48fe-b11b-001122334455'));
    assert.equal(verify(forged, scope, owner, verified), false);
  });
}

test('a forged v3 MAC cannot be allowlisted as a legacy asset', () => {
  const asset = assetFor(makeAdMediaPublicId('ad', 'ad-one', 'attacker-owned-signing-key-0123456789', nonce));
  assert.equal(isOwnedAdMedia(asset, 'ad', 'ad-one', { ...config, legacyBindings: [binding(asset, 'ad', 'ad-one')] }), false);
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

test('legacy shared assets and unapproved forged media cannot be purged', async () => {
  const asset = assetFor(oldId('ad', 'ad-one'));
  const url = `https://res.cloudinary.com/qa-cloud/image/upload/v12/${asset.publicId}.jpg`;
  const file = { url, adId: 'ad-one', owner: 'user-one', scope: 'ad' };
  let reads = 0;
  await assert.rejects(resolvePurgeMedia([file], new Set(['events/one']), async () => { reads++; return new Map(); }, config), /AD_ASSET_OWNERSHIP_UNVERIFIED/);
  assert.equal(reads, 0);
  const approved = { ...config, legacyBindings: [binding(asset, 'ad', 'ad-one')] };
  await assert.rejects(resolvePurgeMedia([file], new Set(['events/one']), async () => {
    reads++; return new Map([[asset.key, new Set(['events/one', 'events/other'])]]);
  }, approved), /AD_ASSET_SHARED/);
  assert.equal(reads, 1);
  const plan = await resolvePurgeMedia([file], new Set(['events/one']), async () => new Map([[asset.key, new Set(['events/one'])]]), approved);
  assert.equal(plan.media.length, 1);
});

test('server configuration never falls back to the provider secret for ownership', () => {
  const keys = ['MEDIA_OWNERSHIP_SECRET', 'MEDIA_OWNERSHIP_LEGACY_BINDINGS', 'CLOUDINARY_API_SECRET'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    delete process.env.MEDIA_OWNERSHIP_SECRET;
    process.env.CLOUDINARY_API_SECRET = 'provider-secret-01234567890123456789';
    process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = '[]';
    assert.equal(cloudinarySettings().ownershipSecret, undefined);
    process.env.MEDIA_OWNERSHIP_SECRET = process.env.CLOUDINARY_API_SECRET;
    assert.throws(cloudinarySettings, /MEDIA_OWNERSHIP_CONFIG_INVALID/);
    process.env.MEDIA_OWNERSHIP_SECRET = config.ownershipSecret;
    process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = '[{"publicId":"incomplete"}]';
    assert.throws(cloudinarySettings, /MEDIA_LEGACY_BINDINGS_INVALID/);
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  }
});

test('legacy user-scoped ad receipts require explicit binding to the exact advertisement', async () => {
  const asset = assetFor(oldId('ad-receipt', 'historical-user', 1));
  const verified = { ...config, legacyBindings: [binding(asset, 'ad-receipt', 'ad-one')] };
  assert.equal(isOwnedAdMedia(asset, 'ad-receipt', 'ad-one', verified), true);
  assert.equal(isOwnedAdMedia(asset, 'ad-receipt', 'ad-two', verified), false);
  const url = `https://res.cloudinary.com/qa-cloud/image/upload/v12/${asset.publicId}.jpg`;
  const plan = await resolvePurgeMedia([{ url, scope: 'ad-receipt', adId: 'ad-one', owner: 'historical-user' }], new Set(['ad_submissions/ad-one']), async () => new Map(), verified);
  assert.equal(plan.media.length, 1);
});
