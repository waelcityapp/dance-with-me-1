import { getAdminDb } from '../firebaseAdmin.js';
import { assetReferencePaths, cloudinarySettings, destroyLifecycleAsset, isOwnedAsset, loadAssetReferences, parseCloudinaryAsset } from '../lifecycleMedia.js';
import { dateMillis, dayMs } from '../../../shared/eventExpiry.js';

export function bookingReceiptDueAt(booking, event) {
  const original = dateMillis(booking.eventDate);
  const current = dateMillis(event?.eventDate);
  const date = Number.isFinite(original) ? original : current;
  return Number.isFinite(date) ? date + dayMs : NaN;
}

export async function deleteBookingReceipt(db, snapshot, now, getReferences, config, removeMedia) {
  const booking = snapshot.data();
  let event;
  if (!Number.isFinite(dateMillis(booking.eventDate)) && typeof booking.eventId === 'string' && !booking.eventId.includes('/')) {
    event = (await db.collection('events').doc(booking.eventId).get()).data();
  }
  const urls = [booking.receiptImage, booking.receiptUrl].filter(Boolean);
  if (!urls.length || !(bookingReceiptDueAt(booking, event) <= now)) return false;
  const assets = new Map();
  for (const url of urls) {
    const asset = parseCloudinaryAsset(url, config.cloudName);
    if (asset.kind === 'inline') continue;
    if (asset.kind !== 'cloudinary') throw new Error('BOOKING_RECEIPT_OWNERSHIP_UNVERIFIED');
    if (asset.publicId.startsWith('cityeve-managed/') && !isOwnedAsset(asset, 'booking-receipt', booking.userId, config.secret)) {
      throw new Error('BOOKING_RECEIPT_OWNERSHIP_UNVERIFIED');
    }
    assets.set(asset.key, asset);
  }
  if (assets.size) {
    const index = await getReferences();
    if ([...assets.values()].some(asset => [...assetReferencePaths(index, asset)].some(path => path !== snapshot.ref.path))) {
      throw new Error('BOOKING_RECEIPT_SHARED');
    }
  }
  for (const asset of assets.values()) await removeMedia(asset, config);
  await db.runTransaction(async tx => {
    const fresh = await tx.get(snapshot.ref);
    if (!fresh.exists) return;
    if (fresh.get('receiptImage') !== booking.receiptImage || fresh.get('receiptUrl') !== booking.receiptUrl) {
      throw new Error('BOOKING_RECEIPT_CHANGED');
    }
    if (fresh.get('deletedFromBookingsAt')) {
      if (fresh.get('bookingOccurrenceId')) tx.delete(db.collection('booking_ticket_scopes').doc(snapshot.id));
      tx.delete(snapshot.ref);
    }
    else tx.update(snapshot.ref, { receiptImage: '', receiptUrl: '', receiptDeletedAt: new Date(now).toISOString() });
  });
  return true;
}

export function createBookingReceiptHandler({
  getDb = getAdminDb,
  canWrite = () => process.env.VERCEL_ENV === 'production',
  clock = Date.now,
  getMediaConfig = cloudinarySettings,
  getIndex = loadAssetReferences,
  removeMedia = destroyLifecycleAsset,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ success: false, error: 'Unauthorized' });
    if (!canWrite()) return res.status(503).json({ success: false, error: 'RECEIPT_WRITES_DISABLED' });

    try {
      const db = getDb();
      const now = clock();
      const config = getMediaConfig();
      let index;
      const getReferences = () => index ??= getIndex(db, config.cloudName);
      const query = db.collection('bookings').select('eventId', 'eventDate', 'receiptImage', 'receiptUrl', 'userId');
      let checked = 0;
      let cleaned = 0;
      let failed = 0;
      for await (const snapshot of query.stream()) {
        checked += 1;
        try {
          if (await deleteBookingReceipt(db, snapshot, now, getReferences, config, removeMedia)) cleaned++;
        } catch (error) {
          failed += 1;
          console.warn('Booking receipt cleanup retry:', snapshot.id, error.code ?? error.message);
        }
      }
      return res.status(failed ? 503 : 200).json({ success: failed === 0, checked, cleaned, failed, ranAt: new Date(now).toISOString() });
    } catch (error) {
      console.warn('Booking receipt cleanup unavailable:', error.code ?? error.message);
      return res.status(503).json({ success: false, error: 'BOOKING_RECEIPT_CLEANUP_UNAVAILABLE' });
    }
  };
}

export default createBookingReceiptHandler();
