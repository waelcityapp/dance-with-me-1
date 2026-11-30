import assert from 'node:assert/strict';
import test from 'node:test';
import { isCityEvePublicHost } from '../src/utils/seoUrl.ts';
import { createAdReportSession } from '../shared/adReportSession.js';
import {
  campaignIdentity, campaignLimits, classifyAdSource, linkAttribution, marketingLink,
  normalizeCampaign, sharingLink, shortMarketingLink,
} from '../shared/adReporting.js';

const site = 'https://cityeve.online';
const event = 'event-1';
const alpha = 'a'.repeat(32);
const beta = 'b'.repeat(32);
const forged = 'f'.repeat(32);
const base = { platform: 'facebook', sourceName: 'Dance with me Egypt', medium: 'organic', name: 'Disco Night', language: 'en' };

test('marketing links use the current public route, preserve language and distinguish paid and organic', () => {
  for (const [input, id] of [[base, alpha], [{ ...base, medium: 'paid', sourceName: 'CityApp Hurghada' }, beta]]) {
    const campaign = normalizeCampaign(input);
    const url = new URL(marketingLink(site, event, { ...campaign, id }));
    assert.equal(url.origin, site);
    assert.equal(url.pathname, '/e/event-1');
    assert.equal(url.searchParams.get('lang'), 'en');
    assert.equal(url.searchParams.get('utm_source'), 'facebook');
    assert.equal(url.searchParams.get('utm_medium'), input.medium);
    assert.equal(url.searchParams.get('utm_campaign'), input.name);
    assert.deepEqual(linkAttribution(url.search), { campaignId: id });
  }
  const x = normalizeCampaign({ ...base, platform: 'other', platformName: 'X', name: '', language: 'ar' });
  const url = new URL(marketingLink(site, event, { ...x, id: alpha }));
  assert.equal(url.searchParams.get('utm_source'), 'X');
  assert.equal(url.searchParams.has('utm_campaign'), false);
  assert.equal(url.searchParams.has('lang'), false);
  assert.equal(normalizeCampaign({ ...base, platform: 'x' }), null);
});

test('marketing short links encode the full campaign ID without a second ID or query', () => {
  const ids = ['0'.repeat(32), 'f'.repeat(32), alpha, beta, alpha.slice(0, -1) + 'b'];
  const urls = ids.map(id => new URL(shortMarketingLink(site, id)));
  assert.equal(new Set(urls.map(url => url.pathname)).size, ids.length);
  urls.forEach((url, index) => {
    assert.equal(url.origin, site);
    assert.equal(url.search, '');
    assert.match(url.pathname, /^\/r\/[A-Za-z0-9_-]{22}$/);
    assert.equal(Buffer.from(url.pathname.slice(3), 'base64url').toString('hex'), ids[index]);
  });
  assert.throws(() => shortMarketingLink(site, 'abc'), TypeError);
});

test('campaign normalization deduplicates case and whitespace, limits lengths and rejects malformed input', () => {
  const same = normalizeCampaign({ ...base, sourceName: '  DANCE  with me egypt  ', language: 'ar', name: 'disco night' });
  assert.equal(campaignIdentity(normalizeCampaign(base)), campaignIdentity(same));
  assert.notEqual(campaignIdentity(same), campaignIdentity(normalizeCampaign({ ...base, medium: 'paid' })));
  for (const fields of [
    { platform: '__proto__' }, { platform: 'other' }, { medium: 'viral' }, { sourceName: '' },
    { name: 'a'.repeat(campaignLimits.name + 1) }, { name: 'abc\u0000' },
  ]) assert.equal(normalizeCampaign({ ...base, ...fields }), null);
});

test('sharing uses fixed clean URLs and X is part of other apps', () => {
  for (const channel of ['whatsapp', 'native', 'copy']) {
    const url = new URL(sharingLink(`${site}/e/old?ce_campaign=${alpha}&utm_campaign=prior`, event, 'en', channel));
    assert.deepEqual(Object.fromEntries(url.searchParams), { lang: 'en', utm_source: channel, utm_medium: 'share' });
    assert.deepEqual(linkAttribution(url.search), { share: channel });
  }
  assert.deepEqual(linkAttribution('?utm_source=x&utm_medium=share'), { share: 'native' });
  assert.equal(linkAttribution('?utm_source=facebook&utm_medium=share'), null);
  assert.equal(linkAttribution(`?ce_campaign=${alpha}&ce_campaign=${beta}`), null);
  assert.equal(linkAttribution('?ce_campaign=bad&utm_source=facebook&utm_medium=paid'), null);
  assert.equal(linkAttribution('?lang=en'), undefined);
  assert.equal(classifyAdSource('?utm_source=facebook&utm_medium=cpc', ''), 'facebook_paid');
  assert.equal(classifyAdSource('', 'https://chatgpt.com/'), 'chatgpt');
});

test('session deduplicates views across cards and reloads while routing each interaction to its ad', async () => {
  const cache = new Map();
  const storage = { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) };
  const received = [];
  const transmit = async payload => {
    received.push(payload);
    return payload.campaignId === forged ? 422 : 204;
  };
  const original = createAdReportSession(storage, transmit);
  await Promise.all([
    original(event, 'visit', 'unknown', { campaignId: alpha }),
    original(event, 'visit', 'unknown', { campaignId: alpha }),
    original(event, 'whatsapp', 'internal'),
  ]);
  const afterReload = createAdReportSession(storage, transmit);
  await afterReload(event, 'visit', 'internal', { campaignId: alpha });
  await afterReload(event, 'phone', 'internal');
  await afterReload('another-event', 'visit', 'internal');
  await afterReload(event, 'visit', 'unknown', { campaignId: beta });
  await afterReload(event, 'booking', 'unknown', { campaignId: forged });
  await afterReload(event, 'visit', 'unknown', { share: 'native' });
  await afterReload(event, 'visit', 'unknown', { share: 'native' });
  assert.deepEqual(received.map(({ eventId, action, campaignId, share, source }) => [eventId, action, campaignId ?? share ?? source]), [
    [event, 'visit', alpha], [event, 'whatsapp', alpha], [event, 'phone', alpha],
    ['another-event', 'visit', 'internal'], [event, 'visit', beta],
    [event, 'booking', forged], [event, 'booking', beta], [event, 'visit', 'native'],
  ]);
  assert.ok(!JSON.stringify([...cache]).includes(forged));
});

test('a rejected first campaign falls back and a failed visit can be retried', async () => {
  const attempts = [];
  const report = createAdReportSession(undefined, async payload => {
    attempts.push(payload);
    if (payload.campaignId) return 422;
    return attempts.length === 2 ? 503 : 204;
  });
  await report(event, 'visit', 'unknown', { campaignId: forged });
  await report(event, 'visit', 'unknown');
  await report(event, 'visit', 'unknown');
  assert.deepEqual(attempts, [
    { eventId: event, action: 'visit', source: 'unknown', campaignId: forged },
    { eventId: event, action: 'visit', source: 'unknown' },
    { eventId: event, action: 'visit', source: 'unknown' },
  ]);
});

test('a revoked link stops requests in the current tab without falling back to general counts', async () => {
  const cache = new Map();
  const storage = { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) };
  const attempts = [];
  const send = async payload => {
    attempts.push(payload);
    return payload.campaignId === alpha || payload.share === 'whatsapp' ? 410 : 204;
  };
  const record = createAdReportSession(storage, send);
  await record(event, 'visit', 'unknown', { campaignId: alpha });
  await record(event, 'whatsapp', 'unknown', { campaignId: alpha });
  await record(event, 'visit', 'unknown', { share: 'whatsapp' });
  const afterReload = createAdReportSession(storage, send);
  await afterReload(event, 'phone', 'unknown', { share: 'whatsapp' });
  await afterReload(event, 'visit', 'unknown', { campaignId: beta });
  assert.deepEqual(attempts.map(({ action, campaignId, share }) => [action, campaignId ?? share]), [
    ['visit', alpha], ['visit', 'whatsapp'], ['visit', beta],
  ]);
});

test('reload while a view request is in flight does not start another write', async () => {
  const entries = new Map();
  const storage = { getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value) };
  let sends = 0;
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const request = async () => { sends += 1; return pending; };
  const first = createAdReportSession(storage, request)(event, 'visit', 'unknown', { campaignId: alpha });
  await createAdReportSession(storage, request)(event, 'visit', 'unknown', { campaignId: alpha });
  assert.equal(sends, 1);
  finish(204);
  await first;
});

test('the legacy production counter guard excludes hosted previews and local development', () => {
  for (const host of ['cityeve.online', 'www.cityeve.online']) assert.equal(isCityEvePublicHost(host), true);
  for (const host of [
    'localhost', '127.0.0.1', 'dance-with-me-1-git-ai-studio-cityeve-waelcityapps-projects.vercel.app', 'cityeve.online.example.test',
  ]) assert.equal(isCityEvePublicHost(host), false);
});
