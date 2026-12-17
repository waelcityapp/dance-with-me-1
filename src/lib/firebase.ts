import { submissionCopy, editionPatch, editionKey } from '../../shared/adEdition.js';
import { previewEditionMode } from './adEdition';
import { eventSocialRequest } from './eventSocialRequest';
import { bookingPatch } from '../../shared/approvalBooking.js';
import { submitAdminAlert, detachAdminDevice } from './adminAlerts';
import { adContentChanged, normalizeAdContent, submissionAdContent } from '../../shared/adLanguage.js';
import { isLocalQa, localQaProjectId } from './localQa';
import { defaultAdPricing, isExclusiveAd } from '../../shared/adPricing.js';
import { hasValidSubmissionEnd, isValidMediaUrl, isAdPurgeLocked, verifiedAdExpiry, adLifecycleVersion, hasAdPublicationIdentity, sameAdPublicationIdentity, linkedAdSubmission } from '../../shared/eventExpiry.js';
export { isValidMediaUrl };
import { initializeApp, getApps } from 'firebase/app';
import { 
  getFirestore,
  connectFirestoreEmulator,
  collection, 
  doc, 
  setDoc,
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  getDocs, 
  getDoc,
  getDocFromServer,
  query, 
  orderBy,
  where,
  or,
  limit,
  increment,
  arrayUnion,
  arrayRemove,
  runTransaction
} from 'firebase/firestore';
import { 
  getAuth,
  connectAuthEmulator,
  signInWithPopup, 
  GoogleAuthProvider, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signOut as firebaseSignOut,
  sendPasswordResetEmail
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { isCampaignLanding, isCityEvePublicHost } from '../utils/seoUrl';
import { DanceEvent, UserProfile, NotificationItem, AdSubmission, SupportMessage, EventBooking, AccountTier } from '../types';
import { createLiveNotificationTracker } from './liveNotifications';

// Construct dynamic firebase configuration preferring env variables, falling back to local config json
export const resolvedFirebaseConfig = {
  apiKey: isLocalQa ? 'demo-key' : (import.meta as any).env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
  authDomain: isLocalQa ? 'localhost' : 'cityeve.online',
  projectId: isLocalQa ? localQaProjectId : (import.meta as any).env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId,
  storageBucket: (import.meta as any).env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket,
  messagingSenderId: (import.meta as any).env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId,
  appId: (import.meta as any).env.VITE_FIREBASE_APP_ID || firebaseConfig.appId,
  measurementId: (import.meta as any).env.VITE_FIREBASE_MEASUREMENT_ID || firebaseConfig.measurementId,
};

// CityEve data must stay in the project's primary Firestore database.
// Do not allow AI Studio or deployment environment variables to redirect the app
// to a separate named database inside the same Firebase project.
export const databaseId = '(default)';

// Initialize Firebase App gracefully
const app = !getApps().length ? initializeApp(resolvedFirebaseConfig) : getApps()[0];
if (isLocalQa && app.options.projectId !== localQaProjectId) throw new Error('LOCAL_QA_PROJECT_MISMATCH');

// Always use CityEve's primary Firestore database.
export const db = getFirestore(app);
if (isLocalQa) connectFirestoreEmulator(db, '127.0.0.1', 8185);

/**
 * Recursively removes keys with `undefined` values from an object or array so Firestore setDoc/updateDoc doesn't fail.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map(item => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        cleaned[key] = sanitizeForFirestore(value);
      }
    }
    return cleaned as T;
  }
  return data;
}

// Initialize Firebase Authentication
export const auth = getAuth(app);
if (isLocalQa) connectAuthEmulator(auth, 'http://127.0.0.1:9195', { disableWarnings: true });
export const googleProvider = new GoogleAuthProvider();

/**
 * Helper to Sign in with Google Auth via popup
 */
export async function loginWithFirebaseGoogle(): Promise<{ id: string; name: string; email: string; avatar: string } | null> {
  try {
    const res = await signInWithPopup(auth, googleProvider);
    const user = res.user;
    return {
      id: user.uid,
      name: user.displayName || 'عضو VIP (Google)',
      email: user.email || 'member@dwm.app',
      avatar: user.photoURL || ''
    };
  } catch (err: any) {
    // We throw the error so the UI can provide specific guidance based on error code
    throw err;
  }
}

/**
 * Helper to Register with Email and Password
 */
export async function registerWithFirebaseEmail(email: string, pass: string): Promise<any> {
  try {
    const res = await createUserWithEmailAndPassword(auth, email, pass);
    return res.user;
  } catch (err: any) {
    console.error('Firebase email registration error:', err);
    throw err;
  }
}

/**
 * Helper to Login with Email and Password
 */
export async function loginWithFirebaseEmail(email: string, pass: string): Promise<any> {
  try {
    const res = await signInWithEmailAndPassword(auth, email, pass);
    return res.user;
  } catch (err: any) {
    console.error('Firebase email login error:', err);
    throw err;
  }
}

/**
 * Helper to send password reset email via Firebase
 */
export async function resetFirebasePassword(email: string): Promise<boolean> {
  try {
    await sendPasswordResetEmail(auth, email);
    return true;
  } catch (err: any) {
    console.error('Firebase password reset error:', err);
    throw err;
  }
}

/**
 * Helper to sign out from Firebase
 */
export async function logoutWithFirebase(): Promise<void> {
  try {
    await detachAdminDevice().catch(() => {});
    await firebaseSignOut(auth);
  } catch (error) {
    console.error('Error signing out from Firebase:', error);
  }
}

// Collection names
const COLLECTIONS = {
  EVENTS: 'events',
  USERS: 'users',
  NOTIFICATIONS: 'notifications',
  AD_SUBMISSIONS: 'ad_submissions',
  SUPPORT_MESSAGES: 'support_messages',
  BOOKINGS: 'bookings',
};

/** Count records requiring an eligibility review without modifying them. */
export async function countImagelessAds(): Promise<number> {
  const [events, submissions] = await Promise.all([
    getDocs(collection(db, COLLECTIONS.EVENTS)),
    getDocs(collection(db, COLLECTIONS.AD_SUBMISSIONS)),
  ]);
  const imageless = (record: { mediaUrl?: string; thumbnailUrl?: string; eventData?: Partial<DanceEvent> }) =>
    ![record.mediaUrl, record.thumbnailUrl, record.eventData?.mediaUrl, record.eventData?.thumbnailUrl].some(isValidMediaUrl);
  return events.docs.filter(item => imageless(item.data() as DanceEvent)).length
    + submissions.docs.filter(item => imageless(item.data() as AdSubmission)).length;
}

/**
 * Subscribe to realtime updates for Events
 */
export function subscribeToEvents(
  onUpdate: (events: DanceEvent[], verified: boolean) => void,
  onError?: (err: any) => void
): () => void {
  try {
    const eventsRef = collection(db, COLLECTIONS.EVENTS);
    const unsubscribe = onSnapshot(
      eventsRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        const eventsList: DanceEvent[] = [];
        snapshot.forEach((docSnap) => {
          const ev = { ...docSnap.data(), id: docSnap.id } as DanceEvent;
          // We no longer skip events without images at the DB level, 
          // because we need empty ads (deleted slots) to maintain position numbers in the admin panel.
          // The frontend (AppContext activeEvents) will filter out incomplete events for normal users.
          if (previewEditionMode && ev.previewEdition) {
            ev.edition = ev.previewEdition;
            ev.viewsCount = 0;
            ev.likesCount = ev.previewLikesCount ?? 0;
          }
          const hasImage = isValidMediaUrl(ev.mediaUrl) || isValidMediaUrl(ev.thumbnailUrl);
          if (!hasImage && !ev.isEmpty) {
            console.warn('Event has no image and is not empty:', ev.id, ev.titleAr);
            // Optionally we could still skip, but it's better to let AdminPanel see it and let activeEvents filter it out.
          }
          eventsList.push(ev);
        });
        // Sort by position ascending, fallback to uploadDate descending
        eventsList.sort((a, b) => {
          const posA = a.position !== undefined && a.position !== null ? a.position : 999999;
          const posB = b.position !== undefined && b.position !== null ? b.position : 999999;
          if (posA !== posB) {
            return posA - posB;
          }
          return new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime();
        });
        onUpdate(eventsList, !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      },
      (error) => {
        console.warn('Firestore events subscribe error:', error);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Failed to setup events subscription:', error);
    if (onError) onError(error);
    return () => {};
  }
}

/**
 * Save or update a single event in Firestore
 */
type AdMediaFields = Partial<Pick<AdSubmission, 'mediaUrl' | 'thumbnailUrl' | 'receiptImage' | 'receiptUrl'>>;

export async function validateAdMedia(adId: string, records: AdMediaFields[], skip: string[] = []) {
  const trusted = new Set(skip);
  const assets = records.flatMap(record => [
    ...[record.mediaUrl, record.thumbnailUrl].filter(Boolean).map(url => ({ url, scope: 'ad' })),
    ...[record.receiptImage, record.receiptUrl].filter(Boolean).map(url => ({ url, scope: 'ad-receipt' })),
  ]).filter(item => !trusted.has(item.url || ''));
  if (!assets.length) return;
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const response = await fetch('/api/delete-media', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ action: 'validate-ad-media', adId, assets }),
  });
  if (!response.ok) throw new Error('AD_MEDIA_NOT_BOUND');
}

export async function saveEventToFirestore(event: DanceEvent, options: {
  publish?: boolean;
  submission?: AdSubmission;
  editSchedule?: boolean;
  expectedEvent?: DanceEvent;
  swap?: { id: string; position: number };
  field?: 'isPaused' | 'position' | 'staffSettings';
} = {}): Promise<boolean> {
  const { publish = false, submission, editSchedule = false, expectedEvent, field } = options;
  try {
    if (!event) return false;
    const eventId = event.id?.trim();
    if (!eventId) return false;
    const docRef = doc(db, COLLECTIONS.EVENTS, eventId);
    if (publish) {
      const pricing = bookingPatch(event);
      const content = normalizeAdContent(event.contentLangMode, event);
      if (!hasValidSubmissionEnd(event)) throw new Error('INVALID_AD_END_DATE');
      if (!event.mediaUrl) throw new Error('AD_MEDIA_REQUIRED');
      await validateAdMedia(submission?.id || eventId, [event, ...(submission ? [submission] : [])]);
      await runTransaction(db, async tx => {
        if ((await tx.get(docRef)).exists()) throw new Error('AD_ALREADY_PUBLISHED');
        if (!submission || event.adSubmissionId !== submission.id || submission.status !== 'approved'
          || submission.eventData?.id !== eventId || submission.eventRef !== event.eventRef
          || submission.advertiserId !== event.creatorId) throw new Error('AD_SUBMISSION_EVENT_MISMATCH');
        const submissionRef = doc(db, COLLECTIONS.AD_SUBMISSIONS, submission.id);
        if ((await tx.get(submissionRef)).exists()) throw new Error('AD_SUBMISSION_ALREADY_EXISTS');
        tx.set(docRef, sanitizeForFirestore({ ...event, ...content, ...pricing, id: eventId, adMediaPolicyVersion: 2 }));
        tx.set(submissionRef, sanitizeForFirestore({ ...submission, ...content, eventData: { ...submission.eventData, ...content, ...pricing }, adMediaPolicyVersion: 2 }));
      });
    } else {
      // Ordinary edits, pause and position controls must not restore a stale renewal or purge state.
      const {
        adSubmissionId, adExpiresAt, adDurationDays, adPurgeStarted, renewalRequestId, lifecycleVersion, lifecycleDueAt,
        lifecycleLeaseUntil, lifecycleToken, lifecycleIssue, bookingOccurrenceId, renewalFormSubmitted, adMediaPolicyVersion,
        archiveSubmissionId, archiveExpiresAt, archivePurgeStarted, archivedAt, isArchived, eventRef,
        eventDate, eventStartTime, eventEndDate, eventEndTime, endDate, edition, previewEdition, previewLikesCount,
        retiredEditions, previewRetiredEditions, editionCleanupPending, previewCleanupPending, editionExpired, ...editable
      } = event;
      await runTransaction(db, async tx => {
        const snapshot = await tx.get(docRef);
        if (!snapshot.exists() || isAdPurgeLocked(snapshot.data())) throw new Error('AD_UNAVAILABLE');
        const current = snapshot.data();
        if (field) {
          tx.update(docRef, sanitizeForFirestore({ [field]: event[field] }));
          return;
        }
        const swap = options.swap;
        const swapRef = swap ? doc(db, COLLECTIONS.EVENTS, swap.id) : null;
        if (swapRef) {
          const occupant = (await tx.get(swapRef)).data();
          if (!editSchedule || swapRef.id === eventId || !occupant || isAdPurgeLocked(occupant)
            || occupant.position !== event.position) throw new Error('AD_POSITION_CHANGED');
        }
        const guardedFields = ['position', 'eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime',
          'offerDate', 'offerTime', 'bookingOriginalPrice', 'adminBookingPrice'] as const;
        if (expectedEvent && guardedFields.some(key => (current[key] ?? '') !== (expectedEvent[key] ?? ''))) {
          throw new Error('AD_SCHEDULE_PRICE_OR_POSITION_CHANGED');
        }
        if (expectedEvent && (expectedEvent.edition !== (previewEditionMode ? current.previewEdition || current.edition : current.edition)
          || adContentChanged(expectedEvent, current))) throw new Error('AD_CONTENT_CHANGED');
        if (event.mediaUrl !== current.mediaUrl || event.thumbnailUrl !== current.thumbnailUrl) {
          await validateAdMedia(current.adSubmissionId || current.archiveSubmissionId || eventId, [event],
            [current.mediaUrl, current.thumbnailUrl].filter(Boolean));
        }
        const schedule = editSchedule ? sanitizeForFirestore({ eventDate, eventStartTime, eventEndDate, eventEndTime, endDate }) : {};
        const changed = Object.entries(schedule).some(([key, value]) => current[key] !== value);
        const expiry = verifiedAdExpiry({ ...current, ...schedule });
        if (changed && current.renewalRequestId) throw new Error('AD_RENEWAL_PENDING');
        if (changed && !Number.isFinite(expiry)) throw new Error('INVALID_AD_EXPIRY');
        const contentChanged = adContentChanged(current, event);
        if (contentChanged && current.renewalRequestId) throw new Error('AD_RENEWAL_PENDING');
        const content = contentChanged ? normalizeAdContent(event.contentLangMode, event) : {};
        const patch = sanitizeForFirestore({ ...editable, ...schedule, ...content, id: eventId,
          likesCount: undefined, viewsCount: undefined,
          ...(changed && current.lifecycleVersion === adLifecycleVersion ? { lifecycleDueAt: new Date(expiry).toISOString() } : {}),
        });
        if (editSchedule) Object.assign(patch, bookingPatch({ ...current, ...patch }));
        Object.assign(patch, editionPatch(current, patch, previewEditionMode));
        // Administrative content edits must update the verified request in the same transaction.
        // Do not create a missing request or match another ad using only its public reference.
        if (editSchedule || contentChanged) {
          const link = current.adSubmissionId || current.archiveSubmissionId;
          const linkedId = link || (/^(ad_|sub_)/.test(eventId) ? eventId : null);
          if (linkedId) {
            const subRef = doc(db, COLLECTIONS.AD_SUBMISSIONS, linkedId);
            const subSnap = await tx.get(subRef);
            if (link && !subSnap.exists()) throw new Error('LINKED_AD_SUBMISSION_MISSING');
            if (subSnap.exists()) {
              const ad = subSnap.data();
              if (!linkedAdSubmission(current, eventId, ad, linkedId) || ad.rejectionPurgeStarted
                || !['approved', 'archived'].includes(ad.status)) throw new Error('AD_SUBMISSION_EVENT_MISMATCH');
              const nextEvent = { ...current, ...patch };
              tx.update(subRef, sanitizeForFirestore({
                ...content,
                adType: nextEvent.adType,
                category: nextEvent.category, subcategory: nextEvent.subcategory, styles: nextEvent.styles,
                mediaUrl: nextEvent.mediaUrl, mediaType: nextEvent.mediaType, thumbnailUrl: nextEvent.thumbnailUrl,
                retiredMediaUrls: nextEvent.retiredMediaUrls, eventData: submissionCopy(nextEvent),
              }));
            }
          }
        }
        if (swapRef && swap) tx.update(swapRef, { position: swap.position });
        tx.update(docRef, patch);
      });
    }
    return true;
  } catch (error) {
    console.error('Error saving event to Firestore:', error);
    return false;
  }
}

/**
 * Check if database is empty, and seed initial admin codes if needed (no mock events seeded anymore for clean production)
 */
export async function checkAndSeedEvents(initialEvents: DanceEvent[]): Promise<void> {
  void initialEvents;
  // Administration unlock codes are stored only in Vercel environment variables.
}

/**
 * Subscribe to User Profile updates
 */
export function subscribeToUser(
  userId: string,
  onUpdate: (user: UserProfile) => void
): () => void {
  try {
    const userRef = doc(db, COLLECTIONS.USERS, userId);
    return onSnapshot(
      userRef,
      (docSnap) => {
        if (docSnap.exists()) {
          onUpdate(docSnap.data() as UserProfile);
        }
      },
      (error) => {
        console.warn('Firestore user subscribe error:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to setup user subscription:', error);
    return () => {};
  }
}

/**
 * Save user profile to Firestore
 */
export async function setEventFavorite(
  userId: string, eventId: string, favorite: boolean, edition?: string,
): Promise<void> {
  if (auth.currentUser?.uid !== userId) throw new Error('UNAUTHENTICATED');
  const key = editionKey(eventId, edition);
  if (previewEditionMode && edition) {
    await eventSocialRequest(auth, userId, { action: 'favorite', eventId, edition, value: favorite });
    return;
  }
  const profileRef = doc(db, COLLECTIONS.USERS, userId);
  const eventRef = doc(db, COLLECTIONS.EVENTS, eventId);
  await runTransaction(db, async transaction => {
    const [profile, event] = await Promise.all([transaction.get(profileRef), transaction.get(eventRef)]);
    if (!profile.exists()) throw new Error('PROFILE_NOT_FOUND');
    if (event.exists() && (event.get('edition') !== edition || verifiedAdExpiry(event.data()) <= Date.now())) throw new Error('AD_UNAVAILABLE');
    const alreadyFavorite = (profile.get('likedEventIds') || []).includes(key);
    if (alreadyFavorite === favorite) return;
    if (favorite && !event.exists()) throw new Error('AD_UNAVAILABLE');
    if (favorite && event.get('adType') === 'free') throw new Error('FAVORITES_PAID_ADS_ONLY');
    transaction.update(profileRef, { likedEventIds: favorite ? arrayUnion(key) : arrayRemove(key) });
    if (event.exists()) {
      const storedCount = event.get('likesCount');
      const count = Number.isSafeInteger(storedCount) && storedCount > 0 ? storedCount : 0;
      transaction.update(eventRef, { likesCount: Math.max(0, count + (favorite ? 1 : -1)) });
    }
  });
}

export async function saveUserToFirestore(user: UserProfile): Promise<boolean> {
  try {
    if (!user || !user.id) {
      console.warn('saveUserToFirestore called without valid user or user.id');
      return false;
    }
    const userId = String(user.id).trim();
    const docRef = doc(db, COLLECTIONS.USERS, userId);
    const { password: _discardedPassword, likedEventIds: _serverFavorites, ...userWithoutPassword } = user;
    // Profile edits must not replay stale privileges after a role change.
    Reflect.deleteProperty(userWithoutPassword, 'isAdmin');
    Reflect.deleteProperty(userWithoutPassword, 'isSuspended');
    // Profile edits must never overwrite server-assigned references.
    for (const field of ['accountReference', 'accountReferenceCreatedAt', 'accountReferenceUpdatedAt']) {
      Reflect.deleteProperty(userWithoutPassword, field);
    }
    // A profile loaded on another device may contain stale read receipts.
    Reflect.deleteProperty(userWithoutPassword, 'notificationReads');
    Reflect.deleteProperty(userWithoutPassword, 'previewNotificationReads');
    const safeUser = sanitizeForFirestore({
      ...userWithoutPassword,
      id: userId,
      phone: user.phone || '',
      avatar: user.avatar || '',
      name: user.name || '',
      favoriteStyles: user.favoriteStyles || [],
      bookedEventIds: user.bookedEventIds || []
    });
    await setDoc(docRef, safeUser, { merge: true });
    return true;
  } catch (error) {
    console.error('Error saving user to Firestore:', error);
    return false;
  }
}

/**
 * Fetch user profile from Firestore by email
 */
export async function getUserByEmailFromFirestore(email: string): Promise<UserProfile | null> {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const signedIn = auth.currentUser;
    if (signedIn?.email?.toLowerCase() === normalizedEmail) {
      const own = await getDoc(doc(db, COLLECTIONS.USERS, signedIn.uid));
      if (own.exists()) {
        const data = own.data();
        return {
          ...data, password: undefined, id: own.id, name: typeof data.name === 'string' ? data.name : 'User',
          phone: typeof data.phone === 'string' ? data.phone : '',
          favoriteStyles: data.favoriteStyles || [], likedEventIds: data.likedEventIds || [], bookedEventIds: data.bookedEventIds || [],
        } as UserProfile;
      }
      return null;
    }
    const usersRef = collection(db, COLLECTIONS.USERS);
    const q = query(usersRef, where('email', '==', normalizedEmail));
    const snap = await getDocs(q);
    if (!snap.empty) {
      // Prioritize document that has isAdmin set to true if duplicates exist
      let raw = snap.docs[0].data();
      if (raw.name && typeof raw.name === 'object') raw.name = 'User';
      if (raw.phone && typeof raw.phone === 'object') raw.phone = '';
      let selectedUser = { ...raw, favoriteStyles: raw.favoriteStyles || [], likedEventIds: raw.likedEventIds || [], bookedEventIds: raw.bookedEventIds || [] } as UserProfile;
      for (const docSnap of snap.docs) {
        const uRaw = docSnap.data();
        if (uRaw.name && typeof uRaw.name === 'object') uRaw.name = 'User';
        if (uRaw.phone && typeof uRaw.phone === 'object') uRaw.phone = '';
        const u = { ...uRaw, favoriteStyles: uRaw.favoriteStyles || [], likedEventIds: uRaw.likedEventIds || [], bookedEventIds: uRaw.bookedEventIds || [] } as UserProfile;
        if (u.isAdmin) {
          selectedUser = u;
          break;
        }
      }
      return selectedUser;
    }
    return null;
  } catch (error) {
    console.warn('Error fetching user by email from Firestore:', error);
    return null;
  }
}

/**
 * Subscribe to Notifications
 */
export function subscribeToNotifications(
  onUpdate: (notifs: NotificationItem[], newNotifications: NotificationItem[]) => void,
  userId?: string,
  isAdmin = false,
): () => void {
  try {
    const notifRef = collection(db, COLLECTIONS.NOTIFICATIONS);
    const publicOnly = where('publicAnnouncement', '==', true);
    const viewerQuery = userId
      ? query(notifRef, or(publicOnly, where('userId', '==', userId)))
      : query(notifRef, publicOnly);
    const readableNotifications = isAdmin ? notifRef : viewerQuery;
    const trackNew = createLiveNotificationTracker();
    return onSnapshot(
      readableNotifications,
      { includeMetadataChanges: true },
      (snapshot) => {
        const notifications = snapshot.docs.map(docSnap => ({
          item: { ...docSnap.data() as NotificationItem, id: docSnap.id },
          hasPendingWrites: docSnap.metadata.hasPendingWrites,
        }));
        notifications.sort((a, b) => Date.parse(b.item.date) - Date.parse(a.item.date));
        const newNotifications = trackNew(notifications, snapshot.metadata.fromCache);
        if (newNotifications) onUpdate(notifications.map(({ item }) => item), newNotifications);
      },
      (error) => {
        console.warn('Firestore notifications subscribe error:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to setup notifications subscription:', error);
    return () => {};
  }
}

/**
 * Save notification to Firestore
 */
export async function saveNotificationToFirestore(notif: NotificationItem): Promise<boolean> {
  if (isLocalQa) return false;
  try {
    if (!notif) return false;
    const notifId = notif.id ? String(notif.id).trim() : `notif-${Date.now()}`;
    const docRef = doc(db, COLLECTIONS.NOTIFICATIONS, notifId);
    await setDoc(docRef, sanitizeForFirestore({ ...notif, id: notifId }), { merge: true });
    return true;
  } catch (error) {
    console.error('Error saving notification to Firestore:', error);
    return false;
  }
}

/**
 * Subscribe to Ad Submissions for Admin Panel or user profiles
 */
export function subscribeToAdSubmissions(
  onUpdate: (submissions: AdSubmission[]) => void,
  userId?: string,
  isAdmin?: boolean,
  serverOnly?: { onWaiting: () => void; onError: () => void }
): () => void {
  try {
    let q;
    if (isAdmin) {
      q = collection(db, COLLECTIONS.AD_SUBMISSIONS);
    } else if (userId) {
      q = query(collection(db, COLLECTIONS.AD_SUBMISSIONS), where('advertiserId', '==', userId));
    } else {
      q = collection(db, COLLECTIONS.AD_SUBMISSIONS);
    }
    return onSnapshot(
      q,
      { includeMetadataChanges: Boolean(serverOnly) },
      (snapshot) => {
        if (serverOnly && snapshot.metadata.fromCache) {
          serverOnly.onWaiting();
          return;
        }
        if (serverOnly && snapshot.metadata.hasPendingWrites) return;
        const list: AdSubmission[] = [];
        snapshot.forEach((docSnap) => {
          const sub = docSnap.data() as AdSubmission;
          list.push(serverOnly ? { ...sub, id: docSnap.id } : sub);
        });
        list.sort((a, b) => (Date.parse(b.submittedAt || '') || 0) - (Date.parse(a.submittedAt || '') || 0));
        onUpdate(list);
      },
      (error) => {
        console.warn('Firestore ad submissions subscribe error:', error);
        serverOnly?.onError();
      }
    );
  } catch (error) {
    console.warn('Failed to setup ad submissions subscription:', error);
    serverOnly?.onError();
    return () => {};
  }
}

/**
 * Save or update an ad submission in Firestore
 */
export async function saveAdSubmissionToFirestore(submission: AdSubmission, expectedSubmittedAt?: string): Promise<boolean> {
  try {
    if (!submission) return false;
    const subId = submission.id ? String(submission.id).trim() : `sub-${Date.now()}`;
    const docRef = doc(db, COLLECTIONS.AD_SUBMISSIONS, subId);
    await runTransaction(db, async tx => {
      const current = (await tx.get(docRef)).data() as AdSubmission | undefined;
      if (expectedSubmittedAt !== undefined && current?.submittedAt !== expectedSubmittedAt) throw new Error('AD_SUBMISSION_CHANGED');
      if (!current && (submission.status !== 'pending' || hasAdPublicationIdentity(submission))) throw new Error('INVALID_NEW_AD_IDENTITY');
      if (current && (!sameAdPublicationIdentity(current, submission) || current.rejectionPurgeStarted
        || current.advertiserId !== submission.advertiserId)) throw new Error('AD_SUBMISSION_IDENTITY_CHANGED');
      if (current?.eventData?.id && submission.status === 'pending' && submission.mediaChangeRequest) {
        const published = await tx.get(doc(db, COLLECTIONS.EVENTS, current.eventData.id));
        if (!published.exists() || isAdPurgeLocked(published.data()) || !linkedAdSubmission(published.data(), published.id, current, subId)) throw new Error('LINKED_AD_NOT_FOUND');
      }
      const newReview = !current || (submission.status === 'pending'
        && (current.status !== 'pending' || current.submittedAt !== submission.submittedAt));
      const scheduleFields = ['eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime', 'endDate'] as const;
      const endChanged = scheduleFields.some(field => current?.eventData?.[field] !== submission.eventData?.[field]);
      if ((newReview || (submission.status === 'pending' && endChanged)) && !hasValidSubmissionEnd(submission.eventData)) {
        throw new Error('INVALID_AD_END_DATE');
      }
      const records = [submission, ...(submission.eventData ? [submission.eventData] : [])];
      const previous = [current?.mediaUrl, current?.thumbnailUrl, current?.receiptImage, current?.receiptUrl,
        current?.eventData?.mediaUrl, current?.eventData?.thumbnailUrl].filter((url): url is string => Boolean(url));
      if (submission.adMediaPolicyVersion === 2 && !submission.mediaUrl) throw new Error('AD_MEDIA_REQUIRED');
      // Historic links can stay on the same ad. Any newly supplied asset is checked against this ID.
      if (current || submission.adMediaPolicyVersion === 2) await validateAdMedia(subId, records, previous);
      const changesContent = !current || adContentChanged(current, submission) || adContentChanged(current.eventData, submission.eventData);
      const content = changesContent ? submissionAdContent(submission, submission.contentLangMode ?? null) : {};
      tx.set(docRef, sanitizeForFirestore({
        ...submission, ...content, id: subId,
        eventData: submission.eventData ? { ...submission.eventData, ...content } : undefined,
      }), { merge: true });
    });
    if (submission.status === 'pending' && submission.advertiserId === auth.currentUser?.uid) {
      await submitAdminAlert('ad', subId);
    }
    return true;
  } catch (error) {
    console.error('Error saving ad submission to Firestore:', error);
    return false;
  }
}

/**
 * Delete an ad submission from Firestore
 */
export async function deleteAdSubmissionFromFirestore(submissionId: string): Promise<boolean> {
  try {
    if (!submissionId || typeof submissionId !== 'string' || !submissionId.trim()) return false;
    const safeSubId = submissionId.trim();
    const docRef = doc(db, COLLECTIONS.AD_SUBMISSIONS, safeSubId);
    return await runTransaction(db, async transaction => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) return true;
      const data = snap.data() as AdSubmission;
      if (['approved', 'archived', 'rejected'].includes(data.status) || data.rejectionPolicyVersion === 1 || data.eventData?.id || data.eventRef != null) return false;
      transaction.delete(docRef);
      return true;
    });
  } catch (error) {
    console.error('Error deleting ad submission from Firestore:', error);
    return false;
  }
}

/**
 * Subscribe to Support Messages for Admin Panel & Profile
 */
export function subscribeToSupportMessages(
  onUpdate: (messages: SupportMessage[]) => void, userId: string, admin: boolean
): () => void {
  try {
    const subRef = collection(db, COLLECTIONS.SUPPORT_MESSAGES);
    return onSnapshot(
      admin ? subRef : query(subRef, where('userId', '==', userId)),
      (snapshot) => {
        const list: SupportMessage[] = [];
        snapshot.forEach((docSnap) => {
          list.push(docSnap.data() as SupportMessage);
        });
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        onUpdate(list);
      },
      (error) => {
        console.warn('Firestore support messages subscribe error:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to setup support messages subscription:', error);
    return () => {};
  }
}

/**
 * Save or update a support message in Firestore
 */
export async function saveSupportMessageToFirestore(message: SupportMessage): Promise<boolean> {
  try {
    if (!message) return false;
    const msgId = message.id ? String(message.id).trim() : `msg-${Date.now()}`;
    const docRef = doc(db, COLLECTIONS.SUPPORT_MESSAGES, msgId);
    await setDoc(docRef, sanitizeForFirestore({ ...message, id: msgId }), { merge: true });
    if (message.status === 'pending') await submitAdminAlert('support', msgId);
    return true;
  } catch (error) {
    console.error('Error saving support message to Firestore:', error);
    return false;
  }
}

/**
 * Delete a support message from Firestore
 */
export async function deleteSupportMessageFromFirestore(messageId: string): Promise<boolean> {
  try {
    if (!messageId || typeof messageId !== 'string' || !messageId.trim()) return false;
    const safeMsgId = messageId.trim();
    const docRef = doc(db, COLLECTIONS.SUPPORT_MESSAGES, safeMsgId);
    await deleteDoc(docRef);
    return true;
  } catch (error) {
    console.error('Error deleting support message from Firestore:', error);
    return false;
  }
}

/**
 * Subscribe to all user profiles for Admin Panel
 */
export function subscribeToAllUsers(
  onUpdate: (users: UserProfile[]) => void,
  onError?: (error: any) => void
): () => void {
  try {
    const usersRef = collection(db, COLLECTIONS.USERS);
    return onSnapshot(
      usersRef,
      (snapshot) => {
        const list: UserProfile[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ ...docSnap.data(), id: docSnap.id } as UserProfile);
        });
        // Sort by createdAt descending
        list.sort((a, b) => {
          const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return dateB - dateA;
        });
        onUpdate(list);
      },
      (error) => {
        console.warn('Firestore subscribe to users error:', error);
        if (onError) onError(error);
      }
    );
  } catch (error) {
    console.warn('Failed to setup users subscription:', error);
    if (onError) onError(error);
    return () => {};
  }
}

/**
 * Delete a user profile from Firestore
 */
export async function deleteUserFromFirestore(userId: string): Promise<boolean> {
  try {
    const docRef = doc(db, COLLECTIONS.USERS, userId);
    await deleteDoc(docRef);
    return true;
  } catch (error) {
    console.error('Error deleting user from Firestore:', error);
    return false;
  }
}

/**
 * Suspend/Unsuspend user profile in Firestore
 */
export async function toggleUserSuspensionInFirestore(userId: string, isSuspended: boolean): Promise<boolean> {
  try {
    const docRef = doc(db, COLLECTIONS.USERS, userId);
    await setDoc(docRef, { isSuspended }, { merge: true });
    return true;
  } catch (error) {
    console.error('Error toggling user suspension in Firestore:', error);
    return false;
  }
}

/**
 * Admin action to update a user's account tier (and clear requestedTier)
 */
export async function updateUserTierInFirestore(userId: string, accountTier: AccountTier): Promise<boolean> {
  try {
    const docRef = doc(db, COLLECTIONS.USERS, userId);
    await setDoc(docRef, { accountTier, requestedTier: null }, { merge: true });
    return true;
  } catch (error) {
    console.error('Error updating user tier in Firestore:', error);
    return false;
  }
}

/**
 * Verify if the input admin secret code is correct
 */
export async function verifyAdminSecretCode(inputCode: string, purpose?: 'ad_reports'): Promise<boolean> {
  if (!inputCode || inputCode.trim() === '') return false;
  if (!auth.currentUser) throw new Error('FIREBASE_SESSION_REQUIRED');
  try {
    const token = await auth.currentUser.getIdToken();
    const response = await fetch('/api/admin-unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ code: inputCode.trim(), purpose }),
    });
    if (response.ok) return true;
    const body = await response.json().catch(() => ({}));
    if (response.status === 401 && body?.error === 'INVALID_CODE') return false;
    throw new Error(body?.error || `ADMIN_UNLOCK_HTTP_${response.status}`);
  } catch (err) {
    console.error('Error verifying admin secret code:', err);
    throw err;
  }
}


/**
 * Set or update the admin secret code
 */
export async function updateAdminSecretCode(oldCode: string, newCode: string): Promise<boolean> {
  void oldCode;
  void newCode;
  return false;
}

/**
 * Get the current admin secret codes (for admins only)
 */
export async function getAdminSecretCodes(): Promise<string[]> {
  return [];
}

/**
 * Log a security violation / unauthorized access attempt
 */
export async function logSecurityViolation(ipData: any, attemptsCount: number, email?: string): Promise<void> {
  try {
    const id = 'violation_' + Date.now();
    const docRef = doc(db, 'security_violations', id);
    const violationData = {
      id,
      timestamp: new Date().toISOString(),
      attemptsCount,
      userEmail: email || 'Guest / Unauthenticated',
      ip: ipData?.ip || 'Unknown',
      city: ipData?.city || 'Unknown',
      country: ipData?.country_name || ipData?.country || 'Unknown',
      browser: navigator.userAgent,
      status: 'BLOCKED'
    };
    await setDoc(docRef, violationData);
    console.warn('Security violation logged:', violationData);
  } catch (err) {
    console.error('Error logging security violation:', err);
  }
}

/**
 * Subscribe to security violations list (Admin only)
 */
export function subscribeToSecurityViolations(
  onUpdate: (violations: any[]) => void
): () => void {
  try {
    const violationsRef = collection(db, 'security_violations');
    return onSnapshot(
      violationsRef,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((docSnap) => {
          list.push(docSnap.data());
        });
        list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        onUpdate(list);
      },
      (error) => {
        console.warn('Firestore subscribe to security violations error:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to setup security violations subscription:', error);
    return () => {};
  }
}

/**
 * Seeding and managing application assets / branding links in the 'app_assets' collection
 */
export async function checkAndSeedAppAssets(): Promise<any> {
  try {
    const assetsRef = doc(db, 'app_assets', 'current_branding');
    const snap = await getDoc(assetsRef);
    
    const defaultAssets = {
      id: 'current_branding',
      app_icon_url: 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png',
      app_logo_url: 'https://res.cloudinary.com/dynasmcaj/image/upload/v1785834025/r5uj8nyeht88n4wqdihq.png',
      appNameAr: 'CityEve',
      appNameEn: 'CityEve',
      whatsappSupport: '201012345678',
      instagramUrl: 'https://instagram.com/dancewithme_luxury',
      updatedAt: new Date().toISOString()
    };

    if (!snap.exists()) {
      console.log('App assets not found in Firestore. Seeding under collection "app_assets"...');
      await setDoc(assetsRef, defaultAssets);
      return defaultAssets;
    } else {
      const data = snap.data();
      // Stored branding is authoritative; do not overwrite valid custom assets during reads.
      return data;
    }
  } catch (error) {
    console.warn('Error during app assets seeding/fetching:', error);
    return null;
  }
}

/**
 * Update app assets in Firestore (e.g. from Admin panel)
 */
export async function updateAppAssets(assets: any): Promise<boolean> {
  try {
    const assetsRef = doc(db, 'app_assets', 'current_branding');
    await setDoc(assetsRef, {
      ...assets,
      updatedAt: new Date().toISOString()
    }, { merge: true });
    return true;
  } catch (error) {
    console.error('Error updating app assets:', error);
    return false;
  }
}

/**
 * Subscribe to live app assets updates
 */
export function subscribeToAppAssets(onUpdate: (assets: any) => void): () => void {
  try {
    const assetsRef = doc(db, 'app_assets', 'current_branding');
    return onSnapshot(assetsRef, (docSnap) => {
      if (docSnap.exists()) {
        onUpdate(docSnap.data());
      }
    }, (error) => {
      console.warn('Firestore subscribe to app assets error:', error);
    });
  } catch (error) {
    console.warn('Failed to setup app assets subscription:', error);
    return () => {};
  }
}

/**
 * Pricing Config Management
 */
export const DEFAULT_PRICING_CONFIG = defaultAdPricing;

export async function checkAndSeedPricingConfig(): Promise<any> {
  try {
    const ref = doc(db, 'app_config', 'pricing');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, DEFAULT_PRICING_CONFIG);
      return DEFAULT_PRICING_CONFIG;
    }
    return snap.data();
  } catch (error) {
    console.error('Error seeding pricing config:', error);
    return DEFAULT_PRICING_CONFIG;
  }
}

export async function updatePricingConfigToFirestore(config: any): Promise<boolean> {
  try {
    const ref = doc(db, 'app_config', 'pricing');
    await setDoc(ref, config, { merge: true });
    return true;
  } catch (error) {
    console.error('Error updating pricing config:', error);
    return false;
  }
}


export async function fetchVerifiedPricing() {
  const snapshot = await getDocFromServer(doc(db, 'app_config', 'pricing'));
  const data = snapshot.data();
  if (!data || snapshot.metadata.hasPendingWrites || !['vip', 'standard', 'free'].every(tier =>
    ['basePrice', 'extraDayPrice', 'videoSurchargePercentage'].every(key =>
      Number.isFinite(data[tier]?.[key]) && data[tier][key] >= 0
    )
  )) throw new Error('Could not verify saved ad prices');
  return data as import('../types').PricingConfig;
}

export async function fetchPricingConfigOnce() {
  try {
    const ref = doc(db, 'app_config', 'pricing');
    const docSnap = await getDoc(ref);
    if (docSnap.exists()) {
      return { ...DEFAULT_PRICING_CONFIG, ...docSnap.data() };
    }
  } catch (error) {
    console.error('Error fetching pricing config:', error);
  }
  return null;
}

export function subscribeToPricingConfig(onUpdate: (config: any) => void): () => void {
  try {
    const ref = doc(db, 'app_config', 'pricing');
    return onSnapshot(ref, (docSnap) => {
      if (docSnap.exists()) {
        onUpdate(docSnap.data());
      }
    }, (error) => {
      console.warn('Firestore subscribe to pricing config error:', error);
    });
  } catch (error) {
    return () => {};
  }
}

/**
 * Log a simple, free real-time analytics event
 */
// General traffic is recorded exclusively in GA4. Preview events are debug-only.
let googleAnalyticsPromise: Promise<import('firebase/analytics').Analytics | null> | undefined;
function googleAnalyticsForHost() {
  if (typeof window === 'undefined' || isLocalQa) return Promise.resolve(null);
  const host = window.location.hostname;
  const production = isCityEvePublicHost(host);
  const preview = host === 'dance-with-me-1-git-ai-studio-cityeve-waelcityapps-projects.vercel.app';
  if ((!production && !preview) || !resolvedFirebaseConfig.measurementId) return Promise.resolve(null);
  googleAnalyticsPromise ||= import('firebase/analytics').then(async sdk => {
    if (!await sdk.isSupported()) return null;
    return sdk.initializeAnalytics(app, { config: { send_page_view: false, ...(preview ? { debug_mode: true } : {}) } });
  }).catch(() => null);
  return googleAnalyticsPromise;
}

async function recordGoogleAnalytics(field: string) {
  // Only predefined counter names, not contact details or arbitrary user input.
  const eventName = 'cityeve_' + field;
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(eventName)) return;
  try {
    const analytics = await googleAnalyticsForHost();
    if (!analytics) return;
    const { logEvent } = await import('firebase/analytics');
    const preview = !isCityEvePublicHost(window.location.hostname);
    const params = preview ? { debug_mode: true, cityeve_environment: 'preview' } : { cityeve_environment: 'production' };
    logEvent(analytics, eventName, params);
    if (field === 'total_page_views') {
      const url = new URL(window.location.origin + window.location.pathname);
      const query = new URLSearchParams(window.location.search);
      for (const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id']) {
        const value = query.get(key);
        if (value && /^[a-zA-Z0-9_.-]{1,100}$/.test(value)) url.searchParams.set(key, value);
      }
      logEvent(analytics, 'page_view', { ...params, page_location: url.href });
      // Realtime API cannot filter hostName. Emit this dedicated event only on production.
      if (!preview) logEvent(analytics, 'cityeve_live_page_view', { page_location: url.href });
    }
  } catch {
    // Analytics must never block site use.
  }
}

export async function logAnalyticsEvent(field: string): Promise<void> {
  if (typeof window === 'undefined' || isCampaignLanding(window.location)) return;
  await recordGoogleAnalytics(field);
}

/**
 * Subscribe to overall counters analytics
 */
export function subscribeToAnalyticsCounters(onUpdate: (data: any) => void): () => void {
  try {
    const docRef = doc(db, 'analytics', 'counters');
    return onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        onUpdate(docSnap.data());
      } else {
        onUpdate({});
      }
    }, (err) => {
      console.warn('Subscribe to analytics counters error:', err);
    });
  } catch (e) {
    return () => {};
  }
}

/**
 * Subscribe to daily stats history (e.g. last 14 days)
 */
export function subscribeToDailyAnalytics(onUpdate: (dailyList: any[]) => void): () => void {
  try {
    const colRef = collection(db, 'analytics_daily');
    const q = query(colRef, orderBy('date', 'desc'), limit(14));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // Sort ascending for chart presentation
      list.sort((a: any, b: any) => a.date.localeCompare(b.date));
      onUpdate(list);
    }, (err) => {
      console.warn('Subscribe to daily analytics error:', err);
    });
  } catch (e) {
    return () => {};
  }
}

/**
 * Save or update an event booking in Firestore
 */
export async function saveBookingToFirestore(booking: EventBooking): Promise<boolean> {
  try {
    if (!booking) return false;
    const currentUser = auth.currentUser;
    if (!currentUser) return false;
    const token = await currentUser.getIdToken();
    const response = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'save', booking: sanitizeForFirestore(booking) }),
    });
    if (!response.ok) console.error('Booking API rejected request:', response.status, await response.text());
    return response.ok;
  } catch (error) {
    console.error('Error saving booking to Firestore:', error);
    return false;
  }
}

export async function createBookingToFirestore(booking: EventBooking): Promise<EventBooking | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  try {
    const response = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await currentUser.getIdToken()}` },
      body: JSON.stringify({ action: 'save', booking: sanitizeForFirestore(booking) }),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => ({}));
      if (failure.error === 'OFFER_EXPIRED') throw new Error('OFFER_EXPIRED');
      console.error('Booking API rejected request:', response.status, failure.error);
      return null;
    }
    const result = await response.json();
    return result.booking as EventBooking;
  } catch (error) {
    if (error instanceof Error && error.message === 'OFFER_EXPIRED') throw error;
    console.error('Error creating booking:', error);
    return null;
  }
}

export async function checkInBooking(bookingId: string, eventId: string, bookingOccurrenceId = '', scanner?: { eventReference: string; staffPin: string }) {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const response = await fetch('/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ action: 'check-in', bookingId, eventId, bookingOccurrenceId, ...(scanner ? { mode: 'scanner', ...scanner } : {}) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'CHECK_IN_FAILED');
  return result as { alreadyCheckedIn: boolean; attendedAt?: string };
}

/**
 * Delete a booking from Firestore
 */
export async function deleteBookingFromFirestore(bookingId: string): Promise<boolean> {
  try {
    if (!bookingId || typeof bookingId !== 'string' || !bookingId.trim()) return false;
    const currentUser = auth.currentUser;
    if (!currentUser) return false;
    const token = await currentUser.getIdToken();
    const response = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'delete', bookingId: bookingId.trim() }),
    });
    return response.ok;
  } catch (error) {
    console.error('Error deleting booking from Firestore:', error);
    return false;
  }
}

/**
 * Subscribe to Event Bookings
 */
export function subscribeToBookings(
  onUpdate: (bookings: EventBooking[]) => void,
  userId?: string,
  isAdmin?: boolean
): () => void {
  try {
    const q = isAdmin
      ? collection(db, COLLECTIONS.BOOKINGS)
      : (userId
        ? query(collection(db, COLLECTIONS.BOOKINGS), where('userId', '==', userId))
        : query(collection(db, COLLECTIONS.BOOKINGS), where('userId', '==', '__no_user__')));
    return onSnapshot(
      q,
      (snapshot) => {
        const map = new Map<string, EventBooking>();
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as EventBooking;
          const item = { ...data, id: docSnap.id || data.id };
          const key = item.id || item.refNumber;
          if (key) {
            map.set(key, item);
          }
        });
        const list = Array.from(map.values());
        list.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
        onUpdate(list);
      },
      (error) => {
        console.warn('Firestore bookings subscribe error:', error);
      }
    );
  } catch (error) {
    console.warn('Failed to setup bookings subscription:', error);
    return () => {};
  }
}


export async function markAdSubmissionsAsRead(userId: string) {
  try {
    const q = query(collection(db, COLLECTIONS.AD_SUBMISSIONS), where('advertiserId', '==', userId), where('userRead', '==', false));
    const snap = await getDocs(q);
    snap.docs.forEach(d => updateDoc(d.ref, { userRead: true }));
  } catch (e) {}
}
export async function markBookingsAsRead(userId: string) {
  try {
    const q = query(collection(db, COLLECTIONS.BOOKINGS), where('userId', '==', userId), where('userRead', '==', false));
    const snap = await getDocs(q);
    snap.docs.forEach(d => updateDoc(d.ref, { userRead: true }));
  } catch (e) {}
}
export async function markSupportMessagesAsRead(userId: string) {
  try {
    const q = query(collection(db, COLLECTIONS.SUPPORT_MESSAGES), where('userId', '==', userId), where('userRead', '==', false));
    const snap = await getDocs(q);
    snap.docs.forEach(d => updateDoc(d.ref, { userRead: true }));
  } catch (e) {}
}

export async function reorderAdsStartingFrom20(): Promise<void> {
  try {
    const eventsRef = collection(db, COLLECTIONS.EVENTS);
    const evSnap = await getDocs(eventsRef);
    let startPos = 20;
    
    // First, let's sort them by current position, then upload date
    const sortedDocs = evSnap.docs.map(doc => ({ id: doc.id, data: doc.data() as DanceEvent }))
      .sort((a, b) => {
        const posA = a.data.position || 999999;
        const posB = b.data.position || 999999;
        if (posA !== posB) return posA - posB;
        return new Date(b.data.uploadDate).getTime() - new Date(a.data.uploadDate).getTime();
      });

    for (const item of sortedDocs) {
      if (isExclusiveAd(item.data) && item.data.position === 1) {
        // Preserve the explicitly selected banner position.
        continue;
      }
      
      await updateDoc(doc(db, COLLECTIONS.EVENTS, item.id), {
        position: startPos
      });
      startPos++;
    }
    console.log('Ads reordered successfully starting from 20');
  } catch (error) {
    console.error('Error reordering ads:', error);
  }
}

export async function deleteAllBookingsForEvent(eventId: string): Promise<boolean> {
  try {
    if (!eventId || typeof eventId !== 'string' || !eventId.trim()) return false;
    const safeEvId = eventId.trim();
    const bookingsRef = collection(db, COLLECTIONS.BOOKINGS);
    const q = query(bookingsRef, where('eventId', '==', safeEvId));
    const snapshot = await getDocs(q);
    
    const deletePromises = snapshot.docs.map(docSnap => deleteDoc(docSnap.ref));
    await Promise.all(deletePromises);
    console.log(`Deleted ${snapshot.docs.length} bookings for soft-deleted event ${safeEvId}`);
    return true;
  } catch (error) {
    console.error('Error deleting bookings for event:', error);
    return false;
  }
}
