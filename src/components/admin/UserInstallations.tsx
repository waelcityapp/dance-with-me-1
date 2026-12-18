import { useEffect, useState } from 'react';
import { RefreshCw, Smartphone } from 'lucide-react';
import { auth } from '../../lib/firebase';

type RecordDate = { installedAt: number | null; firstSeenAt?: number | null };
type Page = { items: (RecordDate & { id: string })[]; next: string | null; preview: boolean };
type Result = { adminId: string; records: Map<string, RecordDate>; preview: boolean };

export function useUserInstallations(adminId?: string) {
  const [result, setResult] = useState<Result>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setResult(undefined);
    setFailed(false);
    if (!adminId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read(owner: string) {
      const account = auth.currentUser;
      if (account?.uid !== owner) throw Error();
      const token = await account.getIdToken();
      const records = new Map<string, RecordDate>();
      let cursor: string | null = null;
      do {
        if (signal.aborted || auth.currentUser?.uid !== owner) return;
        const response = await fetch('/api/installations' + (cursor ? '?after=' + encodeURIComponent(cursor) : ''), {
          headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal,
        });
        if (!response.ok) throw Error();
        const page: Page = await response.json();
        if (signal.aborted || auth.currentUser?.uid !== owner) return;
        for (const row of page.items) records.set(row.id, row);
        if (page.next === null) {
          setResult({ adminId: owner, records, preview: page.preview });
          return;
        }
        if (!page.next || page.next === cursor) throw Error();
        cursor = page.next;
      } while (cursor);
    }
    read(adminId).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [adminId, revision]);
  const data = result?.adminId === adminId ? result : undefined;
  return { data, failed, refresh: () => { setFailed(false); setResult(undefined); setRevision(n => n + 1); } };
}

type Report = ReturnType<typeof useUserInstallations>;
export function UserTotals({ count, ar, report }: { count?: number; ar: boolean; report: Report }) {
  const { data, failed, refresh } = report;
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-200 bg-white p-4 text-neutral-900 dark:border-purple-500/30 dark:bg-neutral-900 dark:text-white">
    <div className="flex flex-wrap items-center gap-3 font-bold">
      {ar ? 'إجمالي الحسابات المسجّلة' : 'Total registered accounts'}
      <strong className="rounded-xl bg-purple-100 px-3 py-1 text-2xl tabular-nums text-purple-900 dark:bg-purple-500/20 dark:text-purple-200">{count ?? '—'}</strong>
    </div>
    <button type="button" onClick={refresh} disabled={!data && !failed} className="inline-flex items-center gap-2 rounded-xl bg-purple-700 px-3 py-2 text-sm font-bold text-white hover:bg-purple-800 disabled:opacity-70">
      <RefreshCw size={15} className={!data && !failed ? 'animate-spin' : ''}/>
      {failed ? (ar ? 'إعادة المحاولة' : 'Retry') : (ar ? 'تحديث التثبيتات' : 'Refresh installations')}
    </button>
    <p role="status" className="w-full text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
      {failed ? (ar ? 'تعذّر تحميل سجل التثبيتات.' : 'Could not load installation records.') :
        !data ? (ar ? 'جارٍ تحميل التثبيتات…' : 'Loading installations…') : <>
          {data.preview && <b>{ar ? 'سجل المعاينة فقط. ' : 'Preview records only. '}</b>}
          {ar ? 'السجل يوضح التثبيت أو أول فتح من الأيقونة. حذف التطبيق لاحقًا قد لا يظهر هنا.' : 'Records show installation or first standalone use. Later uninstalls may not be detected.'}
        </>}
    </p>
  </div>;
}

const dates = ['en-GB', 'ar-EG-u-nu-latn'].map(locale =>
  new Intl.DateTimeFormat(locale, { timeZone: 'Africa/Cairo', dateStyle: 'long' }));

export function UserInstallation({ id, ar, report }: { id: string; ar: boolean; report: Report }) {
  const row = report.data?.records.get(id);
  if (!row) return <span className="mt-1 block text-xs font-medium text-neutral-400">
    {report.data ? (ar ? 'لم يُرصد تثبيت' : 'No install recorded') : report.failed ? (ar ? 'التثبيت غير معروف' : 'Install status unknown') : '…'}
  </span>;
  const time = row.installedAt ?? row.firstSeenAt;
  return <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-1 font-bold text-emerald-300">
      <Smartphone size={13}/>{ar ? 'مثبّت' : 'Installed'}
    </span>
    <span className="text-neutral-200">
      {row.installedAt == null && (ar ? 'أول رصد · ' : 'First seen · ')}
      {time == null ? (ar ? 'التاريخ غير متاح' : 'Date unavailable') : dates[Number(ar)].format(time)}
    </span>
  </div>;
}
