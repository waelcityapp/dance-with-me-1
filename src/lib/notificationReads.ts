import { isCityEvePublicHost } from '../utils/seoUrl';
import { arrayUnion, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { NotificationItem } from '../types';

// The two deployments share user profiles. Keep preview receipts separate.
const field = isCityEvePublicHost(location.hostname) ? 'notificationReads' : 'previewNotificationReads';
const guestKey = 'cityeve:guest:' + field;

export function receiptKey(item: NotificationItem) {
  return (item.adminTarget ? 'admin:' : 'notice:') + item.id;
}

export function applyReads(items: NotificationItem[], keys: ReadonlySet<string>) {
  return items.map(item => ({
    ...item,
    // Only legacy messages addressed to one account can have a trustworthy read flag.
    read: keys.has(receiptKey(item)) || Boolean(item.userId && item.read),
  }));
}

function guestReads(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(guestKey) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}

export function listenReads(uid: string | null, receive: (keys: Set<string>) => void, failed: () => void) {
  if (uid === null) {
    const refresh = () => receive(new Set(guestReads()));
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener(guestKey, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener(guestKey, refresh);
    };
  }
  return onSnapshot(doc(db, 'users', uid), snap => {
    const ids = snap.get(field);
    receive(new Set(Array.isArray(ids) ? ids : []));
  }, failed);
}

export async function saveReads(uid: string | null, keys: string[]) {
  if (!keys.length) return;
  if (uid === null) {
    if (auth.currentUser) throw new Error('ACCOUNT_CHANGED');
    localStorage.setItem(guestKey, JSON.stringify([...new Set([...guestReads(), ...keys])]));
    window.dispatchEvent(new Event(guestKey));
    return;
  }
  if (auth.currentUser?.uid !== uid) throw new Error('ACCOUNT_CHANGED');
  // Atomic union keeps simultaneous reads from multiple devices.
  await updateDoc(doc(db, 'users', uid), { [field]: arrayUnion(...keys) });
}

// Hidden entries share the account's atomic sync channel, but never change the source inbox.
export function bellItems(items: NotificationItem[], keys: ReadonlySet<string>) {
  return items.filter(item => !keys.has('hidden:' + receiptKey(item)));
}

export async function hideFromBell(uid: string, items: NotificationItem[]) {
  if (!uid || auth.currentUser?.uid !== uid) throw new Error('ACCOUNT_CHANGED');
  await saveReads(uid, items.map(item => 'hidden:' + receiptKey(item)));
}
