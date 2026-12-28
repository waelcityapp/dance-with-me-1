const firstNumber = 11009995;

function publicStatus(row) {
  if (!row) return { status: 'new' };
  const { status, number, expiresAt } = row;
  return { status: expiresAt && expiresAt <= Date.now() ? 'expired' : status, number, expiresAt };
}

export async function bronze(req, res, db, actor, owner) {
  const action = req.query.bronze;
  const production = process.env.VERCEL_ENV === 'production';
  const root = db.collection('eliteMemberships').doc(production ? 'production' : 'preview');
  const members = root.collection('members');
  const self = members.doc(actor.uid);
  if (action === 'status') return res.json(publicStatus((await self.get()).data()));
  if (action === 'apply' && req.method === 'POST') {
    const name = String(req.body?.name ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim().replace(/[ ()-]/g, '');
    if (name.length < 2 || name.length > 100 || !/^\+?[0-9]{8,15}$/.test(phone))
      return res.status(400).end();
    const result = await db.runTransaction(async tx => {
      const prior = (await tx.get(self)).data();
      if (prior) return publicStatus(prior);
      const row = { name, phone, status: 'pending', createdAt: Date.now(), tier: 'bronze' };
      tx.create(self, row);
      return publicStatus(row);
    });
    return res.json(result);
  }
  if (!owner) return res.status(403).end();
  if (action === 'pending' || action === 'approved') {
    let query = members.where('status', '==', action).orderBy('__name__');
    if (req.query.after) query = query.startAfter(req.query.after);
    const snap = await query.limit(51).get();
    const rows = snap.docs.slice(0,50).map(doc => ({ id: doc.id, ...doc.data(), ...publicStatus(doc.data()) }));
    return res.json({ rows, next: snap.size > 50 ? rows[49].id : null });
  }
  const { id, decision } = req.body || {};
  if (action !== 'review' || req.method !== 'POST' || !['approved','rejected'].includes(decision)
      || typeof id !== 'string' || !id || id.includes('/')) return res.status(400).end();
  const ref = members.doc(id);
  const result = await db.runTransaction(async tx => {
    const row = (await tx.get(ref)).data();
    if (row?.status !== 'pending') return null;
    const reviewedAt = Date.now();
    const update = { status: decision, reviewedAt, reviewedBy: actor.uid };
    if (decision === 'approved') {
      const number = (await tx.get(root)).data()?.nextNumber ?? firstNumber;
      if (!Number.isSafeInteger(number) || number < firstNumber) throw Error('Invalid sequence');
      const expiry = new Date(reviewedAt);
      expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
      if (expiry.getUTCMonth() !== new Date(reviewedAt).getUTCMonth()) expiry.setUTCDate(0);
      tx.create(root.collection('numbers').doc(String(number)), { uid: id });
      tx.set(root, { nextNumber: number + 1 }, { merge: true });
      Object.assign(update, { number, expiresAt: expiry.getTime(), price: 0 });
    }
    tx.update(ref, update);
    return publicStatus(update);
  });
  return result ? res.json(result) : res.status(409).end();
}
