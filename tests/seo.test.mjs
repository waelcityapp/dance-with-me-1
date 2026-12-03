import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import handler, {renderDocument} from '../api/_lib/handlers/og-event.js';
import sitemap from '../api/_lib/handlers/sitemap.js';
import { createMarketingRedirectHandler } from '../api/_lib/handlers/marketing-redirect.js';
import {isEndedEvent,isPublicEvent,schemaDate,eventDetails} from '../api/_lib/publicSeo.js';
import { marketingLink, sharingLink, shortMarketingLink } from '../shared/adReporting.js';

const approved = {id:'published',thumbnailUrl:'https://res.cloudinary.com/example/image/upload/poster.jpg',seoIndexable:true,category:'party',titleAr:'حفلة سالسا',titleEn:'Salsa night',descriptionAr:'تفاصيل الحفلة',descriptionEn:'A salsa night',eventDate:'2026-09-15T00:00:00.000Z',location:{nameAr:'مكان الحفلة',nameEn:'The venue',addressAr:'عنوان المكان',addressEn:'Venue address',governorateAr:'الإسكندرية',governorateEn:'Alexandria'},contact:{organizerName:'Actual organizer'}};
const value = v => typeof v==='boolean'?{booleanValue:v}:typeof v==='string'?{stringValue:v}:{mapValue:{fields:fields(v)}};
const fields = object => Object.fromEntries(Object.entries(object).map(([k,v])=>[k,value(v)]));
const document = e => ({name:`projects/demo/databases/(default)/documents/events/${e.id}`,fields:fields(e)});
const response = () => ({headers:{},statusCode:200,setHeader(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},send(html){this.html=html;return this;},end(){return this;}});

test('Only explicitly approved, active public events can be indexed',()=>{
  assert.equal(isPublicEvent(approved),true);
  for (const extra of [{seoIndexable:false},{seoIndexable:undefined},{isPaused:true},{status:'archived'},{approvalStatus:'pending'},{isPublished:false},{isEmpty:true}]) assert.equal(isPublicEvent({...approved,...extra}),false);
});
test('Use date-only values and real location/organizer, never fabricated defaults',()=>{
  assert.equal(schemaDate(approved.eventDate),'2026-09-15');
  assert.equal(schemaDate('2026-09-15T21:00:00+03:00'),'2026-09-15T21:00:00+03:00');
  const s=eventDetails(approved,'en').structured;
  assert.equal(s.location.address.addressLocality,'Alexandria');
  assert.equal(s.organizer.name,'Actual organizer');
  assert.equal(s.startDate,'2026-09-15');
  const timed = (eventDate, eventStartTime) => eventDetails({...approved,eventDate,eventStartTime},'en').structured.startDate;
  assert.equal(timed('2026-11-24','22:00'),'2026-11-24T22:00:00+02:00');
  assert.equal(timed('2026-07-24','22:00'),'2026-07-24T22:00:00+03:00');
  assert.equal(timed('2026-11-24','00:00'),'2026-11-24T00:00:00+02:00');
  assert.equal(timed('2026-11-24','24:00'),'2026-11-24');
  assert.equal(eventDetails({...approved,location:{},contact:{}},'en').structured['@type'],'WebPage');
  assert.equal(eventDetails({...approved,category:'jobs'},'en').structured['@type'],'WebPage');
});
test('English metadata and canonical are independent, structured text cannot inject scripts',()=>{
  const html=renderDocument({lang:'en',title:'English title',url:'https://cityeve.online/?lang=en',structured:[{name:'</script><script>alert(1)</script>'}],body:'<main>Readable text</main>'});
  assert.match(html,/<html lang="en" dir="ltr">/);
  assert.match(html,/<link rel="canonical" href="https:\/\/cityeve.online\/\?lang=en"/);
  assert.equal((html.match(/<title>/g)||[]).length,1);
  assert.doesNotMatch(html,/<script>alert/);
  assert.match(html,/Readable text/);
  assert.match(html,/type="module"/);
});
test('Published pages, missing/private events, bot parity, bilingual sitemap and category links',async()=>{
  const original=globalThis.fetch;
  const originalNow=Date.now;
  Date.now=()=>Date.parse('2026-09-15T12:00:00Z');
  const past={...approved,id:'past',eventDate:'2026-09-14',adExpiresAt:'2026-10-01',titleAr:'فعالية قديمة'};
  const englishOnly = {...approved,id:'only-english',contentLangMode:'en',titleAr:'',descriptionAr:''};
  const campaign = {
    id: 'a'.repeat(32), language: 'en', platform: 'facebook', medium: 'paid', name: 'event-campaign',
  };
  const catalog = { campaigns: { [campaign.id]: campaign } };
  let catalogReads = 0;
  let eventReads = 0;
  const getDb = () => ({ collection: () => ({ doc: id => ({ get: async () => {
    assert.equal(id, 'published');
    catalogReads++;
    return { data: () => catalog };
  } }) }) });
  assert.equal(isEndedEvent(approved,Date.parse('2026-09-15T20:59:59Z')),false);
  assert.equal(isEndedEvent(approved,Date.parse('2026-09-15T21:00:00Z')),true);
  assert.equal(isEndedEvent({...approved,isExpiredBy15DaysRule:true},Date.now()),false);
  globalThis.fetch=async url=>{
    eventReads++;
    if(String(url).endsWith(':runQuery')) return new Response(JSON.stringify([approved,past,englishOnly,{...approved,id:'unapproved',seoIndexable:false},{...approved,id:'arabic-only',titleEn:'',descriptionEn:''}].map(e=>({document:document(e)}))),{status:200});
    const id=String(url).split('/').pop();
    if(id===englishOnly.id)return new Response(JSON.stringify(document(englishOnly)),{status:200});
    if(id==='past')return new Response(JSON.stringify(document(past)),{status:200});
    if(id==='missing')return new Response('{}',{status:404});
    return new Response(JSON.stringify(document({...approved,id,seoIndexable:id!=='unapproved',isPublished:id!=='unapproved'})),{status:200});
  };
  try {
    const regular=response();await handler({query:{event:'published'},headers:{}},regular);
    const bot=response();await handler({query:{event:'published'},headers:{'user-agent':'Googlebot'}},bot);
    assert.equal(regular.statusCode,200);assert.match(bot.html,/<h1>حفلة سالسا<\/h1>/);
    assert.match(regular.html,/<h1>حفلة سالسا<\/h1>/);
    assert.doesNotMatch(regular.html,/http-equiv="refresh"|window.location.href/);
    assert.match(regular.html,/type="module"/);
    const plainEnglish = response();
    await handler({ query: { event: 'published', lang: 'en' }, headers: {} }, plainEnglish);
    const share = new URL(sharingLink('https://cityeve.online', 'published', 'en', 'whatsapp'));
    const tagged = response();
    await handler({
      query: { event: 'published', ...Object.fromEntries(share.searchParams) },
      headers: { 'user-agent': 'WhatsApp/2.0' },
    }, tagged, getDb);
    const previewMetadata = html => html.match(/<link rel="canonical"[^>]*>|<meta property="og:[^>]*>/g);
    assert.equal(tagged.statusCode, 200);
    assert.match(tagged.html, /<html lang="en" dir="ltr">/);
    assert.deepEqual(previewMetadata(tagged.html), previewMetadata(plainEnglish.html));
    assert.match(tagged.html, /property="og:image" content="https:\/\/res\.cloudinary\.com\/example\/image\/upload\/[^"]*poster\.jpg"/);
    assert.equal(tagged.headers['Cache-Control'], 'no-store');
    const manualLink = new URL(marketingLink('https://cityeve.online', 'published', campaign));
    const code = new URL(shortMarketingLink(manualLink.origin, campaign.id)).pathname.slice(3);
    const campaignQuery = {
      where: () => campaignQuery, select: () => campaignQuery, limit: () => campaignQuery,
      get: async () => ({ size: 1, docs: [{ id: 'published', get: () => campaign }] }),
    };
    const redirect = createMarketingRedirectHandler(() => ({ collection: () => campaignQuery }));
    for (const userAgent of ['facebookexternalhit/1.1', 'WhatsApp/2.0']) {
      const shortened = response();
      await redirect({ method: 'GET', query: { code }, headers: { 'user-agent': userAgent } }, shortened);
      assert.equal(shortened.statusCode, 302);
      assert.equal(shortened.headers['X-Robots-Tag'], 'noindex');
      const landing = new URL(shortened.headers.Location, manualLink.origin);
      assert.equal(landing.href, manualLink.href);
      const preview = response();
      await handler({
        query: { event: 'published', ...Object.fromEntries(landing.searchParams) },
        headers: { 'user-agent': userAgent },
      }, preview, getDb);
      assert.equal(preview.statusCode, 200);
      assert.deepEqual(previewMetadata(preview.html), previewMetadata(plainEnglish.html));
    }
    assert.equal(manualLink.searchParams.get('utm_source'), 'facebook');
    assert.equal(manualLink.searchParams.get('utm_medium'), 'paid');
    assert.equal(manualLink.searchParams.get('utm_campaign'), 'event-campaign');
    const campaignPage = response();
    await handler({ query: { event: 'published', ...Object.fromEntries(manualLink.searchParams) }, headers: {} }, campaignPage, getDb);
    assert.equal(campaignPage.statusCode, 200);
    assert.deepEqual(previewMetadata(campaignPage.html), previewMetadata(plainEnglish.html));
    catalog.disabledShares = { whatsapp: true };
    delete catalog.campaigns[campaign.id];
    const before = eventReads;
    for (const link of [share, manualLink]) {
      const disabled = response();
      await handler({ query: { event: 'published', ...Object.fromEntries(link.searchParams) }, headers: {} }, disabled, getDb);
      assert.equal(disabled.statusCode, 410);
      assert.equal(disabled.headers['Cache-Control'], 'no-store');
      assert.equal(disabled.headers['X-Robots-Tag'], 'noindex');
      assert.doesNotMatch(disabled.html, /<script/i);
    }
    assert.equal(eventReads, before);
    assert.equal(catalogReads, 6);
    const direct = response();
    await handler({ query: { event: 'published', lang: 'en' }, headers: {} }, direct, getDb);
    assert.equal(direct.statusCode, 200);
    assert.deepEqual(previewMetadata(direct.html), previewMetadata(plainEnglish.html));
    assert.equal(catalogReads, 6);
    for(const id of ['missing','unapproved']) {const r=response();await handler({query:{event:id},headers:{}},r);assert.equal(r.statusCode,404);assert.match(r.html,/noindex/);assert.doesNotMatch(r.html,/حفلة سالسا|"@type":"Event"|type="module"/);}
    const ended=response();await handler({query:{event:'past'},headers:{}},ended);
    assert.equal(ended.statusCode,410);
    assert.match(ended.html,/انتهت صلاحية الإعلان/);
    assert.doesNotMatch(ended.html,/فعالية قديمة/);
    assert.match(ended.html,/noindex/);
    assert.doesNotMatch(ended.html,/type="module"/);
    const otherLanguage = response();
    await handler({ query: { event: englishOnly.id, ttclid: 'click-id', gclid: 'ad-click' }, headers: {} }, otherLanguage);
    assert.equal(otherLanguage.statusCode, 302);
    assert.equal(otherLanguage.headers.Location, '/e/only-english?lang=en&ttclid=click-id&gclid=ad-click');
    const home=response();await handler({query:{page:'home'},headers:{}},home);
    assert.doesNotMatch(home.html,/\/e\/only-english/);
    assert.doesNotMatch(home.html,/\/e\/past/);
    const category=response();await handler({query:{page:'parties',lang:'en'},headers:{}},category);
    assert.match(category.html,/Salsa night/);assert.match(category.html,/\/e\/published\?lang=en/);assert.doesNotMatch(category.html,/unapproved|\/e\/past|type="module"/);
    const map=response();await sitemap({},map);
    assert.match(map.html,/\/e\/only-english\?lang=en<\/loc>/);
    assert.doesNotMatch(map.html,/\/e\/only-english<\/loc>/);
    assert.doesNotMatch(map.html, /(?:utm_source|utm_medium|utm_campaign|ce_campaign)=|cityeve\.online\/r\//);
    const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
    assert.match(robots, /^Sitemap: https:\/\/cityeve\.online\/sitemap\.xml$/m);
    assert.doesNotMatch(robots, /^Disallow:\s*\/e(?:\/|$)/m);
    assert.equal(map.statusCode,200);assert.match(map.html,/hreflang="en"/);assert.match(map.html,/\/\?lang=en<\/loc>/);assert.doesNotMatch(map.html,/unapproved|\/e\/past|arabic-only\?lang=en/);assert.match(map.html,/\/e\/arabic-only<\/loc>/);
  } finally {globalThis.fetch=original;Date.now=originalNow;}
});
