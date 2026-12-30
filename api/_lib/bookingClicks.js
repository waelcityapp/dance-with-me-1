import { createHash } from 'node:crypto';
import { connect } from './realtimeSocial.js';
import { campaignReportSource } from '../../shared/adReporting.js';

const hash = value => createHash('sha256').update(value).digest('hex');

export async function bookingStore(eventId, open = connect) {
  const { request, area } = await open(process.env.VERCEL_ENV !== 'production');
  // Sibling of editions: purgeEngagement removes this root only on permanent deletion.
  const base = 'cityeve/' + area + '/' + hash(eventId) + '/bookingClicks';
  const read = async (key, params) => (await request(base + '/' + key, 'GET', {}, undefined, params)).json();
  return {
    async record({ uid, guest, day, source, campaignId, share }) {
      const inc = { '.sv': { increment: 1 } };
      const patch = { presses: inc };
      const key = (uid ? 'u' : 'g') + hash(JSON.stringify([eventId, uid || guest]));
      if (uid || guest) patch['unique/' + key] = true;
      if (uid) {
        const path = 'members/' + key;
        patch[path + '/uid'] = uid;
        patch[path + '/count'] = inc;
        patch[path + '/last'] = { '.sv': 'timestamp' };
      }
      const daily = 'days/' + day + '/';
      // Derive campaign source totals at read time so deleted campaigns drop out.
      if (campaignId) patch[daily + 'campaignCounts/' + campaignId + '/booking'] = inc;
      else patch[daily + source + '_booking'] = inc;
      if (share) patch[daily + 'shareCounts/' + share + '/booking'] = inc;
      await request(base, 'PATCH', {}, JSON.stringify(patch), { print: 'silent' });
    },
    async days(start, end, campaigns) {
      const values = await read('days', { orderBy: '"$key"', startAt: JSON.stringify(start), endAt: JSON.stringify(end) });
      return Object.values(values || {}).map(day => {
        for (const [id, counts] of Object.entries(day.campaignCounts || {})) {
          const campaign = campaigns?.[id];
          if (!campaign || campaign.deleting) { delete day.campaignCounts[id]; continue; }
          const field = campaignReportSource(campaign) + '_booking';
          day[field] = (day[field] || 0) + counts.booking;
        }
        return day;
      });
    },
    async report(db, details, cursor) {
      const keys = Object.keys(await read('unique', { shallow: 'true' }) || {});
      const unique = keys.length;
      if (!details) return { unique };
      const accounts = keys.filter(key => key.startsWith('u')).length;
      const [presses, records] = await Promise.all([
        read('presses'), read('members', { orderBy: '"$key"', limitToFirst: '21',
          ...(cursor ? { startAt: JSON.stringify(cursor) } : {}) })
      ]);
      const entries = Object.entries(records || {}).sort(([a], [b]) => a < b ? -1 : 1);
      const page = entries.slice(0, 20);
      const docs = page.length ? await db.getAll(...page.map(([, row]) => db.collection('users').doc(row.uid)),
        { fieldMask: ['name', 'accountReference'] }) : [];
      const rows = page.map(([, { count, last }], i) => {
        const profile = docs[i].data();
        return { count, last, name: String(profile?.name || '').slice(0, 100),
          reference: String(profile?.accountReference || '').slice(0, 32) };
      });
      return { unique, accounts, guests: unique - accounts, presses: presses || 0, rows, next: entries[20]?.[0] };
    }
  };
}
