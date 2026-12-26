import React, { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

export const tiers = ['vip', 'standard', 'free'] as const;
type Tier = typeof tiers[number];
const config = () => doc(db, 'app_config', 'adCreation');

export function availableTypes(data: Record<string, unknown> = {}) {
  return tiers.filter(type => !(type in data) || data[type] === true);
}

export function useAdAvailability(existing = false) {
  const [types, setTypes] = useState<Tier[] | null>(null);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (existing) return;
    fail(false);
    setTypes(null);
    return onSnapshot(config(), { includeMetadataChanges: true }, snapshot => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites)
        setTypes(availableTypes(snapshot.data()));
    }, () => { setTypes(null); fail(true); });
  }, [existing, attempt]);
  return { types: existing ? [...tiers] : types, failed, retry: () => retry(n => n + 1) };
}

export function AdAvailability({ ar }: { ar: boolean }) {
  const { types, failed, retry } = useAdAvailability();
  const [saving, save] = useState(false);
  const [error, setError] = useState(false);
  async function toggle(type: Tier) {
    if (!types || saving) return;
    save(true);
    setError(false);
    try {
      await setDoc(config(), { [type]: !types.includes(type) }, { merge: true });
    } catch { setError(true); }
    finally { save(false); }
  }
  const labels = ar ? ['إعلان VIP', 'الإعلان المميز', 'الإعلان المجاني'] : ['VIP', 'Featured', 'Free'];
  return <section dir={ar ? 'rtl' : 'ltr'} className="my-5 text-neutral-900 dark:text-neutral-100">
    <h3 className="font-bold">{ar ? 'أنواع الإعلانات المتاحة عند إضافة إعلان جديد' : 'Available types for new ads'}</h3>
    <p className="text-sm my-2">{ar ? 'يُحفظ كل تغيير تلقائيًا دون التأثير على الإعلانات الحالية.' : 'Changes save automatically and apply only to new ads.'}</p>
    {failed ? <button type="button" onClick={retry}>{ar ? 'إعادة المحاولة' : 'Retry'}</button> :
      !types ? '…' : <div className="grid gap-2 sm:grid-cols-3">
        {tiers.map((type, i) => <button key={type} type="button" role="switch" aria-checked={types.includes(type)}
          disabled={saving} onClick={() => toggle(type)}
          className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-neutral-300 dark:border-neutral-700 p-3 text-start text-sm font-bold disabled:opacity-60">
          {labels[i]}
          <span dir="ltr" className={'flex w-11 shrink-0 rounded-full p-1 ' + (types.includes(type) ? 'justify-end bg-emerald-700' : 'justify-start bg-neutral-500')}>
            <span className="size-4 rounded-full bg-white" />
          </span>
        </button>)}
      </div>}
    <div role="status">{error ? (ar ? 'تعذّر الحفظ. حاول مجددًا.' : 'Save failed. Try again.') : saving ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ''}</div>
  </section>;
}
