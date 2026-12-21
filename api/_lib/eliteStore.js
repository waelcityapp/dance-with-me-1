// Private server-side store. The connector verifies the project's URL and
// denies access if any client rule could expose this subtree.
import { connect } from './realtimeSocial.js';

const dateKey = /^\d{4}-\d{2}-\d{2}$/;
const hex = /^[a-f0-9]{64}$/;
const codeKey = /^[a-f0-9-]{36}$/;
const json = { 'Content-Type': 'application/json' };

export async function eliteStore(db) {
  const env = process.env;
  const preview = env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'ai-studio-cityeve';
  const emulator = !env.VERCEL_ENV && env.FIRESTORE_EMULATOR_HOST &&
    env.FIREBASE_DATABASE_EMULATOR_HOST === '127.0.0.1:9105' && env.GCLOUD_PROJECT === 'demo-cityeve-ad-reports';
  if (!preview && !emulator) throw Error('Elite preview only');
  const { request, area } = await connect(true);
  return openEliteStore(request, 'cityeve/' + area + '/eliteV1', db, preview ? 'preview' : 'emulator');
}

export async function openEliteStore(request, root, db, scope) {
  const read = async (path, params) => (await request(root + '/' + path, 'GET', {}, undefined, params)).json();
  // Publish the entire initial snapshot and marker together. Concurrent cold
  // starts cannot replace a live record. Never remove the Firestore originals.
  if (await read('ready') !== true) {
    const seed = { visits: {}, daily: {}, days: {}, codes: {}, ready: true };
    const legacy = db().collection('club_clicks').doc(scope);
    for (const group of ['daily','visits']) {
      for await (const doc of legacy.collection(group).stream()) {
        const row = doc.data();
        if (!dateKey.test(row.day) || !hex.test(row.key) ||
            (group === 'visits' ? !hex.test(doc.id) : doc.id !== row.day + '_' + row.key))
          throw Error('Invalid legacy record');
        (seed[group][row.day] ??= {})[doc.id] = row;
        if (group === 'visits') {
          seed.days[doc.id] = row.day;
          if (row.code) {
            if (!codeKey.test(row.code)) throw Error('Invalid legacy link');
            seed.codes[row.code] = { key: row.key, name: row.name ?? '' };
          }
        }
      }
    }
    const result = await request(root,'PUT',{...json,'if-match':'null_etag'},JSON.stringify(seed),{print:'silent'});
    await result.body?.cancel();
    if (!result.ok && await read('ready') !== true) throw Error('Incomplete Elite migration');
  }

  async function change(path, fn) {
    for (let i=0; i<8; i++) {
      const response = await request(root+'/'+path,'GET',{'X-Firebase-ETag':'true'});
      const current = await response.json();
      const next = fn(current);
      if (next === current) return current;
      const etag = response.headers.get('etag');
      if (!etag) throw Error('Missing ETag');
      const write = await request(root+'/'+path,'PUT',{...json,'if-match':etag},JSON.stringify(next),{print:'silent'});
      await write.body?.cancel();
      if (write.ok) return next;
      if (write.status !== 412) break;
    }
    throw Error('Elite write conflict');
  }
  return {
    click(day,key,name,now) {
      return change('daily/'+day+'/'+day+'_'+key, old =>
        old && now-old.last<1500 ? old : {
          day,key,name,first:old?.first ?? now,last:now,clicks:(old?.clicks ?? 0)+1
        });
    },
    async visit(id,today,merge) {
      // A session can stay open across Cairo midnight.
      const day = await change('days/'+id, old => old ?? today);
      const row = await change('visits/'+day+'/'+id, old => merge(old,day));
      if (row.code) await change('codes/'+row.code, old => old ?? {key:row.key,name:row.name ?? ''});
    },
    async *rows(group,from) {
      const days = from === new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo'}).format(Date.now())
        ? [from] : Object.keys(await read(group,{shallow:'true'}) ?? {}).filter(d=>d>=from).sort();
      for (const day of days) {
        const rows = await read(group+'/'+day) ?? {};
        for (const id of Object.keys(rows).sort()) {
          const row = rows[id];
          // Realtime Database drops null properties.
          yield {...row,name:row.name ?? null};
        }
      }
    },
    code: code => codeKey.test(code) ? read('codes/'+code) : null
  };
}
