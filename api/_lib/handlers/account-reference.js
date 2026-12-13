import { getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';

const ownerEmail = (process.env.ADMIN_EMAIL || 'waelvts@gmail.com').trim().toLowerCase();
const reserved = 'CE1000';

export async function allocateReference(db, uid, owner = false) {
  const users = db.collection('users');
  const profile = users.doc(uid);
  const counter = db.doc('system_counters/user_account_reference');
  return db.runTransaction(async tx => {
    const user = await tx.get(profile);
    if (!user.exists) throw new Error('USER_NOT_FOUND');
    const current = String(user.get('accountReference') || '').trim();
    if (/^CE\d{5,}$/.test(current) || current === reserved) return current;
    const legacy = current.match(/^CE-(\d{5,})$/);
    if (current && !legacy) throw new Error('REFERENCE_REVIEW');
    const now = new Date().toISOString();
    // Serialize allocations on the existing counter. Never reset a missing/broken counter.
    const saved = await tx.get(counter);
    const last = Number(saved.data()?.lastNumber);
    if (!Number.isSafeInteger(last) || last < 10000) throw new Error('COUNTER_REVIEW');
    let next = last;
    let reference;
    if (owner || legacy) {
      reference = owner ? reserved : 'CE' + legacy[1];
      if (!(await tx.get(users.where('accountReference', '==', reference).limit(1))).empty) {
        throw new Error('REFERENCE_REVIEW');
      }
      if (!owner) next = Math.max(last, Number(legacy[1]));
    } else {
      // Check indexed values as well, including pre-migration references.
      for (let i = 0; i < 10; i++) {
        next++;
        const used = await tx.get(users.where('accountReference', 'in', ['CE'+next, 'CE-'+next]).limit(1));
        if (used.empty) { reference = 'CE'+next; break; }
      }
    }
    if (!reference || !Number.isSafeInteger(next)) throw new Error('COUNTER_REVIEW');
    if (next > last) tx.update(counter, { lastNumber: next, updatedAt: now });
    tx.update(profile, { accountReference: reference, accountReferenceUpdatedAt: now,
      ...(!current ? {accountReferenceCreatedAt: now} : {}) });
    return reference;
  }, {maxAttempts: 10});
}

export function referenceHandler(verify = verifyRequestUser, database = getAdminDb) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({error:'METHOD_NOT_ALLOWED'});
    const actor = await verify(req).catch(() => null);
    if (!actor?.uid) return res.status(401).json({error:'UNAUTHENTICATED'});
    const uid = String(req.body?.userId ?? actor.uid).trim();
    if (!uid || uid.includes('/')) return res.status(400).json({error:'INVALID_USER_ID'});
    const owner = actor.email_verified === true && actor.email?.trim().toLowerCase() === ownerEmail;
    if (uid !== actor.uid && !owner) return res.status(403).json({error:'FORBIDDEN'});
    try {
      const accountReference = await allocateReference(database(), uid, owner && uid === actor.uid);
      return res.status(200).json({ok:true, accountReference});
    } catch (error) {
      const status = error.message === 'USER_NOT_FOUND' ? 404 :
        ['REFERENCE_REVIEW','COUNTER_REVIEW'].includes(error.message) ? 409 : 503;
      return res.status(status).json({error:status === 503 ? 'REFERENCE_UNAVAILABLE' : error.message});
    }
  };
}

export default referenceHandler();
