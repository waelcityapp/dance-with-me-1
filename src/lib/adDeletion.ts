const messages: Record<string, [string, string]> = {
  DECLINED: ['تعذّر حذف الإعلان.', 'The ad could not be deleted.'],
  ACTIVE: ['مدة عرض الإعلان لسه ما انتهتش. انتظر انتهاء العرض.', 'This ad is still active. Wait until its display period ends.'],
  BUSY: ['في عملية حذف سابقة أو اتغيّرت حالة الطلب. حدّث القائمة قبل المحاولة تاني.', 'Another operation is running or the request changed. Refresh the list before retrying.'],
  REVIEW: ['في طلب تعديل أو تجديد مرتبط بالإعلان. راجع حالته مع الإدارة.', 'A related change or renewal needs review. Check with the admin team.'],
  CHANGED: ['حالة الإعلان اتغيّرت أو لم تعد تسمح بالحذف. حدّث قائمة إعلاناتك.', 'The ad changed or is no longer eligible for deletion. Refresh your ads.'],
  DEADLINE: ['موعد الحذف لسه ما جاش أو تعذّر التحقق منه. راجع تاريخ الانتهاء مع الإدارة.', 'The deletion date has not arrived or could not be verified. Check the expiry with support.'],
  TICKETS: ['في حجوزات أو تذاكر أو سجلات مالية مرتبطة بالإعلان. اطلب من الإدارة مراجعتها.', 'Linked bookings, tickets or financial records need admin review.'],
  COMMISSION: ['في عمولة أو قاعدة تسويق مرتبطة بالإعلان. اطلب مراجعتها من الإدارة.', 'A commission or marketing rule needs admin review.'],
  DUPLICATE: ['في أكتر من سجل مرتبط بنفس الإعلان. اطلب من الإدارة مراجعة الرقم المرجعي.', 'Several records match this ad. Ask the admin team to check its reference.'],
  PUBLICATION: ['في سجل نشر مرتبط بالطلب أو تعذّر التحقق من ارتباطه. اطلب مراجعة سجل النشر.', 'A publication exists or its link could not be verified. Ask for a publication review.'],
  HISTORY: ['في بيانات قديمة مرتبطة بالإعلان محتاجة مراجعة الإدارة قبل الحذف.', 'Historical records linked to this ad need admin review.'],
  SHARED_MEDIA: ['في صور أو فيديوهات مستخدمة في سجلات تانية. اطلب مراجعتها قبل إزالتها.', 'Some media are shared with other records. Ask support to review them.'],
  MEDIA_CHECK: ['بعض الملفات محمية أو تعذّر تأكيد ملكيتها. اطلب مراجعة الوسائط من الإدارة.', 'Some files are protected or ownership could not be verified. Ask support to review the media.'],
  MEDIA_SERVICE: ['تعذّر تأكيد إزالة الملفات من خدمة الوسائط. راجع الإدارة لفحص الخدمة.', 'Media removal could not be confirmed. Ask support to check the media service.'],
  UNAUTHENTICATED: ['تعذّر تأكيد تسجيل الدخول. سجّل الدخول من جديد.', 'Your session could not be verified. Sign in again.'],
  FORBIDDEN: ['الحساب الحالي غير مصرح له بالحذف. راجع حساب صاحب الإعلان.', 'This account cannot delete the ad. Check the advertiser account.'],
  PREVIEW_DISABLED: ['الحذف الفعلي متوقف في نسخة المعاينة لحماية البيانات. الإعلان لم يُحذف.', 'Deletion is disabled in preview to protect live data. The ad was not deleted.'],
  AD_PURGE_DISABLED: ['الحذف متوقف حاليًا على الخادم. اطلب من الإدارة مراجعة إعدادات الحذف.', 'Deletion is disabled on the server. Ask an administrator to check the settings.'],
  INVALID_SUBMISSION_ID: ['رقم الطلب غير صالح. حدّث قائمة الإعلانات.', 'Invalid submission ID. Refresh your ads.'],
  AD_DISCARD_UNVERIFIED: ['تعذّر التحقق من الطلب أو ملكيته أو البيانات المرتبطة به. راجع الإدارة برقم الطلب.', 'The submission, owner or linked records could not be verified. Contact support with the request ID.'],
  NETWORK: ['انقطع الاتصال أو تعذّر الوصول للخادم. تأكد من الإنترنت وحدّث القائمة قبل تكرار الحذف.', 'The server could not be reached. Check your connection and refresh your ads before retrying.'],
  TIMEOUT: ['انتهت مهلة الانتظار. ممكن يكون الحذف مستمر. حدّث القائمة قبل أي محاولة تانية.', 'The request timed out. Deletion may still be running. Refresh your ads before retrying.'],
  RATE_LIMIT: ['طلبات كتير في وقت قصير. انتظر قليلًا ثم حدّث القائمة.', 'Too many requests. Wait a moment and refresh the list.'],
  AD_LIFECYCLE_UNAVAILABLE: ['الخادم لم يؤكد اكتمال الحذف. حدّث القائمة، ولو استمرت المشكلة ابعت رقم الطلب للإدارة.', 'The server could not confirm deletion. Refresh the list and send the request ID to support if needed.'],
  INVALID_RESPONSE: ['رد الخادم ناقص أو غير متوقع. حدّث القائمة قبل تكرار الحذف.', 'The server response was incomplete. Refresh your ads before retrying.'],
};

export function deletionMessage(code: string, ar: boolean) {
  const safe = Object.hasOwn(messages, code) ? code : 'AD_LIFECYCLE_UNAVAILABLE';
  return messages[safe][ar ? 0 : 1];
}

export function deletionError(error: unknown) {
  const code = (error as {code?: string})?.code;
  if (code === 'auth/network-request-failed' || error instanceof TypeError) return 'NETWORK';
  if (code?.startsWith('auth/')) return 'UNAUTHENTICATED';
  const key = error instanceof Error ? error.message : '';
  return Object.hasOwn(messages, key) ? key : 'AD_LIFECYCLE_UNAVAILABLE';
}

export function checkDeletion(status: number, body: {success?: boolean; skipped?: number; error?: string; reason?: string; reasons?: string[]} | null) {
  if (status < 200 || status >= 300) {
    const byStatus: Record<number,string> = {401:'UNAUTHENTICATED',403:'FORBIDDEN',408:'TIMEOUT',429:'RATE_LIMIT',504:'TIMEOUT'};
    const fallback = status < 500 || body?.success === false ? 'DECLINED' : 'AD_LIFECYCLE_UNAVAILABLE';
    throw new Error(byStatus[status] || body?.reason || body?.error || fallback);
  }
  if (body?.success !== true || !Number.isSafeInteger(body.skipped) || body.skipped! < 0) throw new Error('INVALID_RESPONSE');
  const reasons = Array.isArray(body.reasons) ? body.reasons.filter(key => ['MEDIA_CHECK','MEDIA_SERVICE','SHARED_MEDIA'].includes(key)) : [];
  return {skipped: body.skipped!, reasons};
}
