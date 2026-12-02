import { getAdSubmissionState, getPublishedAdState } from '../../shared/eventExpiry.js';
import type { Language } from '../types';

const labels = {
  active: ['نشط', 'Active'], expired: ['منتهي الصلاحية', 'Expired'], paused: ['موقوف إداريًا', 'Paused by admin'],
  pending: ['طلب قيد المراجعة', 'Request under review'], rejected: ['طلب مرفوض', 'Request rejected'],
  unknown: ['تاريخ الانتهاء غير مؤكد', 'Expiry needs verification'], unpublished: ['غير منشور', 'Not published'],
};

export function adStateLabel(state: ReturnType<typeof getAdSubmissionState> | ReturnType<typeof getPublishedAdState>, lang: Language) {
  return labels[state][lang === 'ar' ? 0 : 1];
}
