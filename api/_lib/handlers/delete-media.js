import { canResubmitRejectedAd } from '../../../shared/adRejection.js';
import { createVerify } from 'crypto';
import { v2 as cloudinary } from 'cloudinary';
import { assetReferencePaths, cloudinarySettings, destroyLifecycleAsset, isOwnedAdMedia, loadAssetReferences, makeAdMediaPublicId, makeOwnedPublicId, parseCloudinaryAsset } from '../lifecycleMedia.js';
import { validEventId } from '../adTrackingLinks.js';

import { getAdminDb, normalizeServiceAccountField } from '../firebaseAdmin.js';

const projectId = normalizeServiceAccountField(process.env.FIREBASE_PROJECT_ID, 'project_id')
  || normalizeServiceAccountField(process.env.VITE_FIREBASE_PROJECT_ID, 'project_id')
  || 'dance-with-me-35e98';

const adminEmail = process.env.ADMIN_EMAIL
  || process.env.VITE_ADMIN_EMAIL
  || 'waelvts@gmail.com';

let certCache = null;

async function getFirebaseCerts() {
  if (certCache && certCache.expiresAt > Date.now()) return certCache.certs;

  const response = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!response.ok) throw new Error('Unable to load Firebase token certificates');

  const certs = await response.json();
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] || 3600);
  certCache = { certs, expiresAt: Date.now() + maxAge * 1000 };
  return certs;
}

async function verifyFirebaseToken(req) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;

    const token = header.slice('Bearer '.length).trim();
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const decode = (value) =>
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

    const tokenHeader = decode(parts[0]);
    const tokenPayload = decode(parts[1]);
    if (tokenHeader.alg !== 'RS256' || !tokenHeader.kid) return null;

    const certs = await getFirebaseCerts();
    const certificate = certs[tokenHeader.kid];
    if (!certificate) return null;

    const verifier = createVerify('RSA-SHA256');
    verifier.update(parts[0] + '.' + parts[1]);
    verifier.end();

    if (!verifier.verify(certificate, Buffer.from(parts[2], 'base64url'))) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    if (
      tokenPayload.aud !== projectId ||
      tokenPayload.iss !== 'https://securetoken.google.com/' + projectId ||
      typeof tokenPayload.sub !== 'string' ||
      tokenPayload.exp <= now
    ) {
      return null;
    }

    return tokenPayload;
  } catch {
    return null;
  }
}

function parseFirestoreValue(value) {
  if (!value || typeof value !== 'object') return value;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;
  if (value.mapValue?.fields) return parseFirestoreFields(value.mapValue.fields);
  if (value.arrayValue?.values) return value.arrayValue.values.map(parseFirestoreValue);
  return value;
}

function parseFirestoreFields(fields) {
  if (!fields || typeof fields !== 'object') return {};
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, parseFirestoreValue(value)])
  );
}

async function canSignAdUpload(db, adId, claims) {
  const [submission, event] = await db.getAll(db.collection('ad_submissions').doc(adId), db.collection('events').doc(adId));
  if ((!submission.exists || (submission.get('advertiserId') === claims.sub
      && (submission.get('status') !== 'rejected' || canResubmitRejectedAd(submission.data()))))
    && (!event.exists || event.get('creatorId') === claims.sub)) return true;
  const profile = await db.collection('users').doc(claims.sub).get();
  return !profile.get('isSuspended') && ((claims.email === adminEmail && claims.email_verified === true) || profile.get('isAdmin') === true);
}

async function verifyOwnerSubmission(req, submissionId, url, claims) {
  const token = (req.headers.authorization || '').slice('Bearer '.length);
  const firestoreUrl =
    'https://firestore.googleapis.com/v1/projects/' +
    projectId +
    '/databases/(default)/documents/ad_submissions/' +
    encodeURIComponent(submissionId);

  const response = await fetch(firestoreUrl, {
    headers: { Authorization: 'Bearer ' + token }
  });

  if (!response.ok) {
    return { ok: false, error: 'تعذر التحقق من ملكية الإعلان' };
  }

  const document = await response.json();
  const submission = parseFirestoreFields(document.fields);
  const allowedUrls = [
    submission.mediaUrl,
    submission.previousMediaUrl,
    submission.thumbnailUrl,
    submission.receiptUrl,
    submission.receiptImage,
    submission.eventData?.mediaUrl,
    submission.eventData?.thumbnailUrl,
    submission.eventData?.receiptUrl,
    ...(Array.isArray(submission.retiredMediaUrls) ? submission.retiredMediaUrls : []),
  ].filter((item) => typeof item === 'string' && item.length > 0);

  if (
    submission.advertiserId !== claims.sub ||
    ['approved', 'archived', 'rejected'].includes(submission.status) || submission.rejectionPolicyVersion === 1 ||
    submission.eventData?.id || submission.eventRef != null ||
    !allowedUrls.includes(url)
  ) {
    return {
      ok: false,
      error: 'لا يمكن حذف وسيط إعلان منشور أو إعلان لا يخص هذا الحساب'
    };
  }

  return { ok: true };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const claims = await verifyFirebaseToken(req);
    if (!claims) {
      return res.status(403).json({
        success: false,
        error: 'يجب تسجيل الدخول بحساب Firebase صالح'
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    if (body.action === 'validate-ad-media') {
      if (!validEventId(body.adId) || !Array.isArray(body.assets) || body.assets.length === 0 || body.assets.length > 12) {
        return res.status(400).json({ error: 'INVALID_AD_MEDIA' });
      }
      const config = cloudinarySettings();
      if (!config.cloudName) return res.status(503).json({ error: 'CLOUDINARY_CONFIG_MISSING' });
      const valid = body.assets.every(file => ['ad', 'ad-receipt'].includes(file?.scope)
        && isOwnedAdMedia(parseCloudinaryAsset(file.url, config.cloudName), file.scope, body.adId, config));
      return valid ? res.status(200).json({ success: true }) : res.status(422).json({ error: 'AD_MEDIA_NOT_BOUND' });
    }
    if (body.action === 'sign-lifecycle-upload') {
      if (!['ad', 'ad-receipt', 'booking-receipt'].includes(body.scope)) {
        return res.status(400).json({ success: false, error: 'INVALID_UPLOAD_SCOPE' });
      }
      const resourceType = body.resourceType || 'image';
      if (!['image', 'video'].includes(resourceType) || (body.scope !== 'ad' && resourceType !== 'image')) {
        return res.status(400).json({ success: false, error: 'INVALID_UPLOAD_RESOURCE_TYPE' });
      }
      const config = cloudinarySettings();
      if (!config.cloudName || !config.apiKey || !config.secret) {
        return res.status(503).json({ success: false, error: 'CLOUDINARY_CONFIG_MISSING' });
      }
      if (!config.ownershipSecret) return res.status(503).json({ success: false, error: 'MEDIA_OWNERSHIP_KEY_MISSING' });
      const advertisement = body.scope !== 'booking-receipt';
      if (advertisement && (!validEventId(body.adId) || !await canSignAdUpload(getAdminDb(), body.adId, claims))) {
        return res.status(403).json({ success: false, error: 'AD_UPLOAD_NOT_AUTHORIZED' });
      }
      const params = {
        public_id: advertisement ? makeAdMediaPublicId(body.scope, body.adId, config.ownershipSecret, undefined, resourceType) : makeOwnedPublicId(body.scope, claims.sub, config.ownershipSecret, undefined, resourceType),
        timestamp: Math.floor(Date.now() / 1000),
        overwrite: false,
      };
      return res.json({
        success: true, cloudName: config.cloudName,
        fields: { ...params, api_key: config.apiKey, signature: cloudinary.utils.api_sign_request(params, config.secret) },
      });
    }
    const { url, submissionId } = body;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, error: 'رابط الوسيط مطلوب' });
    }

    const isAdmin = claims.email === adminEmail && claims.email_verified === true
      && !(await getAdminDb().collection('users').doc(claims.sub).get()).get('isSuspended');

    if (!isAdmin) {
      if (!submissionId || typeof submissionId !== 'string') {
        return res.status(403).json({
          success: false,
          error: 'رقم الإعلان مطلوب للتحقق من الملكية'
        });
      }

      const ownership = await verifyOwnerSubmission(req, submissionId, url, claims);
      if (!ownership.ok) {
        return res.status(403).json({ success: false, error: ownership.error });
      }
    }

    if (!url.includes('cloudinary.com')) {
      return res.json({ success: true, message: 'الرابط ليس من Cloudinary' });
    }

    const config = cloudinarySettings();
    const asset = parseCloudinaryAsset(url, config.cloudName);
    if (asset.kind === 'protected' || asset.kind === 'external') {
      return res.json({ success: true, message: 'الوسيط غير تابع لنطاق الحذف' });
    }
    if (asset.kind !== 'cloudinary' || !config.apiKey || !config.secret) {
      return res.status(422).json({ success: false, error: 'تعذر التحقق من معرّف الوسيط' });
    }
    if (!['ad', 'ad-receipt'].some(scope => isOwnedAdMedia(asset, scope, submissionId, config))) {
      return res.status(403).json({ success: false, error: 'تعذر التحقق من ملكية الوسيط' });
    }
    const paths = assetReferencePaths(await loadAssetReferences(getAdminDb(), config.cloudName), asset);
    const ownPath = !isAdmin ? `ad_submissions/${submissionId}` : null;
    if ([...paths].some(path => path !== ownPath)) {
      return res.status(409).json({ success: false, error: 'يُستخدم هذا الوسيط في سجل آخر أو إعلان منشور' });
    }
    const result = await destroyLifecycleAsset(asset, config);
    return res.status(200).json({ success: true, result });
  } catch (error) {
    console.error('delete-media error:', error);
    return res.status(error?.message === 'MEDIA_DELETE_UNCONFIRMED' ? 502 : 500).json({
      success: false,
      error: error instanceof Error ? error.message : 'حدث خطأ غير معروف أثناء الحذف'
    });
  }
}
