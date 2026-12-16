import { realtimeSocial } from './realtimeSocial.js';
import { admin } from './firebaseAdmin.js';
import { editionKey, validEdition } from '../../shared/adEdition.js';

async function removeFavorites(db, key) {
  const users = db.collection('users').where('likedEventIds', 'array-contains', key).select('likedEventIds');
  // Never overwrite concurrently saved favorites or booking links.
  for await (const profile of users.stream()) {
    await profile.ref.update({ likedEventIds: admin.firestore.FieldValue.arrayRemove(key) })
      .catch(error => { if (error.code !== 5 && error.code !== 'not-found') throw error; });
  }
}

async function removeEdition(db, eventId, version, preview) {
  if (version !== '' && !validEdition(version)) throw Error('BAD_RETIRED_EDITION');
  await (await realtimeSocial(eventId, version, preview)).remove();
  const base = db.collection(preview ? 'event_social_preview' : 'event_social').doc(eventId);
  if (version) {
    await db.recursiveDelete(base.collection('editions').doc(version));
  } else {
    // The legacy root also parents new editions. Only retire its own members.
    await db.recursiveDelete(base.collection('members'));
    await base.delete();
  }
  if (!preview) {
    const report = db.collection('ad_reports').doc(eventId);
    await (version ? report.collection('view_editions').doc(version) : report.collection('public').doc('views')).delete();
  }
  if (!preview || version) await removeFavorites(db, editionKey(eventId, version));
}

export async function drainEditions(db, snapshot, preview = false) {
  const field = preview ? 'previewRetiredEditions' : 'retiredEditions';
  const pending = preview ? 'previewCleanupPending' : 'editionCleanupPending';
  const retired = snapshot.get(field) || [];
  for (const version of retired) {
    if (version === (snapshot.get(preview ? 'previewEdition' : 'edition') || '')) throw Error('CURRENT_EDITION');
    await removeEdition(db, snapshot.id, version, preview);
  }
  await db.runTransaction(async tx => {
    const fresh = await tx.get(snapshot.ref);
    if (!fresh.exists) return;
    const remaining = (fresh.get(field) || []).filter(id => !retired.includes(id));
    tx.update(snapshot.ref, { [field]: remaining, [pending]: remaining.length > 0 });
  });
}

export async function purgeEngagement(db, snapshot) {
  for (const field of ['edition', 'previewEdition', 'retiredEditions', 'previewRetiredEditions']) {
    for (const version of [snapshot.get(field)].flat().filter(validEdition)) {
      await removeFavorites(db, editionKey(snapshot.id, version));
    }
  }
  for (const preview of [false, true]) await (await realtimeSocial(snapshot.id, undefined, preview)).remove(true);
  for (const collection of ['event_social', 'event_social_preview']) {
    await db.recursiveDelete(db.collection(collection).doc(snapshot.id));
  }
}
