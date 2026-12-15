import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle, Loader2, XCircle } from 'lucide-react';
import { deletionMessage } from '../../lib/adDeletion';

export type DeletionState = {
  total: number;
  current?: { name: string; index: number };
  deleted: number;
  excluded: number;
  issues: { label: string; codes: string[]; skipped?: number }[];
};

export function AdDeletionDialog({ state, ar, showDiagnostics, close }: {state: DeletionState; ar: boolean; showDiagnostics: boolean; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const busy = state.current !== undefined;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => { if (!busy) done.current?.focus(); }, [busy]);
  const failed = state.total - state.deleted;
  const warning = state.deleted > 0 && state.issues.length > 0;
  const uncertain = state.issues.some(i => i.codes.some(c => ['NETWORK','TIMEOUT','INVALID_RESPONSE','AD_LIFECYCLE_UNAVAILABLE'].includes(c)));
  const Icon = busy ? Loader2 : warning || !state.total ? AlertTriangle : failed ? XCircle : CheckCircle;
  const color = busy || warning || !state.total ? 'text-amber-600 dark:text-amber-400' : failed ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400';
  const title = busy ? (ar ? 'جاري الحذف…' : 'Deleting…')
    : !state.total ? (ar ? 'لا توجد إعلانات مؤهلة للحذف الجماعي' : 'No ads eligible for bulk deletion')
    : warning ? (failed ? (ar ? 'تم حذف بعض الإعلانات' : 'Some ads were deleted') : (ar ? 'تم الحذف مع بقاء بعض الوسائط' : 'Deleted with some media remaining'))
    : failed ? (uncertain ? (ar ? 'تعذّر تأكيد الحذف' : 'Deletion not confirmed') : (ar ? 'فشل الحذف' : 'Deletion failed'))
    : (ar ? 'تم الحذف بنجاح' : 'Deletion successful');
  return createPortal(
    <dialog ref={dialog} aria-labelledby="ad-delete-title" dir={ar ? 'rtl' : 'ltr'}
      onCancel={event => {event.preventDefault(); if (!busy) close();}}
      className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-auto overscroll-contain rounded-3xl border border-neutral-200 bg-white p-5 text-center text-neutral-900 shadow-2xl backdrop:bg-black/70 dark:border-white/10 dark:bg-neutral-900 dark:text-white sm:p-7">
      <div aria-live="polite" aria-atomic="true" className="space-y-3">
        <Icon aria-hidden className={`mx-auto size-10 ${color} ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`} />
        <h2 id="ad-delete-title" className="text-xl font-bold">{title}</h2>
        {busy && <p className="break-words text-sm">{state.current?.name}</p>}
        {state.total > 1 && <p className="text-sm font-semibold">{busy
          ? (ar ? 'جاري معالجة الإعلان' : 'Processing ad') + ' ' + state.current?.index + ' / ' + state.total
          : (ar ? 'تم تأكيد حذف' : 'Confirmed deleted') + ' ' + state.deleted + ' / ' + state.total}</p>}
        {busy && <p className="text-sm">{ar ? 'انتظر لحد ما الخادم يؤكد النتيجة.' : 'Please wait for server confirmation.'}</p>}
      </div>
      {!busy && <>
        {!!state.excluded && <p className="mt-3 text-sm">{ar ? 'إعلانات مستبعدة من الحذف الجماعي' : 'Ads excluded from bulk deletion'} ({state.excluded})</p>}
        {showDiagnostics && state.issues.map(({label, codes, skipped}) => <div key={label} className="mt-4 rounded-xl bg-neutral-100 p-3 text-start text-sm leading-relaxed dark:bg-white/5">
          <bdi className="block break-all font-semibold">{label}</bdi>
          {skipped ? <p>{ar ? 'ملفات لم تُحذف' : 'Files not removed'} ({skipped})</p> : null}
          {codes.map(code => <div key={code} className="mt-2">
            <p>{deletionMessage(code, ar)}</p>
            <code dir="ltr" className="break-all text-xs text-neutral-600 dark:text-neutral-300">{code}</code>
          </div>)}
        </div>)}
        <button type="button" ref={done} onClick={close} className="mt-5 w-full rounded-xl bg-amber-400 py-3 font-bold text-neutral-950 hover:bg-amber-300">
          {ar ? 'إغلاق' : 'Close'}
        </button>
      </>}
    </dialog>, document.body);
}
