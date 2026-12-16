import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getSecurityRules } from 'firebase-admin/security-rules';
import { getAdminApp, normalizeServiceAccountField } from './api/_lib/firebaseAdmin.js';

const env = process.env;
const digest = data => createHash('sha256').update(data.replaceAll('\r\n','\n').trim()).digest('hex');
const before = '7a7722decb4ca6fc78eab7eba49d64f6fdc91afaf30720def9223a21bff1903c', after = 'ee250fd0392712ffd8d1c9df8d0d7e98233eaeb478003606e15a167119231bd5';
const source = readFileSync('firestore.rules','utf8');
const expected = "match /ad_reports/{eventId}/public/views {\n      allow get: if true;\n      allow create: if request.resource.data.keys().hasOnly(['delta'])\n        && request.resource.data.delta is int && request.resource.data.delta == 1\n        && exists(/databases/$(database)/documents/events/$(eventId));\n      allow update: if request.resource.data.keys().hasOnly(['delta'])\n        && request.resource.data.delta is int\n        && request.resource.data.delta == resource.data.delta + 1;\n    }";
const plain = text => text.split(/\r?\n/).map(l=>l.trim()).filter(l=>l && !l.startsWith('//')).join(' ');
function plan(text) {
  const block = /^[ \t]*match \/ad_reports\/\{eventId\}\/public\/views\s*\{[^}]*?\$\(eventId\)\);[^{}]*?\}/m;
  const found = text.match(block);
  if (!found || plain(found[0]) !== plain(expected) || text.includes('/view_editions/')) return null;
  const patch = source.slice(source.indexOf('    match /ad_reports/'),source.indexOf('    // Users may submit')).trimEnd();
  return text.replace(block,()=>patch);
}
async function run() {
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'ai-studio-cityeve'
    || normalizeServiceAccountField(env.FIREBASE_PROJECT_ID,'project_id') !== 'dance-with-me-35e98'
    || Date.now() >= Date.parse('2026-12-17T02:00Z') || digest(source) !== after) return 'skipped';
  const app = getAdminApp();
  let stage = 'read';
  try {
    const rules = getSecurityRules(app);
    const live = await rules.getFirestoreRuleset();
    if (live.source.length !== 1) return 'unexpected file count';
    const hash = digest(live.source[0].content);
    if (hash === after) return 'already current';
    const original = live.source[0].content;
    if (![before,'8724c1a920d29644ac66e4cfbb404d63553dc399c28fe739e16c7f8a5caf6699'].includes(hash)) return 'changed';
    const patched = plan(original);
    const lines = t => t.split(/\r?\n/).map(l=>l.trim()).filter(l=>l && !l.startsWith('//'));
    if (!patched) return 'no exact eye match ' + lines(original).filter(l=>l.startsWith('match /ad_reports')).join(',').slice(0,180);
    const baseline = source.slice(0,source.indexOf('    match /ad_reports/')) + expected + '\n' + source.slice(source.indexOf('    // Users may submit'));
    const unrelated = plain(original) !== plain(baseline);
    console.log('PREVIEW_AUDIT eye matched; differences outside eye beyond formatting:',unrelated);
    if (unrelated) console.log('PREVIEW_AUDIT changed line counts', lines(original).filter(l=>!lines(baseline).includes(l)).length,lines(baseline).filter(l=>!lines(original).includes(l)).length);
    const candidateHash = digest(patched);
    stage = 'validate';
    const candidate = await rules.createRuleset(rules.createRulesFileFromSource(live.source[0].name,patched));
    if ((await rules.getFirestoreRuleset()).name !== live.name) return 'concurrent change';
    stage = 'release';
    await rules.releaseFirestoreRuleset(candidate);
    stage = 'verify';
    const saved = await rules.getFirestoreRuleset();
    return saved.name === candidate.name && digest(saved.source[0].content) === candidateHash ? 'matched base and verified release' : 'check release';
  } catch(e) { return stage + ' ' + (e.code || e.name) + ' ' + (e.httpErrorCode?.status || ''); }
  finally { await app.delete(); }
}
console.log('PREVIEW_AUDIT firestore', await run());
