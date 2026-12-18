import { getPublishedAdState, verifiedAdExpiry, isAdPurgeLocked } from '../../shared/eventExpiry.js';
import { realtimeSocial } from './realtimeSocial.js';

// Server snapshots only. A stale notification must never reopen a retired edition.
export function viewState(snapshot, preview, now = Date.now()) {
  const ad = snapshot.data();
  const revision = snapshot.readTime;
  const change = snapshot.updateTime ?? revision;
  const active = getPublishedAdState(ad, now) === 'active';
  return {
    revision: revision.seconds + '.' + String(revision.nanoseconds).padStart(9, '0'),
    version: change.seconds + '.' + String(change.nanoseconds).padStart(9, '0'),
    checkedAt: revision.seconds * 1000 + Math.floor(revision.nanoseconds / 1e6),
    edition: (preview && ad?.previewEdition) || ad?.edition || 'original',
    until: active ? verifiedAdExpiry(ad) : 0,
    purged: !ad || !!ad.isEmpty || isAdPurgeLocked(ad),
  };
}

export async function publishViewState(snapshot, preview) {
  const store = await realtimeSocial(snapshot.id, undefined, preview);
  await store.syncViews(viewState(snapshot, preview));
}

// Reuse the existing live social validation, including its initial document read.
// Close this watcher with the social stream. Subsequent changes include edits from main.
export function socialSnapshot(event, preview, sync = publishViewState) {
  let stop, first = true;
  let pending = Promise.resolve();
  const initial = new Promise((resolve, reject) => {
    stop = event.onSnapshot(snapshot => {
      if (first && snapshot.exists === false) {
        first = false;
        resolve(snapshot);
        return;
      }
      pending = pending.then(() => sync(snapshot, preview))
        .catch(() => console.warn('Ad status sync unavailable'));
      if (first) {
        first = false;
        resolve(snapshot);
      }
    }, error => {
      if (first) reject(error);
      else console.warn('Ad status subscription ended');
    });
  });
  return { initial, close: async () => { stop?.(); await pending; } };
}

export async function refreshAfterChange(db, eventId) {
  if (!['preview', 'production'].includes(process.env.VERCEL_ENV)) return;
  try {
    await publishViewState(await db.collection('events').doc(eventId).get(), process.env.VERCEL_ENV === 'preview');
  } catch { console.warn('Ad status refresh deferred to social stream'); }
}
