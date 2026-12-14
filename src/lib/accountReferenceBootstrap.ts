import { serializeProfile } from '../../shared/signupGuard';
import { publishBadges } from './profileBadges';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from './firebase';

const LOCAL_USER_KEY = 'dwm_user_v1';
let liveUserId: string | null = null;
let stopLiveUserSync: (() => void) | null = null;
const pending = new Map<string, Promise<string | null>>();

export function ensureAccountReference(userId: string): Promise<string | null> {
  const actor = auth.currentUser;
  if (!actor || !userId) return Promise.resolve(null);
  const key = actor.uid + ':' + userId;
  const existing = pending.get(key);
  if (existing) return existing;
  const request = actor.getIdToken().then(async token => {
    const response = await fetch('/api/account-reference', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (!response.ok) throw new Error('REFERENCE_' + response.status);
    const { accountReference } = await response.json();
    if (typeof accountReference !== 'string') throw new Error('REFERENCE_MISSING');
    syncCachedReference(userId, accountReference);
    return accountReference;
  }).catch(error => {
    console.warn('Could not assign account reference', error);
    return null;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

function readCachedUser(): any | null {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(nextUser: any) {
  try {
    localStorage.setItem(LOCAL_USER_KEY, serializeProfile(nextUser));
  } catch {
    // Firestore remains the source of truth.
  }
}

function syncCachedReference(userId: string, accountReference: string | null) {
  if (!accountReference || auth.currentUser?.uid !== userId) return;
  window.dispatchEvent(new CustomEvent('cityeve-reference', { detail: { userId, accountReference } }));
  const cachedUser = readCachedUser();
  if (cachedUser?.id === userId && cachedUser.accountReference !== accountReference) {
    writeCachedUser({ ...cachedUser, accountReference });
  }
}

function ensureLiveUserSync(userId: string) {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId || liveUserId === cleanUserId) return;

  if (stopLiveUserSync) stopLiveUserSync();
  liveUserId = cleanUserId;

  let attempted = false;
  let retry: number | undefined;
  let published = '';
  const unsubscribe = onSnapshot(
    doc(db, 'users', cleanUserId),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (auth.currentUser?.uid !== cleanUserId || stopLiveUserSync !== stop) return;
      if (!snapshot.exists()) {
        publishBadges(null);
        return;
      }
      const firestoreUser = snapshot.data();
      publishBadges({
        id: cleanUserId,
        accountReference: firestoreUser.accountReference,
        isMarketer: firestoreUser.isMarketer,
        marketerCode: firestoreUser.marketerCode,
        marketerStatus: firestoreUser.marketerStatus,
      });
      // Wait for the saved profile, including registrations completed after auth.
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
        const ref = String(firestoreUser.accountReference || '').trim();
        if (ref && !ref.startsWith('CE-') && published !== ref) {
          published = ref;
          syncCachedReference(cleanUserId, ref);
        } else if ((!ref || ref.startsWith('CE-')) && !attempted) {
          attempted = true;
          void ensureAccountReference(cleanUserId).then(value => {
            // One retry for a transient outage, never an idle polling loop.
            if (value || published || stopLiveUserSync !== stop) return;
            retry = window.setTimeout(() => {
              if (!published && auth.currentUser?.uid === cleanUserId) void ensureAccountReference(cleanUserId);
            }, 3000);
          });
        }
      }
      const cachedUser = readCachedUser();
      if (!cachedUser || cachedUser.id !== cleanUserId) return;

      const nextUser = {
        ...cachedUser,
        accountReference: firestoreUser.accountReference ?? cachedUser.accountReference,
        isMarketer: firestoreUser.isMarketer === true,
        marketerStatus: firestoreUser.marketerStatus || 'inactive',
        marketerCode: firestoreUser.marketerCode ?? cachedUser.marketerCode,
        marketerActivatedAt: firestoreUser.marketerActivatedAt ?? cachedUser.marketerActivatedAt,
        marketerUpdatedAt: firestoreUser.marketerUpdatedAt ?? cachedUser.marketerUpdatedAt,
        marketerStatusReason: firestoreUser.marketerStatusReason ?? cachedUser.marketerStatusReason,
        marketerStatusMessage: firestoreUser.marketerStatusMessage ?? cachedUser.marketerStatusMessage,
        marketerStatusChangedAt: firestoreUser.marketerStatusChangedAt ?? cachedUser.marketerStatusChangedAt,
        marketerWalletStatus: firestoreUser.marketerWalletStatus ?? cachedUser.marketerWalletStatus,
        marketerWalletReason: firestoreUser.marketerWalletReason ?? cachedUser.marketerWalletReason,
        marketerWalletUpdatedAt: firestoreUser.marketerWalletUpdatedAt ?? cachedUser.marketerWalletUpdatedAt,
      };

      const changed =
        nextUser.accountReference !== cachedUser.accountReference ||
        nextUser.isMarketer !== cachedUser.isMarketer ||
        nextUser.marketerStatus !== cachedUser.marketerStatus ||
        nextUser.marketerCode !== cachedUser.marketerCode ||
        nextUser.marketerStatusReason !== cachedUser.marketerStatusReason ||
        nextUser.marketerStatusMessage !== cachedUser.marketerStatusMessage ||
        nextUser.marketerWalletStatus !== cachedUser.marketerWalletStatus ||
        nextUser.marketerWalletReason !== cachedUser.marketerWalletReason ||
        nextUser.marketerUpdatedAt !== cachedUser.marketerUpdatedAt;

      if (changed) writeCachedUser(nextUser);
    },
    (error) => console.warn('Unable to sync current CityEve user status:', error)
  );
  function stop() {
    window.clearTimeout(retry);
    unsubscribe();
  }
  stopLiveUserSync = stop;
}

onAuthStateChanged(auth, (firebaseUser) => {
  stopLiveUserSync?.();
  publishBadges(null);
  stopLiveUserSync = null;
  liveUserId = null;
  if (firebaseUser) ensureLiveUserSync(firebaseUser.uid);
});
