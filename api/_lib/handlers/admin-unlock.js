import crypto from 'node:crypto';
import { getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { canResumePanel, grantAdReportAccess, matchesConfiguredAdReportOwner } from '../adReportAccess.js';

const cookieName = '__Host-cityeve-panel';
const digest = proof => crypto.createHash('sha256').update(proof).digest('hex');

function reply(res, status, body) { return res.status(status).json(body); }
function sameSecret(input, secret) {
  const left = Buffer.from(String(input || ''), 'utf8');
  const right = Buffer.from(String(secret || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export default function handler(req, res) {
  return handleUnlock(req, res, verifyRequestUser, getAdminDb);
}

export async function handleUnlock(req, res, verify, database) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return reply(res, 204, {});
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return reply(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }
  try {
    const actor = await verify(req);
    const ownerEmail = String(process.env.ADMIN_EMAIL || 'waelvts@gmail.com').trim().toLowerCase();
    const db = database();
    const forAdReports = req.body?.purpose === 'ad_reports';
    const profile = await db.collection('users').doc(actor.uid).get();
    if (profile.data()?.isSuspended) return reply(res, 403, { error: 'ADMIN_ACCOUNT_REQUIRED' });
    const isOwner = String(actor.email || '').trim().toLowerCase() === ownerEmail && actor.email_verified === true;
    const isReportOwner = forAdReports && actor.email_verified === true && matchesConfiguredAdReportOwner(actor);
    if (!isOwner && !isReportOwner && profile.data()?.isAdmin !== true) return reply(res, 403, { error: 'ADMIN_ACCOUNT_REQUIRED' });
    const secret = process.env.ADMIN_UNLOCK_CODE;
    if (!secret) return reply(res, 503, { error: 'ADMIN_UNLOCK_NOT_CONFIGURED' });
    if (req.body?.purpose === 'resume_panel') {
      const cookie = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='));
      const proof = cookie?.slice(cookieName.length + 1);
      if (!profile.exists || !proof || !/^[a-f0-9]{64}$/.test(proof) ||
          !await canResumePanel(db, actor, digest(proof))) {
        return reply(res, 403, { error: 'PANEL_LOCKED' });
      }
      return reply(res, 200, { ok: true });
    }
    if (!sameSecret(req.body?.code, secret)) return reply(res, 401, { error: 'INVALID_CODE' });
    const proof = forAdReports ? null : crypto.randomBytes(32).toString('hex');
    const reportAccessGranted = await grantAdReportAccess(db, actor, Date.now(), proof && digest(proof)).catch(error => {
      console.error('Ad report access could not be saved:', error.message);
      return false;
    });
    if (proof && reportAccessGranted) {
      res.setHeader('Set-Cookie', cookieName + '=' + proof + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900');
    }
    if (forAdReports && !reportAccessGranted) {
      return reply(res, 503, { error: 'AD_REPORT_ACCESS_UNAVAILABLE' });
    }
    return reply(res, 200, { ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
    return reply(res, message === 'UNAUTHENTICATED' ? 401 : 500, { error: message });
  }
}
