import { getDatabaseWithUrl } from 'firebase-admin/database';
import { streamCounts } from './socialStream.js';
import JSON5 from 'json5';
import { createHash } from 'node:crypto';
import { getAdminApp } from './firebaseAdmin.js';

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
async function connect(preview) {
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
  return { request, area, databaseUrl: config.query
    ? 'https://demo-cityeve-ad-reports-default-rtdb.firebaseio.com' : config.url };
}

// Compare only the small control record, never the viewers list.
async function updateState(request, path, state) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await request(path, 'GET', { 'X-Firebase-ETag': 'true' });
    const current = await response.json();
    if (current && current.revision >= state.revision) return;
    // Never allocate RTDB records for arbitrary nonexistent ad IDs.
    if (!current && state.purged) return;
    if (current && state.checkedAt && current.version === state.version && current.edition === state.edition &&
        current.until === state.until && current.purged === state.purged &&
        state.checkedAt - current.checkedAt < 15000) return;
    const etag = response.headers.get('etag');
    if (!etag) throw Error('RTDB_NO_ETAG');
    const write = await request(path, 'PUT', { 'if-match': etag, 'Content-Type': 'application/json' },
      JSON.stringify(state), { print: 'silent' });
    await write.body?.cancel();
    if (write.ok) return;
    if (write.status !== 412) throw Error('RTDB_SYNC');
  }
  throw Error('RTDB_BUSY');
}

const rolePath = (area, uid) => 'cityeve/' + area + '/viewerRoles/' + hash(uid);
export async function syncViewerRole(uid, preview, allowed, revision) {
  const { request, area } = await connect(preview);
  await updateState(request, rolePath(area, uid), { allowed, revision });
}

function empty() {
  return { counts: { like: 0, love: 0, fire: 0, interested: 0, shares: 0 }, members: {}, people: {} };
}

// Only interested users need a profile lookup. Reactions use an opaque per-ad key.
function apply(state, key, uid, action, value) {
  const member = state.members[key] || {};
  if (action === 'share') {
    if (member.shared) return false;
    member.shared = true;
    state.counts.shares = (state.counts.shares ?? 0) + 1;
  } else if (action === 'react') {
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
  if (member.reaction || member.joined || member.shared) state.members[key] = member;
  else delete state.members[key];
  return true;
}

export async function realtimeSocial(eventId, edition, preview, uid) {
  const { request, area, databaseUrl } = await connect(preview);
  const base = 'cityeve/' + area + '/' + hash(eventId);
  const path = base + '/' + (edition || 'original');
  const key = uid && hash(JSON.stringify([eventId, edition || '', uid]));
  // Keep identities outside the social edition's compare-and-swap payload.
  const guard = base + '/viewState';
  const views = base + '/views_' + (edition || 'original');
  const counters = () => getDatabaseWithUrl(databaseUrl, getAdminApp()).ref(path + '/counts');
  const read = async child => (await request(path + '/' + child)).json();
  const result = (counts, member) => ({ shares: 0, ...counts, reaction: member?.reaction || null, joined: !!member?.joined });

  // Compare-and-swap the complete edition only on mutations.
  // A normal card reads only the counters and its own membership.
  async function commit(action, value, ensureActive) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await request(path, 'GET', { 'X-Firebase-ETag': 'true' });
      const tag = response.headers.get('etag');
      if (!tag) throw Error('RTDB_NO_ETAG');
      const current = await response.json();
      const state = { ...empty(), ...current };
      if (!apply(state, key, uid, action, value)) return result(state.counts, state.members[key]);
      if (!current) await ensureActive();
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
    syncViews: state => updateState(request, guard, state),
    async view(signInTime) {
      const [state, role] = await Promise.all([
        request(guard).then(r => r.json()),
        uid && request(rolePath(area, uid)).then(r => r.json()),
      ]);
      if (!state || (uid && !role)) return 425;
      if (uid && Number.isSafeInteger(signInTime) && !(Number(role.revision) >= signInTime)) return 425;
      if (uid && role.allowed !== true) return 403;
      // Streams reconnect every four minutes. Fail closed if a listener is lost.
      if (!Number.isSafeInteger(state.checkedAt) || Date.now() - state.checkedAt > 270000) return 425;
      if (state.edition !== (edition || 'original')) return 409;
      if (state.purged || !Number.isSafeInteger(state.until) || state.until <= Date.now()) return 410;
      const increment = { '.sv': { increment: 1 } };
      const patch = key ? {
        'totals/members': increment,
        ['rows/' + key + '/uid']: uid,
        ['rows/' + key + '/count']: increment,
        ['rows/' + key + '/last']: { '.sv': 'timestamp' },
      } : { 'totals/guests': increment };
      const response = await request(views, 'PATCH', { 'Content-Type': 'application/json' },
        JSON.stringify(patch), { print: 'silent' });
      if (!response.ok) throw Error('RTDB_VIEW');
      // The deletion path removes the parent. Clean up a late PATCH racing that deletion.
      const latest = await (await request(guard)).json();
      if (!latest || latest.purged || latest.edition !== state.edition) {
        await request(views, 'DELETE');
        return 410;
      }
      return 204;
    },
    async viewTotals() {
      const totals = await (await request(views + '/totals')).json();
      return { members: totals?.members || 0, guests: totals?.guests || 0 };
    },
    async viewers(cursor) {
      const params = { orderBy: '"$key"', limitToFirst: cursor ? 22 : 21 };
      if (cursor) params.startAt = JSON.stringify(cursor);
      const path = views + '/rows';
      const data = await (await request(path, 'GET', {}, undefined, params)).json();
      const keys = Object.keys(data || {}).sort().filter(k => !cursor || k > cursor);
      const unique = cursor ? undefined : keys.length <= 20 ? keys.length :
        Object.keys(await (await request(path, 'GET', {}, undefined, { shallow: 'true' })).json() || {}).length;
      return { unique, rows: keys.slice(0, 20).map(k => data[k]), next: keys.length > 20 ? keys[19] : null };
    },
    async probe() {
      const ref = counters();
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(Error('RTDB_TIMEOUT')), 10000);
        function finish(error) {
          clearTimeout(timer);
          ref.off('value', ready);
          if (error) reject(error); else resolve();
        }
        function ready() { finish(); }
        ref.on('value', ready, finish);
      });
    },
    async live(req, res) {
      return streamCounts(req, res, counters(), key ? () => read('members/' + key) : undefined);
    },
    async summary() {
      const [counts, member] = await Promise.all([read('counts'), key && read('members/' + key)]);
      return result(counts || empty().counts, member);
    },
    async people(cursor) {
      const params = { orderBy: '"$key"', limitToFirst: cursor ? 22 : 21 };
      if (cursor) params.startAt = JSON.stringify(cursor);
      const data = await (await request(path + '/people', 'GET', {}, undefined, params)).json();
      const keys = Object.keys(data || {}).sort().filter(id => !cursor || id > cursor);
      return { ids: keys.slice(0, 20).map(id => data[id]), cursor: keys.length > 20 ? keys[19] : null };
    },
    async remove(all = false) {
      await request(all ? base : path, 'DELETE');
      if (!all) await request(views, 'DELETE');
    }
  };
}
