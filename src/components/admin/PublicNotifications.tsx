import React, { useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import type { NotificationItem } from '../../types';
import { adminApi } from '../../lib/adminAlerts';
import { isCityEvePublicHost } from '../../utils/seoUrl';
import { isPublicBroadcast } from '../../../shared/publicNotifications.js';

type Props = {
  items: NotificationItem[];
  lang: string;
  confirm: (message: string) => Promise<boolean>;
};

export function PublicNotifications({ items, lang, confirm }: Props) {
  const ar = lang === 'ar';
  const preview = !isCityEvePublicHost(location.hostname);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const broadcasts = items.filter(isPublicBroadcast);
  const selected = broadcasts.filter(item => checked.has(item.id));
  const warning = preview
    ? (ar ? 'قاعدة البيانات مشتركة. الحذف هنا يزيل الإشعارات من الموقع الرئيسي أيضًا.' : 'Shared database. Deleting here also removes notifications on the live site.')
    : (ar ? 'الحذف يزيل الإشعارات من جرس جميع المستخدمين.' : 'Deletion removes notifications from all user inboxes.');
  const labels: Record<string, string> = ar
    ? { system: 'عام', new_party: 'إعلان أو حفلة', course_alert: 'كورس', trip: 'رحلة أو مهرجان', expiry_warning: 'تنبيه هام' }
    : { system: 'General', new_party: 'Ad or event', course_alert: 'Course', trip: 'Trip or festival', expiry_warning: 'Warning' };
  const title = (item: NotificationItem) => ar ? item.titleAr || item.titleEn : item.titleEn || item.titleAr;

  async function remove(targets: NotificationItem[]) {
    if (busy || !targets.length) return;
    setBusy(true);
    setResult('');
    const count = targets.length;
    const detail = count === 1 ? ' «' + title(targets[0]) + '»' : '';
    let deleted = 0;
    try {
      const question = ar
        ? `هل تريد حذف الإشعارات العامة المحددة وعددها ${count}${detail}؟ ${warning} الحذف نهائي ولا يشمل الإشعارات الشخصية أو تنبيهات الإدارة.`
        : `Delete ${count} public notification(s)${detail}? ${warning} This is permanent. Private and admin alerts are excluded.`;
      if (!await confirm(question)) return;
      // Freeze the confirmed list. New arrivals must survive even when deleting all.
      for (let start = 0; start < count; start += 200) {
        const batch = targets.slice(start, start + 200).map(({ id, date }) => ({ id, date }));
        const response = await adminApi('delete-public', { selected: batch });
        if (!response.ok || response.deleted !== batch.length) throw new Error('UNCONFIRMED');
        deleted += response.deleted;
        setChecked(previous => {
          const next = new Set(previous);
          for (const item of batch) next.delete(item.id);
          return next;
        });
      }
      setResult(ar ? `تم حذف ${deleted} من الإشعارات العامة.` : `Deleted ${deleted} public notifications.`);
    } catch {
      setResult(ar ? `تأكد حذف ${deleted} من ${count}. تعذّر تأكيد الباقي. راجع القائمة قبل المحاولة مرة أخرى.`
        : `Confirmed ${deleted} of ${count} deletions. Check the list before retrying.`);
    } finally { setBusy(false); }
  }

  return <details className="group rounded-2xl border border-amber-500/30 bg-neutral-900 text-white">
    <summary className="flex cursor-pointer items-center gap-3 p-4 font-bold">
      <ChevronDown className="h-5 w-5 text-amber-400 group-open:rotate-180" />
      {ar ? 'إدارة الإشعارات العامة السابقة' : 'Manage past public notifications'}
      <span className="rounded-full bg-amber-400 px-2 text-sm text-black">{broadcasts.length}</span>
    </summary>
    <div className="space-y-3 border-t border-white/10 p-4 text-sm">
      <p className="text-amber-300">{warning}</p>
      <p className="text-neutral-300">{ar ? 'الإشعارات الشخصية وتنبيهات الإدارة مستبعدة من القائمة والحذف.' : 'Private and admin alerts are excluded from this list and deletion.'}</p>
      {broadcasts.length > 0 && <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy || !selected.length} onClick={() => remove(selected)}
          className="rounded-lg bg-red-700 px-3 py-2 font-bold disabled:opacity-40">
          {ar ? 'حذف المحدد' : 'Delete selected'} ({selected.length})
        </button>
        <button type="button" disabled={busy} onClick={() => remove(broadcasts)}
          className="rounded-lg border border-red-400/60 px-3 py-2 text-red-300 disabled:opacity-40">
          {ar ? 'حذف كل الإشعارات العامة' : 'Delete all public notifications'} ({broadcasts.length})
        </button>
      </div>}
      <p role="status">{busy ? (ar ? 'جارٍ التحقق…' : 'Checking…') : result}</p>
      {!broadcasts.length && <p>{ar ? 'لا توجد إشعارات عامة.' : 'No public notifications.'}</p>}
      <ul className="max-h-96 divide-y divide-white/10 overflow-y-auto">
        {broadcasts.map(item => <li key={item.id} className="flex items-start gap-3 py-3">
          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
            <input type="checkbox" disabled={busy} checked={checked.has(item.id)} className="mt-1 h-4 w-4 shrink-0 accent-amber-400"
              onChange={() => setChecked(previous => {
                const next = new Set(previous);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              })} />
            <span className="min-w-0 break-words">
              <span className="block text-xs text-amber-300">{labels[item.type]} · {new Date(item.date).toLocaleString(ar ? 'ar-EG' : 'en-GB')}</span>
              <strong className="my-1 block" dir="auto">{title(item)}</strong>
              <span className="block text-neutral-300" dir="auto">{ar ? item.messageAr || item.messageEn : item.messageEn || item.messageAr}</span>
            </span>
          </label>
          <button type="button" disabled={busy} onClick={() => remove([item])} aria-label={(ar ? 'حذف ' : 'Delete ') + title(item)}
            className="rounded-lg p-2 text-red-300 hover:bg-red-500/20"><Trash2 className="h-5 w-5" /></button>
        </li>)}
      </ul>
    </div>
  </details>;
}
