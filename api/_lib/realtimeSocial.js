import JSON5 from 'json5';
import { createHash } from 'node:crypto';
import { getAdminApp } from './firebaseAdmin.js';

const reactions = ['like', 'love', 'fire'];
const hash = value => createHash('sha256').update(value).digest('hex');
let discovered, retryAt = 0;

// Only use this project's default instance. Never send credentials to a
// request-supplied host. No client permissions or database creation needed.
async function connection() {
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST === '127.0.0.1:9105' &&
      process.env.GCLOUD_PROJECT === 'demo-cityeve-ad-reports' && !process.env.VERCEL_ENV) {
    return { url: 'http://127.0.0.1:9105', token: 'owner', query: '?ns=demo-cityeve-ad-reports-default-rtdb' };
  }
  if (!['preview', 'production'].includes(process.env.VERCEL_ENV)) throw Error('RTDB_DISABLED');
  const token = (await getAdminApp().options.credential.getAccessToken()).access_token;
  if (Date.now() >= retryAt) {
    retryAt = Date.now() + 300000;
    discovered = (async () => {
      const response = await fetch('https://firebasedatabase.googleapis.com/v1beta/projects/163649448355/locations/-/instances', {
        headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(4000)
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
  const url = await discovered.catch(error => { retryAt = 0; throw error; });
  if (url) return { url, token, query: '' };
}

// Admin credentials bypass client rules. Fail closed if a parent or wildcard
// could grant access to the private tree, including to signed-in clients.
export function locked(rules, path) {
  if (!rules || typeof rules !== 'object') return false;
  return Object.entries(rules).every(([key, child]) => {
    if (key === '.read' || key === '.write') {
      if (child === false || child === 'false') return true;
      // Firebase test mode generates an absolute deadline. Accept only an
      // expired literal with a clock-skew margin, never compound expressions.
      const deadline = typeof child === 'string' && /^now\s*<\s*(\d{13})$/.exec(child.trim());
      return !!deadline && Number(deadline[1]) < Date.now() - 300_000;
    }
    if (key.startsWith('.')) return true;
    if (path.length && key !== path[0] && !key.startsWith('$')) return true;
    return locked(child, path.slice(1));
  });
}

let check, checkUntil = 0;
export async function connect(preview) {
  const config = await connection();
  if (!config) throw Error('RTDB_UNAVAILABLE');
  const area = preview ? 'engagementPreview' : 'engagement';
  async function request(path, method = 'GET', headers = {}, body, params = {}) {
    const url = new URL(config.url + '/' + path + '.json' + config.query);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await fetch(url, {
      method, headers: { Authorization: 'Bearer ' + config.token, ...headers }, body,
      signal: AbortSignal.timeout(4000), redirect: 'error'
    });
    if (!response.ok && response.status !== 412) throw Error('RTDB_' + response.status);
    return response;
  }
  if (Date.now() >= checkUntil || check?.area !== area || config.query) {
    checkUntil = Date.now() + 60_000;
    check = { area, promise: request('.settings/rules').then(r => r.text()).then(text => JSON5.parse(text)).then(({ rules }) => {
      if (!locked(rules, ['cityeve', area])) throw Error('RTDB_RULES');
    }) };
  }
  await check.promise.catch(error => { checkUntil = 0; throw error; });
  return { request, area };
}

function empty() {
  return { counts: { like: 0, love: 0, fire: 0, interested: 0 }, members: {}, people: {} };
}

// Only interested users need a profile lookup. Reactions use an opaque per-ad key.
function apply(state, key, uid, action, value) {
  const member = state.members[key] || {};
  if (action === 'react') {
    if ((member.reaction || null) === value) return false;
    if (member.reaction) state.counts[member.reaction]--;
    if (value) state.counts[value]++;
    member.reaction = value;
  } else {
    if (Boolean(member.joined) === value) return false;
    state.counts.interested += value ? 1 : -1;
    if (value) state.people[key] = uid;
    else delete state.people[key];
    member.joined = value;
  }
  if (member.reaction || member.joined) state.members[key] = member;
  else delete state.members[key];
  return true;
}

export async function realtimeSocial(eventId, edition, preview, uid) {
  const { request, area } = await connect(preview);
  const base = 'cityeve/' + area + '/' + hash(eventId);
  const path = base + '/' + (edition || 'original');
  const memberKey = user => hash(JSON.stringify([eventId, edition || '', user]));
  const key = uid && memberKey(uid);
  const read = async child => (await request(path + '/' + child)).json();
  const result = (counts, member) => ({ ...counts, reaction: member?.reaction || null, joined: !!member?.joined });

  // Compare-and-swap the complete edition only on mutations or first import.
  // A normal card reads only the four counters and its own membership.
  async function commit(importOld, action, value) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await request(path, 'GET', { 'X-Firebase-ETag': 'true' });
      const tag = response.headers.get('etag');
      if (!tag) throw Error('RTDB_NO_ETAG');
      const current = await response.json();
      const state = { ...empty(), ...current };
      if (!current) {
        for (const row of await importOld()) {
          if (!row.uid) continue;
          const id = memberKey(row.uid);
          if (reactions.includes(row.reaction)) apply(state, id, row.uid, 'react', row.reaction);
          if (row.joined) apply(state, id, row.uid, 'interest', true);
        }
      }
      const changed = action && apply(state, key, uid, action, value);
      if (current && !changed) return result(state.counts, state.members[key]);
      const write = await request(path, 'PUT', { 'if-match': tag, 'Content-Type': 'application/json' },
        JSON.stringify(state));
      await write.body?.cancel();
      if (write.ok) return result(state.counts, state.members[key]);
      await new Promise(resolve => setTimeout(resolve, Math.random() * (10 + attempt * 15)));
    }
    throw Error('RTDB_BUSY');
  }

  return {
    commit,
    async probe() { await read('counts'); },
    async summary(importOld) {
      const [counts, member] = await Promise.all([read('counts'), key && read('members/' + key)]);
      return counts ? result(counts, member) : commit(importOld);
    },
    async people(importOld, cursor) {
      if (!await read('counts')) await commit(importOld);
      const params = { orderBy: '"$key"', limitToFirst: cursor ? 22 : 21 };
      if (cursor) params.startAt = JSON.stringify(cursor);
      const data = await (await request(path + '/people', 'GET', {}, undefined, params)).json();
      const keys = Object.keys(data || {}).sort().filter(id => !cursor || id > cursor);
      return { ids: keys.slice(0, 20).map(id => data[id]), cursor: keys.length > 20 ? keys[19] : null };
    },
    async remove(all = false) {
      await request(all ? base : path, 'DELETE');
      if (preview) await request((all ? base : path).replace('/engagementPreview/', '/socialPreview/'), 'DELETE');
    }
  };
}
