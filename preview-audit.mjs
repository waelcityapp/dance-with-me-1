import { createHash } from 'node:crypto';
import { getAdminDb, admin, normalizeServiceAccountField } from './api/_lib/firebaseAdmin.js';
import { connect, realtimeSocial } from './api/_lib/realtimeSocial.js';

const env = process.env;
const local = !env.VERCEL_ENV && env.GCLOUD_PROJECT === 'demo-cityeve-ad-reports' && env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8185' && env.FIREBASE_DATABASE_EMULATOR_HOST === '127.0.0.1:9105';
const live = env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'ai-studio-cityeve' &&
  normalizeServiceAccountField(env.FIREBASE_PROJECT_ID,'project_id') === 'dance-with-me-35e98' && (!env.FIREBASE_DATABASE_ID || env.FIREBASE_DATABASE_ID === '(default)') && Date.now() < Date.parse('2026-12-17T02:00Z');
const target = 'e5590fb6631042515978ac5ebb8813346beeb29e6033889ff667302236f5a2a3';
const hash = v => createHash('sha256').update(v).digest('hex');
const check = (ok, code) => { if (!ok) throw Error('STOP_' + code); };
const blank = () => ({ like:0, love:0, fire:0, interested:0 });
function add(c,m) {
  if (m.reaction) { check(['like','love','fire'].includes(m.reaction),'reaction'); c[m.reaction]++; }
  if (m.joined) c.interested++;
}
async function run() {
  if (local) admin.initializeApp({projectId:env.GCLOUD_PROJECT});
  const db = getAdminDb();
  const source = db.collection('event_social_preview');
  const {request} = await connect(true);
  const cachePath = 'cityeve/socialPreview';
  const dest = 'cityeve/engagementPreview';
  const cache = await request(cachePath,'GET',{'X-Firebase-ETag':'true'});
  const etag = cache.headers.get('etag');
  const old = await cache.json();
  const report = { roots:0, editions:0, documents:0, oldMembers:0, imported:0, matched:0, changed:0, missing:0, cached:0, cacheOnly:0, unverified:0, current:0, members:0, ...blank() };
  const docs = [], seen = new Set();
  for (const base of await source.listDocuments()) {
    report.roots++;
    for (const root of [base,...await base.collection('editions').listDocuments()]) {
      const version = root.path === base.path ? '' : root.id;
      check(!version || /^[a-f0-9]{32}$/.test(version),'version');
      const ref = hash(base.id)+'/'+(version || 'original');
      const snapshot = await root.get();
      const rows = (await root.collection('members').get()).docs;
      if (!snapshot.exists && !rows.length) continue;
      if (snapshot.exists) docs.push(snapshot);
      docs.push(...rows);
      report.editions++;
      seen.add(ref);
      const counts = blank();
      const map = new Map();
      for (const doc of rows) {
        const row = doc.data();
        check(row.uid && !map.has(row.uid),'legacy');
        map.set(row.uid,row);
        add(counts,row);
      }
      for (const k in counts) check(counts[k] === (snapshot.get(k) || 0),'legacy_count');
      report.oldMembers += rows.length;
      const social = await realtimeSocial(base.id,version,true);
      await social.summary(async () => { report.imported++; return [...map.values()]; });
      const fresh = await (await request(dest+'/'+ref)).json();
      for (const [uid,row] of map) {
        const id = hash(JSON.stringify([base.id,version,uid]));
        const member = fresh.members?.[id];
        if (!member) { report.missing++; continue; }
        if (member.joined) check(fresh.people?.[id] === uid,'identity');
        if ((member.reaction || null) !== (row.reaction || null) || !!member.joined !== !!row.joined) {
          report.changed++;
          if (!(row.reaction === 'like' && member.reaction === 'fire' && !!member.joined === !!row.joined)) report.unverified++;
        } else report.matched++;
      }
    }
  }
  const current = await (await request(dest)).json();
  for (const [id,versions] of Object.entries(current || {})) for (const [v,node] of Object.entries(versions)) {
    report.current++;
    const counts = blank();
    for (const [key,m] of Object.entries(node.members || {})) {
      report.members++;
      add(counts,m);
      check(!!m.joined === !!node.people?.[key],'links');
    }
    check(Object.keys(node.people || {}).length === counts.interested,'people');
    for (const k in counts) { check(counts[k] === node.counts?.[k],'counts'); report[k]+=counts[k]; }
  }
  for (const [id,versions] of Object.entries(old || {})) for (const [v,node] of Object.entries(versions)) {
    report.cached++;
    check(/^[0-9a-f]{64}$/.test(id) && /^(original|[a-f0-9]{32})$/.test(v) && Object.keys(node).every(k=>['version','until',...Object.keys(blank())].includes(k)),'cache_shape');
    if (!seen.has(id+'/'+v)) {
      report.cacheOnly++;
      if (Object.keys(blank()).some(k=>node[k])) report.unverified++;
    }
  }
  report.documents = docs.length;
  const signature = hash(JSON.stringify([docs.map(d=>[d.ref.path,d.updateTime.toMillis()]).sort(),etag]));
  console.log('PREVIEW_AUDIT', JSON.stringify({...report,signature}));
  if (target === 'audit') return;
  check((local || target === signature) && !report.missing && !report.unverified && docs.length < 450 && etag,'snapshot');
  if (old) {
    const removed = await request(cachePath,'DELETE',{'if-match':etag});
    check(removed.ok,'etag');
  }
  const batch = db.batch();
  for (const doc of docs) batch.delete(doc.ref,{lastUpdateTime:doc.updateTime});
  if (docs.length) await batch.commit();
  check(!(await source.listDocuments()).length && !(await (await request(cachePath)).json()),'remaining');
  check(hash(JSON.stringify(current)) === hash(JSON.stringify(await (await request(dest)).json())),'concurrent');
  console.log('PREVIEW_AUDIT clean sources=0 destination=unchanged');
}
if (live || local) {
  try { await run(); } catch (e) {
    console.log('PREVIEW_AUDIT', /^(STOP_|RTDB_)/.test(e.message) ? e.message : e.code || e.name);
    process.exitCode = 1;
  } finally { await Promise.all(admin.apps.map(app=>app.delete())); }
} else console.log('PREVIEW_AUDIT skipped');
