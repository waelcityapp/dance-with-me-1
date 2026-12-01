import { auth } from './firebase';
import type { AdChangeRequest } from '../types';

export type AdChangeType = 'edit' | 'renew' | 'republish' | 'reactivate' | 'archive';

export async function loadAdChangeRequests(signal: AbortSignal): Promise<AdChangeRequest[]> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const token = await user.getIdToken();
  const response = await fetch('/api/ad-change-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'list' }),
    signal,
  });
  if (!response.ok) throw new Error('AD_CHANGE_LIST_FAILED');
  const { items }: { items?: AdChangeRequest[] } = await response.json();
  if (!Array.isArray(items)) throw new Error('INVALID_AD_CHANGE_LIST');
  return items;
}

export async function submitAdChangeRequest(targetId: string, requestType: AdChangeType, proposedData: Record<string, unknown>) {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const token = await user.getIdToken();
  const response = await fetch('/api/ad-change-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ targetId, requestType, proposedData }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'AD_CHANGE_REQUEST_FAILED');
  return body as { ok: true; id: string; remainingToday: number };
}

export async function reviewAdChangeRequest(requestId: string, decision: 'approve' | 'reject', reviewNote = '') {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const token = await user.getIdToken();
  const response = await fetch('/api/ad-change-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'review', requestId, decision, reviewNote }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'AD_CHANGE_REVIEW_FAILED');
  return body;
}

export async function removeExpiredAdFromAccount(targetId: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const token = await user.getIdToken();
  const response = await fetch('/api/ad-change-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'remove-expired', targetId }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.removedFromAdvertiserAt) {
    throw new Error(body.error || 'AD_REMOVAL_FAILED');
  }
  return body.removedFromAdvertiserAt;
}

async function lifecycleRequest<T>(body: Record<string, unknown>): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const response = await fetch('/api/cleanup-archived-ads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const result: T & { error?: string } = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'AD_LIFECYCLE_UNAVAILABLE');
  return result;
}

export async function queueAdCleanup(target: { submissionId: string } | { eventId: string }) {
  await lifecycleRequest({ action: 'queue', ...target });
}

export async function loadAdLifecycleInventory(graceDays: number, cursor?: string) {
  return lifecycleRequest<{ items: Record<string, unknown>[]; graceDays: number; nextCursor: string | null; readOnly: true }>({
    action: 'inventory', graceDays, cursor,
  });
}
