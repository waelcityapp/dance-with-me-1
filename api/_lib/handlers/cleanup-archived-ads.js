import { v2 as cloudinary } from 'cloudinary';
import { getAdminDb } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';

const retentionMs = 30 * 86400000;

const extractPublicId = (url) => {
  if (!url || typeof url !== 'string' || !url.includes('cloudinary.com')) return null;
  const uploadIndex = url.indexOf('/upload/');
  if (uploadIndex < 0) return null;

  let path = url.slice(uploadIndex + '/upload/'.length).split('?')[0].split('#')[0];
  const segments = path.split('/').filter(Boolean);
  const clean = segments.filter((segment) => {
    if (/^v\\d+$/.test(segment)) return false;
    return !(segment.includes(',') || (segment.includes('_') && /^(c_|w_|h_|f_|q_|l_|g_|b_|so_|e_)/.test(segment)));
  });

  if (!clean.length) return null;
  const fullPath = clean.join('/');
  return fullPath.replace(/\\.[^.]+$/, '');
};

const protectedAssets = ['fbyjfjq8equle5pl7kwz', 'r5uj8nyeht88n4wqdihq'];

const destroyMedia = async (url, resourceType = 'image') => {
  if (!url || typeof url !== 'string' || !url.includes('cloudinary.com')) return true;
  if (protectedAssets.some((asset) => url.includes(asset))) return true;

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY || process.env.VITE_CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET || process.env.VITE_CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    console.error('Cloudinary credentials are missing; keeping the Firestore record for retry.');
    return false;
  }

  let asset;
  try {
    asset = new URL(url);
  } catch {
    return true;
  }
  if (asset.hostname !== 'res.cloudinary.com' || asset.pathname.split('/')[1] !== cloudName) return true;
  const publicId = extractPublicId(url);
  if (!publicId) return true;
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType === 'video' ? 'video' : 'image',
      invalidate: true
    });
    return result?.result === 'ok' || result?.result === 'not found';
  } catch (error) {
    console.error('Cloudinary deletion failed:', publicId, error);
    return false;
  }
};

async function findEvent(db, sub) {
  const events = db.collection('events');
  const id = sub.eventData?.id;
  if (validEventId(id)) return events.doc(id).get();
  if (!Number.isSafeInteger(sub.eventRef)) return null;
  const matches = await events.where('eventRef', '==', sub.eventRef).limit(2).get();
  return matches.size === 1 ? matches.docs[0] : null;
}

function linksSubmission(event, submission) {
  if (event.archiveSubmissionId) return event.archiveSubmissionId === submission.id;
  return Number.isSafeInteger(event.eventRef) && event.eventRef === submission.get('eventRef')
    && typeof event.creatorId === 'string' && event.creatorId.length > 0 && event.creatorId === submission.get('advertiserId');
}

export function createArchiveCleanupHandler({
  getDb = getAdminDb,
  canWrite = () => process.env.VERCEL_ENV === 'production' && process.env.ARCHIVE_PURGE_ENABLED === 'true',
  clock = Date.now,
  removeMedia = destroyMedia,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    if (!canWrite()) return res.status(503).json({ success: false, error: 'ARCHIVE_WRITES_DISABLED' });

    const db = getDb();
    const now = clock();
    const submissions = await db.collection('ad_submissions').where('status', 'in', ['approved', 'archived']).get();
    let archived = 0;
    let purged = 0;
    let failed = 0;

    for (const submission of submissions.docs) {
      try {
        const sub = submission.data();
        if (sub.removedFromAdvertiserAt) continue;
        const snapshot = await findEvent(db, sub);
        if (!snapshot?.exists) continue;
        // Submission owners can edit their copy. The published event controls eligibility.
        const eligible = await db.runTransaction(async tx => {
          const [eventSnapshot, currentSubmission] = await tx.getAll(snapshot.ref, submission.ref);
          const event = eventSnapshot.data();
          if (!event || !currentSubmission.exists || currentSubmission.get('removedFromAdvertiserAt')
            || !['approved', 'archived'].includes(currentSubmission.get('status'))
            || !linksSubmission(event, currentSubmission)) return null;
          const archivedAt = Date.parse(event.archivedAt);
          const expiresAt = Date.parse(event.archiveExpiresAt);
          if (!Number.isFinite(archivedAt)) {
            if (!Number.isFinite(expiresAt) || expiresAt > now) return null;
            const date = new Date(expiresAt).toISOString();
            tx.update(eventSnapshot.ref, { isPaused: true, isArchived: true, seoIndexable: false, archivedAt: date });
            tx.update(currentSubmission.ref, { status: 'archived', archivedAt: date });
            return { archived: true };
          }
          if (now - archivedAt < retentionMs) return null;
          tx.update(eventSnapshot.ref, { isPaused: true, isArchived: true, seoIndexable: false, archivePurgeStarted: true });
          return { event };
        });
        if (!eligible) continue;
        if (eligible.archived) {
          archived += 1;
          continue;
        }

        const { event } = eligible;
        // Only use media from the published event. Receipt URLs need independent ownership verification.
        const bookings = await db.collection('bookings').where('eventId', '==', snapshot.id).get();
        const assets = new Map([[event.thumbnailUrl, 'image'], [event.mediaUrl, event.mediaType || 'image']]);
        for (const [url, type] of assets) {
          if (!url) continue;
          if (!(await removeMedia(url, type))) throw new Error('ARCHIVE_MEDIA_DELETE_FAILED');
        }
        await db.recursiveDelete(db.collection('ad_reports').doc(snapshot.id));
        for (const booking of bookings.docs) {
          const data = booking.data();
          if (!data.receiptImage && !data.receiptUrl) await booking.ref.delete();
        }
        await db.batch().delete(snapshot.ref).delete(submission.ref).commit();
        purged += 1;
      } catch (error) {
        failed += 1;
        console.error('Archive cleanup failed for', submission.id, error.code ?? error.message);
      }
    }

    return res.status(200).json({ success: true, archived, purged, failed, checked: submissions.size, ranAt: new Date(now).toISOString() });
  };
}

export default createArchiveCleanupHandler();
