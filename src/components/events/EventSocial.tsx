import { cachedCounts } from '../../lib/socialCounts';
import { createPortal } from 'react-dom';
import { publishSelection, subscribeSocial, whileVisible, type Summary } from '../../lib/liveSocial';
import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ThumbsUp, Heart, Flame, Hand, Check, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { eventSocialRequest } from '../../lib/eventSocialRequest';
import { auth } from '../../lib/firebase';
import { DEFAULT_NEUTRAL_AVATAR } from '../../utils/avatars';
import type { Language } from '../../types';

const icons = { like: ThumbsUp, love: Heart, fire: Flame };
const colors = {
  like: 'text-blue-600 dark:text-blue-400',
  love: 'text-red-600 dark:text-red-400',
  fire: 'text-orange-600 dark:text-orange-400',
};
type Reaction = keyof typeof icons;
const choices = Object.keys(icons) as Reaction[];

type Person = { name: string; avatar: string };
type Panel = 'guest' | 'consent' | 'people' | 'counts';
type Props = { card?: React.RefObject<HTMLElement | null>; shareTarget?: HTMLSpanElement | null; eventId: string; edition?: string; lang: Language };

export function EventSocial(props: Props) {
  const { user } = useApp();
  return <Controls key={JSON.stringify([props.eventId, props.edition, user?.id])} {...props} uid={user?.id} />;
}

function Controls({ card, shareTarget, eventId, edition, lang, uid }: Props & { uid?: string }) {
  const ar = lang === 'ar';
  const labels = ar ? { like: 'إعجاب', love: 'أحببته', fire: 'حماس' } : { like: 'Like', love: 'Love', fire: 'Fire' };
  const titles = ar
    ? { guest: 'يجب التسجيل', consent: 'تأكيد الاهتمام', people: 'المهتمون', counts: 'التفاعلات' }
    : { guest: 'Registration required', consent: 'Confirm interest', people: 'Interested people', counts: 'Reactions' };
  const [data, setData] = useState<Summary>();
  const [panel, setPanel] = useState<Panel>();
  const reduceMotion = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const channel = 'cityeve-social:' + JSON.stringify([eventId, edition, uid]);
  const consentKey = 'cityeve-interest-consent-v1:' + uid;

  useEffect(() => whileVisible(card?.current ?? row.current!, () =>
    subscribeSocial(channel, auth, uid, eventId, edition, summary => {
      setLoadError(!summary);
      if (summary) setData(summary);
    })
  ), [card, channel, eventId, edition, uid, retry]);

  function open(next: Panel) {
    setPanel(next);
    dialog.current?.showModal();
  }

  async function save(action: 'react' | 'interest', value: Reaction | boolean | null) {
    if (!uid) return open('guest');
    if (!data || busy) return;
    setBusy(true);
    setError(false);
    try {
      const detail = await eventSocialRequest(auth, uid, { action, eventId, edition, value });
      // Keep newer live totals if the write response arrives out of order.
      const latest = publishSelection(channel, data, detail);
      setData(latest);
      if (action === 'interest' && value) {
        try { localStorage.setItem(consentKey, 'yes'); } catch { /* Ask again when storage is disabled. */ }
      }
      dialog.current?.close();
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  function interest() {
    if (!uid) return open('guest');
    if (data?.joined) return save('interest', false);
    try { if (localStorage.getItem(consentKey) === 'yes') return save('interest', true); } catch {}
    open('consent');
  }

  async function list(after?: string) {
    if (!uid) return open('guest');
    if (!after) {
      setPeople([]);
      setCursor(null);
      open('people');
    }
    setBusy(true);
    setError(false);
    try {
      const result = await eventSocialRequest(auth, uid, { action: 'people', eventId, edition, cursor: after });
      setPeople(previous => after ? [...previous, ...result.people] : result.people);
      setCursor(result.cursor);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  const pending = error || loadError ? '—' : <span className="animate-pulse" role="status" aria-label={ar ? 'جارٍ التحميل' : 'Loading'}>…</span>;
  const counts = data ?? cachedCounts(eventId, edition);
  const total = counts ? counts.like + counts.love + counts.fire : pending;
  const selected = data?.reaction;
  const disabled = busy || (!!uid && !data);
  const pill = 'flex items-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100';
  const button = 'flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 hover:bg-amber-500/15 disabled:opacity-60 cursor-pointer';
  const countButton = 'flex h-10 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl border-s border-neutral-300 px-1 hover:bg-amber-500/15 dark:border-neutral-700 @[300px]:min-w-9';
  const primary = 'block w-full rounded-xl bg-amber-400 px-4 py-3 text-center font-bold text-neutral-950 cursor-pointer';
  const warning = <p role="alert" className="text-xs text-red-600 dark:text-red-400">
    {ar ? 'تعذر إتمام الطلب.' : 'Request failed.'}{' '}
    <button className="underline" onClick={() => {
      if (panel === 'people') return list(cursor ?? undefined);
      setError(false);
      setLoadError(false);
      setRetry(n => n + 1);
    }}>{ar ? 'إعادة التحميل' : 'Reload'}</button>
  </p>;

  return <div ref={row} dir={ar ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}
    className="@container flex w-full flex-wrap items-center justify-between gap-1 text-xs font-bold tabular-nums">
    {shareTarget && createPortal(
      <span className="pointer-events-none absolute -top-1.5 -end-1.5 min-w-4 rounded-full bg-amber-400 px-1 text-center text-[10px] font-bold leading-4 tabular-nums text-neutral-950 ring-2 ring-white dark:ring-neutral-950">
        <span className="sr-only">{ar ? 'مشاركة الإعلان، عدد الحسابات ' : 'Share event, accounts sharing '}</span>
        {counts?.shares ?? pending}
      </span>, shareTarget)}
    <div role="group" aria-label={titles.counts} className={pill + ' min-w-0 flex-1 max-w-fit'}>
      {choices.map(key => {
        const Icon = icons[key];
        const active = selected === key;
        const hasReactions = (counts?.[key] ?? 0) > 0;
        return <button key={key} type="button" title={labels[key]} aria-label={labels[key]} aria-pressed={active}
          disabled={disabled} onClick={() => save('react', active ? null : key)}
          className={'flex h-10 w-10 min-w-6 cursor-pointer items-center justify-center rounded-xl transition-colors disabled:opacity-60 ' +
            (hasReactions ? colors[key] : 'text-neutral-500 dark:text-neutral-400') +
            (active ? ' bg-current/10 dark:bg-current/20' : ' hover:bg-neutral-500/10')}>
          <motion.span initial={false} animate={{ scale: active && !reduceMotion ? [1, 1.22, 1] : 1 }}
            transition={{ duration: 0.22 }}>
            <Icon aria-hidden="true" size={20} fill={hasReactions ? 'currentColor' : 'none'} />
          </motion.span>
        </button>;
      })}
      <button type="button" className={countButton} title={titles.counts} aria-haspopup="dialog" onClick={() => open('counts')}>
        <span className="sr-only">{titles.counts} </span>{total}
      </button>
    </div>
    <div className={pill + ' shrink-0'}>
      <button type="button" className="flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl px-1 hover:bg-amber-500/15 aria-pressed:bg-amber-400 aria-pressed:text-neutral-950 disabled:opacity-60 @[300px]:px-2"
        aria-pressed={!!data?.joined} disabled={disabled} onClick={interest}>
        {data?.joined ? <Check size={16} /> : <Hand size={16} />}{ar ? 'مهتم' : 'Interested'}
      </button>
      <button type="button" className={countButton} title={titles.people} aria-haspopup="dialog"
        disabled={busy} onClick={() => list()}><span className="sr-only">{titles.people} </span>{counts?.interested ?? pending}</button>
    </div>
    {(error || loadError) && !panel && warning}
    <dialog ref={dialog} aria-label={panel && titles[panel]} onClose={() => { setPanel(undefined); setPeople([]); }}
      className="m-auto max-h-[80dvh] w-80 max-w-[92vw] space-y-4 overflow-auto rounded-2xl bg-white p-5 text-sm text-neutral-900 shadow-xl backdrop:bg-black/60 dark:bg-neutral-900 dark:text-white">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold">{panel && titles[panel]}</h3>
        <button aria-label={ar ? 'إغلاق' : 'Close'} className={button} onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      {panel === 'guest' && <>
        <p>{ar ? 'سجّل الدخول أو أنشئ حسابًا للاستمرار.' : 'Sign in or create an account to continue.'}</p>
        <a className={primary} href={'/register?returnEvent=' + encodeURIComponent(eventId)}>{ar ? 'تسجيل الدخول / إنشاء حساب' : 'Sign in / Register'}</a>
        <button className={button + ' w-full'} onClick={() => dialog.current?.close()}>{ar ? 'إلغاء' : 'Cancel'}</button>
      </>}
      {panel === 'consent' && <>
        <p className="leading-relaxed">{ar ? 'سيظهر اسمك وصورتك للمستخدمين المسجلين ضمن قائمة المهتمين بهذا الحدث. يمكنك إلغاء اهتمامك في أي وقت. هذا لا يؤكد الحجز أو الحضور.' : 'Signed-in members will see your name and photo in the interested list. You can remove your interest anytime. This does not confirm booking or attendance.'}</p>
        <button className={primary} disabled={busy} onClick={() => save('interest', true)}>{ar ? 'موافق، أنا مهتم' : 'Confirm interest'}</button>
      </>}
      {panel === 'counts' && choices.map(k => {
        const Icon = icons[k];
        return <p className="flex items-center justify-between" key={k}>
          <span className="flex items-center gap-2"><Icon size={18} className={colors[k]} fill="currentColor" />{labels[k]}</span>
          {counts?.[k] ?? pending}
        </p>;
      })}
      {panel === 'people' && <>
        {people.map((person, index) => <div className="flex items-center gap-3" key={index}>
          <img className="size-10 rounded-full object-cover" alt="" referrerPolicy="no-referrer" src={person.avatar || DEFAULT_NEUTRAL_AVATAR} />
          <bdi className="break-all">{person.name || (ar ? 'عضو' : 'Member')}</bdi>
        </div>)}
        {busy ? <p>{ar ? 'جارٍ التحميل…' : 'Loading…'}</p> : !error && !people.length && !cursor && <p>{ar ? 'لا يوجد مهتمون حتى الآن' : 'No interest yet'}</p>}
        {cursor && <button className={primary} disabled={busy} onClick={() => list(cursor)}>{ar ? 'عرض المزيد' : 'Show more'}</button>}
      </>}
      {error && panel && warning}
    </dialog>
  </div>;
}
