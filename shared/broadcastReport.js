// A successful web-push request means provider acceptance, not device delivery.
export function broadcastReport(saved, push, lang, source = 'general') {
  const ar = lang === 'ar';
  const inbox = source === 'event'
    ? (saved
      ? (ar ? 'حُفظ تنبيه الإعلان. لن يظهر في جرس التنبيهات العامة.' : 'Event alert saved. It will not appear in the public notification bell.')
      : (ar ? 'تعذّر حفظ تنبيه الإعلان.' : 'Could not save the event alert.'))
    : saved
    ? (ar ? 'حُفظ التنبيه في جرس الإشعارات العامة.' : 'Saved in the public notification bell.')
    : (ar ? 'تعذّر حفظ الإشعار في الموقع.' : 'Could not save the in-app notification.');
  const report = (status, message) => ({ status, inbox, message });
  if (push === null) return report(saved ? 'success' : 'error', ar ? 'لم تطلب إرسالًا للأجهزة.' : 'Device push was not requested.');
  const { sentCount: sent, failCount: failed, totalSubscribers: total } = push ?? {};
  if (![sent, failed, total].every(n => Number.isSafeInteger(n) && n >= 0)
    || sent + failed !== total || (push.success !== true && sent === total && total > 0)) {
    return report('error', ar ? 'تعذّر تأكيد نتيجة الإرسال للأجهزة.' : 'Could not confirm the device push result.');
  }
  if (!total) return report(saved ? 'warning' : 'error', ar ? 'لا توجد أجهزة مؤهلة لهذا الإشعار.' : 'No eligible devices for this notification.');
  const status = !sent ? 'error' : failed || !saved ? 'warning' : 'success';
  const counts = ar
    ? `قبلت خدمة الإشعارات ${sent} من ${total}. عدد المحاولات الفاشلة ${failed}.`
    : `Push service accepted ${sent} of ${total}. Failed attempts: ${failed}.`;
  const prefix = !sent ? (ar ? 'فشل الإرسال لكل الأجهزة.' : 'All push attempts failed.')
    : failed ? (ar ? 'إرسال جزئي.' : 'Partial send.') : '';
  return report(status, [prefix, counts].filter(Boolean).join(' '));
}
