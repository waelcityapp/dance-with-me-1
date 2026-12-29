import { bronze } from '../bronze.js';
import { eliteStore } from '../eliteStore.js';
import { ownerLink, clubOwnerEmail, recordClick, reportClicks, marketing } from '../clubClicks.js';
import { admin, getAdminApp, getAdminDb } from '../firebaseAdmin.js';

export default function club(req, res) {
  return handleClub(req, res, () => admin.auth(getAdminApp()), getAdminDb);
}

export async function handleClub(req, res, auth, db) {
  res.setHeader('Cache-Control', 'private, no-store');
  const membership = req.query?.bronze !== undefined;
  if (!membership && req.method === 'POST') return recordClick(req, res, auth, db);
  if (req.method !== 'GET' && !(membership && req.method === 'POST')) return res.status(405).end();
  // No analytics or account details are returned by the readiness probe.
  if (req.query?.health === 'elite-storage' && req.query?.range === undefined && req.query?.marketing === undefined) {
    try {
      await eliteStore(db);
      return res.status(204).end();
    } catch (error) {
      console.warn('Elite storage unavailable', String(error?.message || '').slice(0,60));
      return res.status(503).end();
    }
  }
  if(req.query?.bronze==='verify' && req.method==='POST'){
    try{return await bronze(req,res,db(),null,false,null)}catch{return res.status(503).end()}
  }
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1];
  if (!token) return res.status(401).end();
  try {
    const service = auth();
    const actor = await service.verifyIdToken(token, true);
    const ownerStatus = ['status','finish','device','myPhoto','identityRequest','profileSave','profileRequest'].includes(req.query?.bronze) && actor.email_verified===true &&
      !!clubOwnerEmail() && actor.email?.trim().toLowerCase()===clubOwnerEmail();
    if (membership && !ownerStatus && ['status','apply','finish','device','myPhoto','identityRequest','profileSave','profileRequest'].includes(req.query.bronze)) {
      if (!actor.uid) return res.status(403).end();
      const member = await db().collection('users').doc(actor.uid).get();
      if (!member.exists || member.data()?.isSuspended) return res.status(403).end();
      return await bronze(req,res,db(),actor,false,service);
    }
    const email = clubOwnerEmail();
    if (!email || !actor.uid || actor.email_verified !== true || actor.email?.trim().toLowerCase() !== email) {
      return res.status(403).end();
    }
    const owner = await service.getUserByEmail(email);
    if (owner.uid !== actor.uid || !owner.emailVerified || owner.disabled) return res.status(403).end();
    const profile = await db().collection('users').doc(actor.uid).get();
    if (!profile.exists || profile.data()?.isSuspended) return res.status(403).end();
    if (membership) return await bronze(req,res,db(),actor,true,service);
    if (req.query?.marketing !== undefined) return await marketing(req.query.marketing,res,db,actor.uid);
    if (req.query?.range !== undefined) return reportClicks(req.query.range, res, db);
    return res.status(200).json({
      title: 'CityEve Elite', referral: ownerLink(actor.uid),
      ar: 'شبكة ثقة متبادلة بين الأشخاص والأماكن، تقوم على الهوية الموثّقة والمسؤولية المشتركة.',
      en: 'A network of trust between people and places, built on verified identity and shared accountability.',
    });
  } catch (error) {
    const code = error?.code;
    if (['auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token', 'auth/argument-error'].includes(code)) return res.status(401).end();
    if (['auth/user-disabled','auth/user-not-found'].includes(code)) return res.status(403).end();
    console.warn('Club verification failed', typeof code === 'string' && /^auth\/[a-z-]+$/.test(code) ? code : 'unavailable');
    return res.status(503).end();
  }
}
