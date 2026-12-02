import { auth } from './firebase';
import type { AdChangeRequest } from '../types';

type AdChangeType = 'edit' | 'renew';

export async function reserveAdReference(eventId: string): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const token = await user.getIdToken();
  const response = await fetch('/api/ad-change-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'reserve-reference', eventId }),
  });
  if (!response.ok) throw new Error('AD_REFERENCE_UNAVAILABLE');
  const { eventRef } = await response.json();
  if (!Number.isSafeInteger(eventRef) || eventRef < 1) throw new Error('AD_REFERENCE_UNAVAILABLE');
  return eventRef;
}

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

export async function submitAdChangeRequest(targetId: string, requestType: AdChangeType, proposedData?: Record<string, unknown>) {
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
  return body as { ok: true; id: string; remainingToday?: number; alreadyPending?: boolean };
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

export function discardUnpublishedAd(submissionId: string) {
  return lifecycleRequest<{ success: true; skipped: number }>({ action: 'discard-unpublished-ad', submissionId });
}

export function setAdvertiserAdPaused(submissionId: string, paused: boolean) {
  return lifecycleRequest<{ success: true }>({ action: 'set-advertiser-pause', submissionId, paused });
}

export async function loadAdLifecycleInventory(cursor?: string) {
  return lifecycleRequest<{ items: Record<string, unknown>[]; nextCursor: string | null; readOnly: true }>({
    action: 'inventory', cursor,
  });
}

export function planLegacyCleanup(eventIds: string[]) {
  return lifecycleRequest<{ readOnly: true; planned: { id: string; reference: number; retainedSubmissionId: string | null; notifications: number; profiles: number }[]; blocked: { id: string; reference: number | null; reason: string }[]; referenceFloor: number; notifications: number; profiles: number; canApply: boolean }>({
    action: 'plan-legacy-cleanup', eventIds,
  });
}

export function applyApprovedLegacyCleanup(eventIds: string[]) {
  return lifecycleRequest<{ applied: boolean; planned: { id: string; reference: number }[]; blocked: unknown[]; referenceFloor: number; notifications: number; profiles: number }>({
    action: 'apply-legacy-cleanup', eventIds, confirmation: 'DELETE_LEGACY_PLACEHOLDERS',
  });
}

export function scanAdLifecyclePage(cursor?: string) {
  return lifecycleRequest<{ readOnly: true; collection: string; scanned: number; items: Record<string, unknown>[]; nextCursor: string | null }>({
    action: 'scan-all-ads', cursor,
  });
}

export function auditAdReference(reference: number) {
  return lifecycleRequest<Record<string, unknown>>({ action: 'audit-reference', reference });
}


async function submissionReviewAction(body: Record<string, unknown>) {
  const user = auth.currentUser;
  if (!user) throw new Error('UNAUTHENTICATED');
  const response = await fetch('/api/ad-change-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'AD_SUBMISSION_REVIEW_FAILED');
  return result;
}
export function rejectAdSubmission(targetId: string, expectedSubmittedAt: string, reason: string, final: boolean) {
  return submissionReviewAction({ action: 'reject-submission', targetId, expectedSubmittedAt, reason, final });
}
export function resubmitRejectedAd(targetId: string, proposedData: import('../types').AdSubmission) {
  return submissionReviewAction({ action: 'resubmit-rejected', targetId, proposedData });
}
