import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getSecurityRules } from 'firebase-admin/security-rules';
import { getAdminApp, normalizeServiceAccountField } from './api/_lib/firebaseAdmin.js';

const env = process.env;
const digest = data => createHash('sha256').update(data.replaceAll('\r\n','\n').trim()).digest('hex');
const before = '7a7722decb4ca6fc78eab7eba49d64f6fdc91afaf30720def9223a21bff1903c', after = 'ee250fd0392712ffd8d1c9df8d0d7e98233eaeb478003606e15a167119231bd5';
const source = readFileSync('firestore.rules','utf8');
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
    if (hash !== before) return 'different base ' + hash;
    stage = 'validate';
    const candidate = await rules.createRuleset(rules.createRulesFileFromSource(live.source[0].name,source));
    if ((await rules.getFirestoreRuleset()).name !== live.name) return 'concurrent change';
    stage = 'release';
    await rules.releaseFirestoreRuleset(candidate);
    stage = 'verify';
    const saved = await rules.getFirestoreRuleset();
    return saved.name === candidate.name && digest(saved.source[0].content) === after ? 'matched base and verified release' : 'check release';
  } catch(e) { return stage + ' ' + (e.code || e.name) + ' ' + (e.httpErrorCode?.status || ''); }
  finally { await app.delete(); }
}
console.log('PREVIEW_AUDIT firestore', await run());
