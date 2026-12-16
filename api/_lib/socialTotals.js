import { createHash } from 'node:crypto';
import { getAdminApp } from './firebaseAdmin.js';

const fields = ['like', 'love', 'fire', 'interested'];
const lifetime = 10 * 60_000;
let discovered, retryAt = 0;

// Only use this project's default instance. Never send credentials to a
// request-supplied host. No client permissions or database creation needed.
async function connection() {
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST === '127.0.0.1:9105' &&
      process.env.GCLOUD_PROJECT === 'demo-cityeve-ad-reports' && !process.env.VERCEL_ENV) {
    return { url: 'http://127.0.0.1:9105', token: 'owner', query: '?ns=demo-cityeve-ad-reports-default-rtdb' };
  }
  if (process.env.VERCEL_ENV !== 'preview') return;
  const token = (await getAdminApp().options.credential.getAccessToken()).access_token;
  if (Date.now() >= retryAt) {
    retryAt = Date.now() + 300000;
    discovered = (async () => {
      const response = await fetch('https://firebasedatabase.googleapis.com/v1beta/projects/163649448355/locations/-/instances', {
        headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(1500)
      });
      if (!response.ok) {
        console.warn('Social database lookup failed', response.status);
        throw Error('Discovery unavailable');
      }
      const db = (await response.json()).instances?.find(i => i.state === 'ACTIVE' && i.type === 'DEFAULT_DATABASE');
      if (!db) { console.warn('No active default realtime database'); return; }
      const host = db.databaseUrl.replace(/^https:\/\//, '').replace(/\/$/, '');
      if (/^dance-with-me-35e98(-default-rtdb)?\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)$/.test(host)) return 'https://' + host;
    })();
  }
  const url = await discovered;
  if (url) return { url, token, query: '' };
}

export async function socialTotals(eventId, edition, preview) {
  if (!preview) return;
  try {
    const config = await connection();
    if (!config) return;
    const id = createHash('sha256').update(eventId).digest('hex');
    const base = config.url + '/cityeve/socialPreview/' + id;
    const path = base + '/' + (edition || 'original');
    async function request(target, method, extra, body) {
      return fetch(target + '.json' + config.query, {
        method, headers: { Authorization: 'Bearer ' + config.token, ...extra },
        body, redirect: 'error', signal: AbortSignal.timeout(1000)
      });
    }
    async function read() {
      const response = await request(path, 'GET', { 'X-Firebase-ETag': 'true' });
      if (!response.ok) throw Error('Read ' + response.status);
      return { data: await response.json(), tag: response.headers.get('etag') };
    }
    return {
      async load() {
        try {
          const { data } = await read();
          if (data && Date.now() < data.until && fields.every(k => Number.isSafeInteger(data[k]) && data[k] >= 0)) return data;
          return null;
        } catch { return undefined; }
      },
      async publish(counts) {
        // Conditional writes keep a delayed transaction from rolling back newer totals.
        const version = counts.version || 0;
        const record = { version, until: Date.now() + lifetime };
        for (const field of fields) record[field] = counts[field] ?? 0;
        try {
          for (let attempt = 0; attempt < 3; attempt++) {
            const { tag, data } = await read();
            if (!tag || data?.version > version) return;
            const response = await request(path, 'PUT', { 'if-match': tag, 'Content-Type': 'application/json' }, JSON.stringify(record));
            if (response.status !== 412) {
              if (!response.ok) throw Error('Write failed');
              return;
            }
          }
        } catch { console.warn('Social totals refresh unavailable'); }
      },
      async remove(all = false) {
        const response = await request(all ? base : path, 'DELETE');
        if (!response.ok) throw Error('SOCIAL_TOTALS_CLEANUP_FAILED');
      }
    };
  } catch { return undefined; }
}
