import type { NotificationItem } from '../types';

export function isNotificationForUser(notification: NotificationItem, userId?: string, lang?: 'ar' | 'en', isAdmin = false) {
  if (notification.userId) return notification.userId === userId;
  if (notification.publicAnnouncement !== true && !isAdmin) return false;
  const mode = notification.contentLangMode;
  return !lang || !mode || mode === 'both' || mode === lang;
}

export function createLiveNotificationTracker() {
  const seen = new Set<string>();
  let hasServerSnapshot = false;

  return (
    notifications: { item: NotificationItem; hasPendingWrites: boolean }[],
    fromCache: boolean,
  ): NotificationItem[] | null => {
    if (fromCache) return null;

    const newNotifications: NotificationItem[] = [];
    for (const { item, hasPendingWrites } of notifications) {
      // Initial server data is history. After that, only confirmed creations are live.
      if (hasServerSnapshot && hasPendingWrites) continue;
      if (hasServerSnapshot && !seen.has(item.id) && !item.read) newNotifications.push(item);
      // Retain IDs after deletion so that an old document cannot replay during this session.
      seen.add(item.id);
    }
    hasServerSnapshot = true;
    return newNotifications;
  };
}
