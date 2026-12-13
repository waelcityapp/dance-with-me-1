import { useSyncExternalStore } from 'react';
import type { UserProfile } from '../types';

type BadgeData = Pick<UserProfile, 'id' | 'accountReference' | 'isMarketer' | 'marketerStatus' | 'marketerCode'>;
let current: BadgeData | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const snapshot = () => current;

// Reuse the account listener without resubscribing bookings or other profile queries.
export function publishBadges(next: BadgeData | null) {
  if (current?.id === next?.id && current?.accountReference === next?.accountReference &&
      current?.isMarketer === next?.isMarketer && current?.marketerStatus === next?.marketerStatus &&
      current?.marketerCode === next?.marketerCode) return;
  current = next;
  listeners.forEach(notify => notify());
}

export function useProfileBadges(user: UserProfile | null) {
  const live = useSyncExternalStore(subscribe, snapshot, snapshot);
  const data = live && live.id === user?.id ? live : user;
  return {
    reference: data?.accountReference || user?.accountReference,
    showWallet: Boolean(data?.isMarketer || data?.marketerCode),
    status: data?.marketerStatus || 'inactive',
  };
}
