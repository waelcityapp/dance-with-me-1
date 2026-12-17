if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'ai-studio-cityeve') {
  const { getAdminDb, normalizeServiceAccountField, admin } = await import('./api/_lib/firebaseAdmin.js');
  try {
    if (normalizeServiceAccountField(process.env.FIREBASE_PROJECT_ID,'project_id') !== 'dance-with-me-35e98' || (process.env.FIREBASE_DATABASE_ID || '(default)') !== '(default)') throw Error('project');
    const db = getAdminDb();
    const report = (label,value) => console.log('LEGACY_PWA_' + label, value);
    const relevant = /install|pwa|standalone|device|analytic|download|push|subscriber|tracking/i;
    const safe = k => /^[a-zA-Z_]{1,40}$/.test(k) && relevant.test(k);
    const collections = await db.listCollections();
    for (const c of collections.filter(c=>safe(c.id))) report('COL', c.id);
    const analytics = db.doc('analytics/counters');
    const old = await analytics.get();
    for (const k of Object.keys(old.data()||{}).filter(safe)) report('FIELD',k+' '+typeof old.get(k));
    const docs = await db.collection('analytics').listDocuments();
    report('ANALYTICS_DOCS',docs.length);
    for(const d of docs.filter(d=>safe(d.id))) report('DOC',d.id);
    const [sample] = (await db.collection('analytics_daily').where('pwa_installs','>',0).limit(1).get()).docs;
    for(const k of Object.keys(sample?.data()||{}).filter(safe)) report('DAY',k+' '+typeof sample.get(k));
    const users = db.collection('users');
    const fields = ['pwa','pwa_installs','pwaInstalled','pwaInstallDate','pwaInstalledAt','isPwaInstalled','isPWAInstalled','pwaInstall','hasInstalledPwa','installedPwa','appInstalled','appInstalledAt','appInstallDate','hasInstalledApp','isAppInstalled','installed','installedAt','isInstalled','installDate','isStandalone','standalone','lastStandaloneAt','installedDevices','installations'];
    let checked = 0;
    for (const key of fields) {
      try {
        const row = await users.orderBy(key).limit(1).select(key).get();
        if (!row.empty) report('HIT',key);
        checked++;
      } catch { report('SKIP',key); }
    }
    report('CHECKED',checked);
    for (const name of ['preview_pwa_accounts','pwa_accounts']) {
      const n = (await db.collection(name).count().get()).data().count;
      report('TOTAL',name+' '+n);
    }
    report('DONE',true);
  } catch (err) { console.log('LEGACY_PWA_CHECK failed', Number(err.code) || (err.message==='project'?'project':err.name)); }
  finally { await Promise.allSettled(admin.apps.map(a=>a.delete())); }
}
