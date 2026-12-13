// Explicitly public broadcasts only. Legacy, private and admin records fail closed.
export function isPublicBroadcast(item) {
  return item?.publicAnnouncement === true
    && !['userId', 'adminTarget', 'adminOnly', 'recipientId', 'targetUserId'].some(key => Object.hasOwn(item, key))
    && ['system', 'new_party', 'course_alert', 'trip', 'expiry_warning'].includes(item.type)
    && typeof item.date === 'string' && !!item.date;
}
