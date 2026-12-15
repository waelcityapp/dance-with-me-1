// Explicitly public broadcasts only. Legacy, private and admin records fail closed.
export function isPublicBroadcast(item) {
  return item?.publicAnnouncement === true
    && !['userId', 'adminTarget', 'adminOnly', 'recipientId', 'targetUserId'].some(key => Object.hasOwn(item, key))
    && ['system', 'new_party', 'course_alert', 'trip', 'expiry_warning'].includes(item.type)
    && typeof item.date === 'string' && !!item.date;
}

// Only the general alert form writes notif_admin_ IDs. The icon is independent of the source.
export function isHeaderBroadcast(item) {
  return isPublicBroadcast(item) && /^notif_admin_\d+$/.test(item.id);
}

export function isLiveBroadcast(item) {
  return isHeaderBroadcast(item) || (isPublicBroadcast(item) && /^notif-push-\d+$/.test(item.id));
}

export function isStaffAlert(item, user) {
  return !!user?.isAdmin && !!user.id && item.userId === user.id &&
    (!!item.adminTarget || /^notif_(appr_adm|adm_pub|checkin_adm)_/.test(item.id));
}
