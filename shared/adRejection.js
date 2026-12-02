import { dateMillis, dayMs } from './eventExpiry.js';

export const rejectionGraceDays = 10;
export const maxAdResubmissions = 3;
export function rejectionDeadline(ad) {
  const rejectedAt = dateMillis(ad?.rejectedAt ?? ad?.reviewedAt);
  return Number.isFinite(rejectedAt) && rejectedAt > 0 ? rejectedAt + rejectionGraceDays * dayMs : NaN;
}
export function adResubmissionCount(ad) {
  const count = ad?.resubmissionCount ?? 0;
  return Number.isInteger(count) && count >= 0 ? count : maxAdResubmissions;
}
export function canResubmitRejectedAd(ad, now = Date.now()) {
  return ad?.status === 'rejected' && ad.rejectionPolicyVersion === 1
    && ad.rejectionFinal === false && typeof ad.rejectionReason === 'string' && !!ad.rejectionReason.trim()
    && !ad.rejectionPurgeStarted && !ad.mediaChangeRequest && !ad.renewalRequest
    && adResubmissionCount(ad) < maxAdResubmissions && now < rejectionDeadline(ad);
}
