import { getAdminDb, normalizeServiceAccountField } from '../api/_lib/firebaseAdmin.js';

const [project, reference, mode] = process.argv.slice(2);
if (!project || !/^[1-9]\d{0,14}$/.test(reference || '') || ![undefined, '--apply'].includes(mode) || process.argv.length > 5) {
  throw new Error('Usage: node scripts/recount-ad-favorites.mjs <project-id> <event-reference> [--apply]');
}
const configuredProject = normalizeServiceAccountField(process.env.FIREBASE_PROJECT_ID, 'project_id');
if (configuredProject !== project) throw new Error('The configured Firebase project must match the explicit project ID.');

const db = getAdminDb();
const result = await db.runTransaction(async transaction => {
  const matches = await transaction.get(db.collection('events')
    .where('eventRef', 'in', [reference, Number(reference)]).limit(2));
  if (matches.size !== 1) throw new Error('Expected exactly one event with the requested reference.');

  const event = matches.docs[0];
  const favorites = await transaction.get(db.collection('users')
    .where('likedEventIds', 'array-contains', event.id).count());
  const previous = event.get('likesCount') ?? null;
  const actual = favorites.data().count;
  const updated = mode === '--apply' && previous !== actual;
  if (updated) transaction.update(event.ref, { likesCount: actual });
  return { reference, previous, actual, updated };
});
console.log(JSON.stringify(result, null, 2));
