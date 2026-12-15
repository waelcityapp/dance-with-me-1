// Explicitly public broadcasts only. Legacy, private and admin records fail closed.
function isPublicBroadcast(item) {
  return item?.publicAnnouncement === true
    && !['userId', 'adminTarget', 'adminOnly', 'recipientId', 'targetUserId'].some(key => Object.hasOwn(item, key))
    && ['system', 'new_party', 'course_alert', 'trip', 'expiry_warning'].includes(item.type)
    && typeof item.date === 'string' && !!item.date;
}

// Keep the existing Firestore IDs compatible with saved read receipts and push tags.
const generalPrefix = 'notif_admin_';
const eventPrefix = 'notif-push-';
export const generalAlertId = () => generalPrefix + Date.now();
export const eventAlertId = () => eventPrefix + Date.now();

function hasSource(item, prefix) {
  return typeof item?.id === 'string' && item.id.startsWith(prefix)
    && /^\d+$/.test(item.id.slice(prefix.length)) && isPublicBroadcast(item);
}

// The general form can use any public icon, but never targets an individual event.
export function isHeaderBroadcast(item) {
  return hasSource(item, generalPrefix)
    && !Object.hasOwn(item, 'targetEventId') && !Object.hasOwn(item, 'relatedEventId');
}

export function isLiveBroadcast(item) {
  return isHeaderBroadcast(item) || hasSource(item, eventPrefix);
}

export function isStaffAlert(item, user) {
  return !!user?.isAdmin && !!user.id && item.userId === user.id &&
    (!!item.adminTarget || /^notif_(appr_adm|adm_pub|checkin_adm)_/.test(item.id));
}
