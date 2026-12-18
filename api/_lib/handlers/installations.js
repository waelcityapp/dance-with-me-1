import { admin, getAdminApp, getAdminDb, isAdminProfile } from '../firebaseAdmin.js';

const pageSize = 50;
const validUid = id => typeof id === 'string' && id.length > 0 && id.length <= 128 && !id.includes('/') && !['.', '..'].includes(id);

export function installationHandler({
  verify = token => getAdminApp().auth().verifyIdToken(token, true),
  database = getAdminDb,
  environment = process.env.VERCEL_ENV,
} = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const fail = status => res.status(status).json({error:status});
    if (!['GET','POST'].includes(req.method)) return fail(405);
    if (!['preview','production'].includes(environment)) return fail(503);
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return fail(401);
    let actor;
    try { actor = await verify(token); } catch { return fail(401); }
    if (!validUid(actor.uid) || actor.firebase?.sign_in_provider === 'anonymous') return fail(401);
    const preview = environment === 'preview';
    try {
      const db = database();
      const profile = (await db.collection('users').doc(actor.uid).get()).data();
      if (!profile || profile.isSuspended) return fail(403);
      const records = db.collection(preview ? 'preview_pwa_accounts' : 'pwa_accounts');
      if (req.method === 'POST') {
        const source = req.body?.source;
        if (!['appinstalled','standalone'].includes(source)) return fail(400);
        // A standalone launch identifies an account, not the date of an old install.
        const time = source === 'appinstalled' ? req.body.at : null;
        if (source === 'appinstalled' && (!Number.isSafeInteger(time) || time < Date.UTC(2026,11,17) || time > Date.now()+300000)) return fail(400);
        try {
          await records.doc(actor.uid).create({installedAt: time});
        } catch (error) {
          // First observation wins, even across devices or concurrent retries.
          if (error.code !== 6 && error.code !== 'already-exists') throw error;
        }
        return res.json({ok:true});
      }
      if (!isAdminProfile(actor, profile)) return fail(403);
      const after = req.query?.after;
      if (after !== undefined && !validUid(after)) return fail(400);
      let query = records.orderBy(admin.firestore.FieldPath.documentId());
      if (after) query = query.startAfter(after);
      const page = await query.limit(pageSize + 1).get();
      const items = page.docs.slice(0, pageSize).map(row => {
        const installedAt = row.get('installedAt') ?? null;
        // Account documents are create-only. Creation time also covers older
        // standalone launches without backfilling or changing the install count.
        const firstSeenAt = installedAt === null ? row.createTime?.toMillis() ?? null : null;
        return {id:row.id, installedAt, firstSeenAt};
      });
      const next = page.docs.length > pageSize ? items.at(-1).id : null;
      if (after) return res.json({preview, items, next});
      // A standalone launch identifies an account but does not prove a new install.
      let total = items.length;
      let installs = items.filter(row => row.installedAt > 0).length;
      if (next) {
        const [all, dated] = await Promise.all([
          records.count().get(), records.where('installedAt', '>', 0).count().get(),
        ]);
        total = all.data().count;
        installs = dated.data().count;
      }
      return res.json({preview, total, installs, items, next});
    } catch { return fail(503); }
  };
}

export default installationHandler();
