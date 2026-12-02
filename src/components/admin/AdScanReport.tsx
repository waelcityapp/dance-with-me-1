import React, { useMemo, useState } from 'react';
import { summarizeAdScan } from '../../../shared/adScanPresentation.js';

const issueLabels: Record<string, [string, string]> = {
  PUBLICATION_NOT_VERIFIED: ['تعذر تأكيد ارتباط طلب الإعلان بسجل نشره.', 'The link between the ad request and its publication could not be verified.'],
  PUBLICATION_RECORD_EXISTS: ['يوجد سجل نشر أو سجل قديم يمنع الحذف حتى يتم التحقق منه.', 'An existing publication or legacy record blocks deletion until verified.'],
  AD_PUBLICATION_OR_LINK_UNVERIFIED: ['تعذر التحقق من بيانات ربط الإعلان بالنشر.', 'Publication ownership or linkage could not be verified.'],
  AD_SUBMISSION_OWNERSHIP_UNVERIFIED: ['تعذر تأكيد ملكية سجل الإعلان.', 'Ad record ownership could not be verified.'],
  LINKED_AD_SUBMISSION_MISSING: ['طلب الإعلان المرتبط بسجل النشر مفقود.', 'The linked ad request is missing.'],
  AMBIGUOUS_AD_SUBMISSION: ['يوجد أكثر من طلب محتمل لنفس الإعلان.', 'Multiple requests may refer to the same ad.'],
  AMBIGUOUS_AD_PUBLICATION: ['يوجد أكثر من سجل نشر محتمل.', 'Multiple publications may refer to this ad.'],
  CONFLICTING_SUBMISSION_LINKS: ['تعارض بين معرّفات طلب الإعلان في سجل النشر.', 'Conflicting request identifiers in the publication.'],
  LINKED_UNPUBLISHED_RECORD: ['سجل مرتبط بالإعلان لكنه غير منشور.', 'A linked record is unpublished.'],
  UNKNOWN_AD_EXPIRY: ['موعد انتهاء الإعلان غير مؤكد.', 'The ad end date is not verified.'],
  COMPETING_LEGACY_REQUESTS: ['هناك طلب آخر يحمل معرّفًا أو رقمًا مرجعيًا متعارضًا.', 'Another request claims a conflicting identity or reference.'],
  UNRESOLVED_CHANGE_REQUEST: ['طلب تعديل أو تجديد غير محسوم يمنع الحذف.', 'An unresolved edit or renewal request blocks deletion.'],
  HISTORICAL_CHANGE_OWNERSHIP_UNVERIFIED: ['تعذر تأكيد ملكية طلب تعديل قديم.', 'A historical change request has unverified ownership.'],
  PENDING_CHANGE_REQUEST: ['يوجد طلب تعديل أو تجديد في انتظار المراجعة.', 'An edit or renewal request is awaiting review.'],
  PENDING_CHANGE_ON_REJECTED_AD: ['يوجد طلب معلق رغم رفض الإعلان.', 'A request is pending on a rejected ad.'],
  CHANGE_TARGET_MISSING: ['طلب التعديل أو التجديد لا يجد الإعلان التابع له.', 'The target ad of a change request is missing.'],
  CHANGE_OWNER_UNVERIFIED: ['تعذر تأكيد ملكية طلب التعديل.', 'Change request ownership could not be verified.'],
  CHANGE_PUBLICATION_MISSING: ['سجل النشر المرتبط بطلب التعديل مفقود.', 'A change request points to a missing publication.'],
  CHANGE_PUBLICATION_CONFLICT: ['تعارض بين طلب التعديل وسجل النشر.', 'Change request and publication conflict.'],
  CHANGE_DATE_UNKNOWN: ['تاريخ طلب التعديل غير مؤكد.', 'Change request date is not verified.'],
  RENEWAL_REVIEW_FLAG: ['الإعلان يحمل علامة طلب تجديد للمراجعة.', 'The ad has a renewal review flag.'],
  MEDIA_REVIEW_FLAG: ['الإعلان يحمل علامة تعديل الوسائط للمراجعة.', 'The ad has a media review flag.'],
  REVIEW_FLAGS_PRESENT: ['توجد علامات مراجعة معلقة على الإعلان.', 'Review flags are present.'],
  HISTORICAL_REPORT_REQUIRES_RECONCILIATION: ['توجد إحصائيات قديمة تحتاج إلى التحقق.', 'Historical reports require reconciliation.'],
  HISTORICAL_FINANCIAL_OR_TICKET_DEPENDENCIES: ['توجد سجلات حجوزات أو بيانات مرتبطة تحتاج مراجعة.', 'Linked booking or other records require review.'],
  REFERENCE_MARKETING_RULE_EXISTS: ['يوجد إعداد تسويقي مرتبط بالرقم المرجعي.', 'A marketing rule is linked to this reference.'],
  INSPECTION_FAILED: ['لم يكتمل فحص هذا السجل.', 'Inspection of this record did not complete.'],
  DELETION_DEADLINE_NOT_REACHED_OR_UNKNOWN: ['موعد الحذف لم يحن أو غير مؤكد.', 'The deletion deadline is not reached or unknown.'],
  STATUS_NOT_ELIGIBLE: ['حالة الإعلان الحالية لا تسمح بالحذف.', 'The current ad status is not eligible for deletion.'],
};

export function AdScanReport({ report, lang }: { report: any; lang: 'ar' | 'en' }) {
  const ar = lang === 'ar';
  const [showAll, setShowAll] = useState(false);
  const result = useMemo(() => summarizeAdScan(report), [report]);
  const labels = (code: string) => issueLabels[code]?.[ar ? 0 : 1] || (ar ? 'حالة تحتاج مراجعة فنية.' : 'A condition needs technical review.');
  const visible = result.groups.filter(group => showAll || group.issues.length || group.inspectionFailed);
  const stats = [
    [ar ? 'الإعلانات المفحوصة' : 'Ads scanned', result.adCount, 'text-slate-900 dark:text-white'],
    [ar ? 'بلا مشكلات مكتشفة' : 'No issues found', result.healthyCount, 'text-emerald-700 dark:text-emerald-400'],
    [ar ? 'تحتاج مراجعة' : 'Need review', result.problemCount, 'text-rose-700 dark:text-rose-400'],
  ] as const;
  return (
    <div dir={ar ? 'rtl' : 'ltr'} className="space-y-4 text-start text-sm text-slate-800 dark:text-slate-100">
      <div className="grid grid-cols-3 gap-2">
        {stats.map(([label, count, color]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-2.5 dark:border-neutral-700 dark:bg-neutral-800">
          <div className={'text-2xl font-bold tabular-nums ' + color}>{count}</div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">{label}</div>
        </div>)}
      </div>
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {ar ? `إجمالي السجلات المقروءة: ${result.scanned} • سجلات قديمة مصنفة كمحذوفة: ${result.placeholderCount}` : `Records read: ${result.scanned} • Legacy records marked deleted: ${result.placeholderCount}`}
        {result.additionalIssueCount > 0 && (ar ? ` • سجلات مستقلة تحتاج مراجعة: ${result.additionalIssueCount}` : ` • Separate records needing review: ${result.additionalIssueCount}`)}
      </p>
      {!result.complete && <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        {ar ? 'الفحص غير مكتمل: بعض السجلات تعذر التحقق منها. الأعداد تعكس النتائج المتاحة فقط.' : 'The scan is incomplete: some records could not be verified. Counts reflect the available results only.'}
        {report?.error && <p className="mt-1 break-all text-xs" dir="ltr">{String(report.error)}</p>}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{showAll ? (ar ? 'كل النتائج' : 'All results') : (ar ? 'الإعلانات والسجلات التي تحتاج مراجعة' : 'Ads and records needing review')}</h3>
        <button type="button" onClick={() => setShowAll(value => !value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white">
          {showAll ? (ar ? 'عرض المشكلات فقط' : 'Issues only') : (ar ? 'عرض كل الإعلانات' : 'Show all ads')}
        </button>
      </div>
      {!visible.length && <p className="rounded-xl border border-slate-200 p-4 dark:border-neutral-700">{ar ? 'لا توجد مشكلات في النتائج المتاحة.' : 'No issues found in the available results.'}</p>}
      {visible.map(group => {
        const candidates = group.records.flatMap(row => Array.isArray(row.candidates) ? row.candidates : []);
        const missingOriginal = candidates.some(row => row.recordedIdMatches && !row.exists);
        const emptyReplacement = candidates.some(row => row.exists && row.placeholder && !row.recordedIdMatches);
        const unlinkedExisting = candidates.some(row => row.exists && !row.placeholder && !row.hasOwner && !row.linkedSubmissionId);
        const messages = new Set<string>();
        if (missingOriginal && emptyReplacement) messages.add(ar ? 'سجل النشر الأصلي مفقود، ويوجد سجل قديم مصنّف كمحذوف يحمل الرقم المرجعي نفسه.' : 'The original publication is missing; a legacy record marked deleted has the same reference.');
        else if (unlinkedExisting) messages.add(ar ? 'سجل النشر موجود، لكنه لا يحتوي على معرّف المالك أو رابط طلب الإعلان.' : 'The publication exists but has neither an owner ID nor a request link.');
        for (const code of group.issues) {
          if ((missingOriginal && emptyReplacement || unlinkedExisting) && ['PUBLICATION_RECORD_EXISTS', 'PUBLICATION_NOT_VERIFIED', 'AD_PUBLICATION_OR_LINK_UNVERIFIED'].includes(code)) continue;
          if (code === 'INSPECTION_FAILED' && group.issues.length > 1) continue;
          messages.add(labels(code));
        }
        const needsReview = group.issues.length > 0 || group.inspectionFailed;
        return <article key={group.key} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-800">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h4 className="break-words font-bold">{group.title || (ar ? 'سجل بدون اسم إعلان' : 'Record without an ad title')}</h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{ar ? 'الرقم المرجعي: ' : 'Reference: '}{group.reference ?? '—'}</p>
            </div>
            <span className={'rounded-md px-2 py-1 text-xs font-semibold ' + (needsReview ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300')}>
              {needsReview ? (ar ? 'تحتاج مراجعة' : 'Needs review') : (ar ? 'لا توجد مشكلة مكتشفة' : 'No issue found')}
            </span>
          </div>
          {[...messages].map(message => <p key={message} className="leading-relaxed text-slate-700 dark:text-slate-200">{message}</p>)}
          <details className="border-t border-slate-100 pt-2 dark:border-neutral-700">
            <summary className="cursor-pointer text-xs font-semibold text-blue-700 dark:text-blue-300">{ar ? 'تفاصيل الفحص' : 'Inspection details'}</summary>
            <div className="mt-2 space-y-2 text-xs">
              {group.records.map(row => <div key={row.collection + ':' + row.id} className="break-words">
                <p>{ar ? ({ events: 'سجل النشر', ad_submissions: 'طلب الإعلان', ad_change_requests: 'طلب التعديل' } as Record<string, string>)[row.collection] || 'سجل' : row.collection}: <span dir="ltr">{row.id}</span></p>
                {row.inspectionError && <p dir="ltr" className="break-all text-slate-500 dark:text-slate-400">{row.inspectionError}</p>}
                {Array.isArray(row.issues) && row.issues.map((code: string) => <p key={code} dir="ltr" className="break-all text-slate-500 dark:text-slate-400">{code}</p>)}
              </div>)}
            </div>
          </details>
        </article>;
      })}
      {result.placeholderCount > 0 && <section className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-neutral-700">
        <h3 className="font-bold">{ar ? 'السجلات القديمة المصنّفة كمحذوفة' : 'Legacy records marked deleted'}</h3>
        <p className="text-xs text-slate-600 dark:text-slate-300">{ar ? 'هذه السجلات قد تحتوي على بيانات متبقية. الأعداد قد تتداخل، ولا تعني أن الحذف آمن.' : 'These records may retain data. Counts may overlap and do not authorize deletion.'}</p>
        {report.items.filter((row: any) => row.collection === 'events' && row.placeholder).map((row: any) => {
          const d = row.legacyEmpty;
          const labels = [
            ['bookings', 'الحجوزات', 'Bookings'], ['ticketScopes', 'سجلات التذاكر', 'Ticket scopes'],
            ['changes', 'طلبات التعديل', 'Change requests'], ['notifications', 'الإشعارات المرتبطة', 'Related notifications'],
            ['targetedNotifications', 'الإشعارات المستهدفة', 'Targeted notifications'], ['marketingRules', 'قواعد التسويق', 'Marketing rules'],
            ['marketingRulesByReference', 'قواعد التسويق بالرقم المرجعي', 'Marketing rules by reference'],
            ['likes', 'حسابات أعجبت بالإعلان', 'Profiles with likes'], ['bookedProfiles', 'حسابات مرتبطة بحجز', 'Profiles with bookings'],
            ['reportDays', 'أيام الإحصائيات', 'Report days'], ['requestByEventId', 'طلبات بمعرّف النشر', 'Requests by event ID'],
            ['requestByOuterRef', 'طلبات بالرقم المرجعي', 'Requests by reference'], ['requestByNestedRef', 'طلبات برقم النشر المرجعي', 'Requests by nested reference'],
            ['eventsByReference', 'سجلات النشر بالرقم نفسه (يشمل هذا السجل)', 'Events with same reference (includes this record)'],
          ];
          return <details key={row.id} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-800">
            <summary className="cursor-pointer font-semibold">{ar ? 'الرقم المرجعي: ' : 'Reference: '}{row.reference ?? '—'}</summary>
            <p dir="ltr" className="mt-2 break-all text-xs text-slate-500 dark:text-slate-400">{row.id}</p>
            {!d ? <p className="mt-2 text-amber-700 dark:text-amber-300">{ar ? 'لم يكتمل فحص الارتباطات.' : 'Dependency inspection incomplete.'}</p> : <>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {labels.map(([key, a, e]) => <div key={key} className="flex justify-between gap-2"><span>{ar ? a : e}</span><strong>{d[key] ?? '—'}</strong></div>)}
                <div>{ar ? 'سجل إحصائيات: ' : 'Report exists: '}{d.reportExists ? (ar ? 'نعم' : 'Yes') : (ar ? 'لا' : 'No')}</div>
                <div>{ar ? 'عداد الأرقام المرجعية: ' : 'Reference counter: '}{d.referenceCounter ?? '—'}</div>
              </div>
              <p className="mt-2 text-xs">{ar ? 'عدد أنواع الحقول المتبقية: ' : 'Retained field types: '}{d.retainedContent?.length ?? 0}</p>
            </>}
          </details>;
        })}
      </section>}
      <p className="text-xs text-slate-500 dark:text-slate-400">{ar ? 'التقرير للقراءة فقط؛ لا يعدّل أو يحذف أي بيانات.' : 'Read-only report; no data is changed or deleted.'}</p>
    </div>
  );
}
