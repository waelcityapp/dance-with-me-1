/**
 * Utility functions for Event Expiry (at end of event day) & Formatting
 */

import { dayMs, hourMs, isEventExpired, legacyEventExpiry, verifiedAdExpiry } from '../../shared/eventExpiry.js';
import type { DanceEvent } from '../types';
export { isEventExpired };

export function getDaysRemainingBeforeExpiry(event: DanceEvent) {
  const expiry = verifiedAdExpiry(event);
  const remaining = (Number.isFinite(expiry) ? expiry : legacyEventExpiry(event.eventDate)) - Date.now();
  const time = Number.isFinite(remaining) ? Math.max(0, remaining) : 0;
  return { days: Math.floor(time / dayMs), hours: Math.floor((time % dayMs) / hourMs) };
}

/**
 * Format event date nicely in Arabic or English
 */
export function formatDate(dateStr: string, lang: 'ar' | 'en'): string {
  try {
    const date = new Date(dateStr);
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(date);
  } catch (e) {
    return dateStr;
  }
}

/**
 * Format time in Arabic or English
 */
export function formatTime(dateStr: string, lang: 'ar' | 'en'): string {
  try {
    const date = new Date(dateStr);
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(date);
  } catch (e) {
    return '';
  }
}

/**
 * Format relative time (e.g. "منذ ساعتين", "2 hours ago")
 */
export function formatRelativeTime(dateStr: string, lang: 'ar' | 'en'): string {
  try {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMinutes = Math.floor(diffMs / (1000 * 60));

    if (lang === 'ar') {
      if (diffDays > 0) return `منذ ${diffDays} يوم`;
      if (diffHours > 0) return `منذ ${diffHours} ساعة`;
      if (diffMinutes > 0) return `منذ ${diffMinutes} دقيقة`;
      return 'الآن';
    } else {
      if (diffDays > 0) return `${diffDays}d ago`;
      if (diffHours > 0) return `${diffHours}h ago`;
      if (diffMinutes > 0) return `${diffMinutes}m ago`;
      return 'Just now';
    }
  } catch (e) {
    return dateStr;
  }
}
