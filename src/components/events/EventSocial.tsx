import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, Hand, Check, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { auth } from '../../lib/firebase';
import { DEFAULT_NEUTRAL_AVATAR } from '../../utils/avatars';
import type { Language } from '../../types';

const icons = { like: '👍', love: '❤️', fire: '🔥' };
type Reaction = keyof typeof icons;
const choices = Object.keys(icons) as Reaction[];
type Summary = Record<Reaction, number> & { reaction: Reaction | null; joined: boolean; interested: number };
type Person = { name: string; avatar: string };
type Panel = 'guest' | 'consent' | 'people' | 'counts';
type Props = { eventId: string; lang: Language };

export function EventSocial(props: Props) {
  const { user } = useApp();
  return <Controls key={JSON.stringify([props.eventId, user?.id])} {...props} uid={user?.id} />;
}

function Controls({ eventId, lang, uid }: Props & { uid?: string }) {
  const ar = lang === 'ar';
  const labels = ar ? { like: 'إعجاب', love: 'أحببته', fire: 'حماس' } : { like: 'Like', love: 'Love', fire: 'Fire' };
  const titles = ar
    ? { guest: 'يجب التسجيل', consent: 'تأكيد الاهتمام', people: 'المهتمون', counts: 'التفاعلات' }
    : { guest: 'Registration required', consent: 'Confirm interest', people: 'Interested people', counts: 'Reactions' };
  const [data, setData] = useState<Summary>();
  const [panel, setPanel] = useState<Panel>();
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const revision = useRef(0);
  const channel = 'cityeve-social:' + JSON.stringify([eventId, uid]);
  const consentKey = 'cityeve-interest-consent-v1:' + uid;

  async function request(action: string, value?: Reaction | boolean | null, after?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (uid) {
      const account = auth.currentUser;
      if (account?.uid !== uid) throw Error('Account changed');
      headers.Authorization = 'Bearer ' + await account.getIdToken();
    }
    const response = await fetch('/api/event-social', { method: 'POST', headers,
      body: JSON.stringify({ action, eventId, value, cursor: after }) });
    if (!response.ok) throw Error('Unavailable');
    return response.json();
  }

  async function load() {
    const current = ++revision.current;
    setError(false);
    try {
      const result = await request('summary');
      if (current === revision.current) setData(result);
    } catch { if (current === revision.current) setError(true); }
  }

  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void load();
      }
    }, { rootMargin: '150px' });
    observer.observe(row.current!);
    function receive(event: Event) {
      revision.current++;
      setData((event as CustomEvent<Summary>).detail);
      setError(false);
    }
    window.addEventListener(channel, receive);
    return () => {
      revision.current++;
      observer.disconnect();
      clearTimeout(timer.current);
      window.removeEventListener(channel, receive);
    };
  }, [channel]);

  useEffect(() => {
    if (!picker) return;
    function outside(e: PointerEvent) {
      if (!group.current?.contains(e.target as Node)) setPicker(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [picker]);

  function open(next: Panel) {
    setPicker(false);
    setPanel(next);
    dialog.current?.showModal();
  }

  async function save(action: 'react' | 'interest', value: Reaction | boolean | null) {
    setPicker(false);
    if (!uid) return open('guest');
    if (!data || busy) return;
    setBusy(true);
    setError(false);
    try {
      const detail = await request(action, value);
      window.dispatchEvent(new CustomEvent(channel, { detail }));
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
      const result = await request('people', undefined, after);
      setPeople(previous => after ? [...previous, ...result.people] : result.people);
      setCursor(result.cursor);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  const total = data ? data.like + data.love + data.fire : '…';
  const selected = data?.reaction;
  const disabled = busy || (!!uid && !data);
  const pill = 'flex items-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100';
  const button = 'flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 hover:bg-amber-500/15 disabled:opacity-60 cursor-pointer';
  const primary = 'block w-full rounded-xl bg-amber-400 px-4 py-3 text-center font-bold text-neutral-950 cursor-pointer';
  const warning = <p role="alert" className="text-xs text-red-600 dark:text-red-400">
    {ar ? 'تعذر إتمام الطلب.' : 'Request failed.'}{' '}
    <button className="underline" onClick={() => panel === 'people' ? list(cursor ?? undefined) : load()}>{ar ? 'إعادة التحميل' : 'Reload'}</button>
  </p>;

  return <div ref={row} dir={ar ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}
    className="flex w-full flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
    <div className={pill}>
      <div ref={group} className="relative flex items-center select-none"
        onMouseLeave={() => { if (matchMedia('(hover: hover)').matches) setPicker(false); }}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setPicker(false); } }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPicker(false); }}>
        <button className={button + (selected ? ' bg-amber-400/25' : '')} disabled={disabled}
          aria-label={selected ? (ar ? 'إلغاء التفاعل' : 'Remove reaction') : labels.like} aria-pressed={!!selected}
          onPointerEnter={e => { if (uid && e.pointerType === 'mouse') setPicker(true); }}
          onPointerDown={() => {
            held.current = false;
            timer.current = window.setTimeout(() => {
              held.current = true;
              if (uid) setPicker(true); else open('guest');
            }, 450);
          }}
          onContextMenu={e => e.preventDefault()}
          onPointerLeave={() => clearTimeout(timer.current)} onPointerUp={() => clearTimeout(timer.current)} onPointerCancel={() => clearTimeout(timer.current)}
          onClick={e => { if (!held.current || !e.detail) save('react', selected ? null : 'like'); held.current = false; }}>
          <motion.span key={selected} initial={false} animate={{ scale: selected ? [1, 1.25, 1] : 1 }}
            transition={{ duration: 0.22 }} className="text-lg">{icons[selected || 'like']}</motion.span>
        </button>
        <button className="h-10 w-6 cursor-pointer" disabled={disabled} aria-label={ar ? 'اختر تفاعلاً' : 'Choose reaction'} aria-expanded={picker}
          onClick={() => uid ? setPicker(!picker) : open('guest')}><ChevronDown size={16} /></button>
        {picker && <div className="absolute bottom-full start-0 z-30 pb-1">
          <div className={pill + ' shadow-lg'}>
            {choices.map(key => <button key={key} title={labels[key]} aria-label={labels[key]} aria-pressed={selected === key}
              disabled={disabled} className={button + ' text-xl transition-transform hover:scale-125 aria-pressed:bg-amber-400/20'}
              onClick={() => save('react', key === selected ? null : key)}>{icons[key]}</button>)}
          </div>
        </div>}
      </div>
      <button className={button + ' border-s border-neutral-300 dark:border-neutral-700'} title={titles.counts} onClick={() => open('counts')}>
        {data && total !== 0 && <span className="flex -space-x-1 rtl:space-x-reverse">{choices.filter(k => data[k]).map(k => <span key={k}>{icons[k]}</span>)}</span>}
        {total}
      </button>
    </div>
    <div className={pill}>
      <button className={button + ' aria-pressed:bg-amber-400 aria-pressed:text-neutral-950'} aria-pressed={!!data?.joined}
        disabled={disabled} onClick={interest}>
        {data?.joined ? <Check size={16} /> : <Hand size={16} />}{ar ? 'مهتم' : 'Interested'}
      </button>
      <button className={button + ' min-w-9 border-s border-neutral-300 dark:border-neutral-700'} title={titles.people}
        disabled={busy} onClick={() => list()}>{data?.interested ?? '…'}</button>
    </div>
    {error && !panel && warning}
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
      {panel === 'counts' && choices.map(k => <p className="flex justify-between" key={k}><span>{icons[k]} {labels[k]}</span>{data?.[k] ?? '…'}</p>)}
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
