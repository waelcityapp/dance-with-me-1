if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'ai-studio-cityeve') {
  const { getAdminDb, normalizeServiceAccountField, admin } = await import('./api/_lib/firebaseAdmin.js');
  try {
    if (normalizeServiceAccountField(process.env.FIREBASE_PROJECT_ID,'project_id') !== 'dance-with-me-35e98' || (process.env.FIREBASE_DATABASE_ID || '(default)') !== '(default)') throw Error('project');
    const db = getAdminDb();
    const [snap] = await db.getAll(db.doc('analytics/counters'), { fieldMask:['pwa_installs'] });
    const installs = snap.get('pwa_installs');
    console.log('LEGACY_PWA_CHECK', Number.isSafeInteger(installs) ? installs : snap.exists ? 'no field' : 'no document');
    if (!Number.isSafeInteger(installs)) {
      const query = db.collection('analytics_daily').where('pwa_installs','>',0);
      const aggregate = await query.aggregate({ total:admin.firestore.AggregateField.sum('pwa_installs') }).get();
      console.log('LEGACY_PWA_DAILY_SUM', aggregate.data().total);
    }
  } catch (err) { console.log('LEGACY_PWA_CHECK failed', Number(err.code) || (err.message==='project'?'project':err.name)); }
  finally { await Promise.allSettled(admin.apps.map(a=>a.delete())); }
}
