import { useState } from 'react';
import { Award, Crown, LockKeyhole, Gem, ShieldCheck, Star, UserRound } from 'lucide-react';

const tiers = [
  { name: 'Bronze', ar: 'برونزية', icon: ShieldCheck, ink: '#421b0e', edge: '#ffe0bd', metal: '#ac5937, #ffd2a7 33%, #cf8559 59%, #af603f 78%, #f1b689' },
  { name: 'Silver', ar: 'فضية', icon: Award, ink: '#121923', edge: '#ffffff', metal: '#81858d, #e3e5e8 32%, #acafb7 53%, #898e97 78%, #d7d9dd' },
  { name: 'Gold', ar: 'ذهبية', icon: Star, ink: '#492806', edge: '#fff5b3', metal: '#c58926, #fff1ab 32%, #e9b747 59%, #c98e23 81%, #ffdf85' },
  { name: 'Diamond', ar: 'ماسية', icon: Gem, ink: '#f2fcff', edge: '#eaffff', metal: '#081d55, #1548aa 32%, #092568 54%, #1858bc 76%, #071849' },
  { name: 'Royal Elite', ar: 'النخبة الملكية', icon: Crown, ink: '#ffdf94', edge: '#c29a5e', metal: '#030303, #19191b 32%, #060606 59%, #010101 80%, #171719' },
] as const;

function Card({ tier, en, member=false }: { member?:boolean; tier: typeof tiers[number]; en: boolean }) {
  const { name, ar, icon: Icon, ink, edge, metal } = tier;
  const royal = name === 'Royal Elite';
  const label = name === 'Bronze' ? (en ? 'Free' : 'مجانية') : royal ? (en ? 'By invitation' : 'بدعوة خاصة') : (en ? 'Monthly' : 'اشتراك شهري');
  return <div dir="ltr" className="relative isolate mx-auto aspect-[1.78] w-full max-w-[410px] overflow-hidden rounded-[1.15rem] border text-left leading-none shadow-xl [container-type:inline-size]"
    style={{ color: ink, borderColor: edge, background: 'repeating-linear-gradient(0deg, transparent 0 2px, #ffffff0d 2px 3px), linear-gradient(123deg,'+metal+')', boxShadow: 'inset 0 1px 2px '+edge+', inset 0 -2px 4px #0004, 0 12px 25px #10000666' }}>
    <div aria-hidden="true" className="absolute inset-[3%] rounded-[.8rem] border border-current opacity-40"/>
    {royal && <svg aria-hidden="true" viewBox="0 0 400 225" className="absolute inset-0 w-full" fill="none">
      <path d="M156 -5 Q248 69 332 -5 M-8 166 Q34 227 196 236 M369 232 Q385 161 408 143" stroke="#c9162d" strokeWidth="4"/>
      <path d="M170 -5 Q250 54 320 -5 M-8 174 Q33 233 171 236 M376 232 Q392 166 408 153" stroke="#ffd77c" strokeWidth="1.6"/>
      <path d="M142 -5 Q246 84 345 -5 M-8 158 Q35 221 221 236 M362 232 Q378 157 408 133" stroke="#d6a354" strokeWidth=".9"/>
      <path d="M184 -5 Q252 39 307 -5 M-8 182 Q32 239 146 236 M383 232 Q399 171 408 163" stroke="#ed233c" strokeWidth="1.2"/>
    </svg>}
    {name === 'Diamond' && <svg aria-hidden="true" viewBox="0 0 400 225" className="absolute inset-0 w-full" fill="#8eeaff" stroke="#c1eeff" strokeWidth=".45">
      <path opacity=".22" d="M165 0 260 55 310 0ZM260 55 385 100 400 0ZM385 100 400 225 315 192ZM0 225 75 180 130 225Z"/>
      <path opacity=".1" d="M165 0 185 80 260 55ZM260 55 315 192 385 100ZM315 192 225 225 185 80ZM0 0 90 0 0 100Z"/>
      <path fill="white" d="M341 39l2 9 9 2-9 2-2 9-2-9-9-2 9-2ZM241 143l1 6 6 1-6 1-1 6-1-6-6-1 6-1Z"/>
    </svg>}
    <svg aria-hidden="true" viewBox="-100 -100 200 200" className="absolute -right-[11%] top-1/2 w-[70%] -translate-y-1/2" fill="none" stroke="currentColor">
      {Array.from({length:36},(_,i)=><ellipse key={i} rx="95" ry={royal?35:41} strokeWidth=".46" opacity={royal ? .36 : .26} transform={'rotate('+i*5+')'}/>)}
      <circle r="32" strokeWidth=".8"/><circle r="29" strokeWidth=".35"/>
    </svg>
    <div aria-label={member?undefined:en?'Member photo placeholder':'مكان صورة العضو'} className="absolute right-[11%] top-[52%] flex size-[27cqw] -translate-y-1/2 items-center justify-center overflow-hidden rounded-full border border-current bg-white/20">{member ? <DemoPortrait/> : <UserRound aria-hidden="true" strokeWidth={1.1} className="size-[20cqw]"/>}</div>
    <Icon fill={royal ? "#e5af4d" : "none"} aria-hidden="true" strokeWidth={1.35} className="absolute right-[7%] top-[10%] size-[7cqw]"/>
    <div className="absolute inset-x-[7%] inset-y-[13%] flex flex-col justify-between">
      <div className="flex items-center gap-[1.6cqw] font-serif text-[5.6cqw] font-semibold tracking-tight"><ShieldCheck className="size-[5.3cqw]"/>CityEve Elite</div>
      <div className="font-serif text-[6cqw] tracking-tight">{name}</div>
      <div dir={en?'ltr':'rtl'} className="w-[56%] text-[3cqw] font-semibold leading-tight"><span>{member?(en?'Mariam Adel':'مريم عادل'):en?'Sample Member':'عضو تجريبي'}</span><br/><span>{member?(en?'Joined: 1 Dec 2026':'تاريخ الانضمام: ١ ديسمبر ٢٠٢٦'):en?'Joined: 01 Jan 2027':'تاريخ الانضمام: ١ يناير ٢٠٢٧'}</span></div>
      <svg aria-label={en?'Illustrative barcode':'باركود توضيحي'} viewBox="0 0 112 22" className="h-[6cqw] w-[34cqw] rounded-sm bg-white" preserveAspectRatio="none"><path fill="#111" d="M6 2h2v18H6z M10 2h1v18h-1z M13 2h3v18h-3z M18 2h1v18h-1z M22 2h2v18h-2z M26 2h4v18h-4z M32 2h1v18h-1z M36 2h3v18h-3z M41 2h2v18h-2z M45 2h1v18h-1z M49 2h4v18h-4z M55 2h2v18h-2z M60 2h1v18h-1z M64 2h3v18h-3z M69 2h1v18h-1z M73 2h4v18h-4z M79 2h2v18h-2z M84 2h1v18h-1z M88 2h3v18h-3z M93 2h1v18h-1z M97 2h2v18h-2z M102 2h3v18h-3z"/></svg>
      <div className="flex items-end justify-between">
        <span className="font-mono text-[4.4cqw] tracking-[.13em]">1 000 001</span>
        <span dir={en?'ltr':'rtl'} className="rounded-full border border-current bg-black/5 px-[2.7cqw] py-[1.4cqw] text-[3.3cqw] font-bold">{en?label:ar+' · '+label}</span>
      </div>
    </div>
  </div>;
}

export function GoldSample({ en }: { en: boolean }) {
  return <Card tier={tiers[2]} en={en}/>;
}

export default function EliteCards({ en }: { en: boolean }) {
  const [open, setOpen] = useState(false);
  const t = (ar: string, english: string) => en ? english : ar;
  const field = 'mt-1 block min-w-0 w-full rounded-xl border border-white/30 bg-black/20 px-3 py-2 text-base text-white focus:border-[#ffda88]';
  return <div className="mx-auto max-w-4xl">
    <p className="mb-5 rounded-2xl border border-[#efca81]/35 bg-[#efca81]/5 px-4 py-3 text-center font-bold leading-7 text-[#ffda88]">
      {t('العضوية البرونزية المجانية هي الوحيدة المتاحة حاليًا للاختيار. باقي الفئات هتتاح تباعًا.',
        'Free Bronze membership is currently the only option you can select. Other tiers will follow.')}
    </p>
    <div className="grid items-start gap-6 md:grid-cols-2">
      {tiers.slice(0,4).map(tier=><div key={tier.name} className="mx-auto w-full min-w-0 max-w-[410px]">
        {tier.name === 'Bronze' ? <>
          <div className="group relative">
            <div className="motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]">
              <Card tier={tier} en={en}/>
            </div>
            <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}
              className="mt-4 min-h-12 w-full cursor-pointer rounded-xl bg-gradient-to-r from-[#efb477] via-[#ffe1a7] to-[#efb477] px-3 py-2 font-bold text-[#421b0e] shadow-[0_0_18px_#efb47745] after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4">
              {open ? t('إغلاق النموذج','Close form') : t('إنشاء عضوية مجانية','Create free membership')}
            </button>
          </div>
          {open && <section className="mt-3 rounded-2xl border border-[#efca81]/40 bg-[#37101d] p-4 text-start">
            <h3 className="font-bold text-[#ffda88]">{t('طلب العضوية البرونزية','Bronze membership application')}</h3>
            <p className="mb-3 text-sm leading-6 text-white/85">{t('نموذج للمعاينة فقط. التقديم لسه ما اتفتحش، والبيانات مش هتتحفظ أو تتبعت.','Preview only. Applications are not open yet. Entries are neither saved nor sent.')}</p>
            <label className="block text-sm">{t('الاسم بالكامل','Full name')}<input autoComplete="off" dir="auto" className={field}/></label>
            <label className="mt-3 block text-sm">{t('رقم الموبايل','Mobile number')}<input type="tel" autoComplete="off" dir="ltr" className={field}/></label>
            <button type="button" disabled className="mt-4 w-full rounded-xl bg-white/10 py-2 text-sm text-white/75">{t('إرسال الطلب قريبًا','Submission coming soon')}</button>
          </section>}
        </> : <>
          <Card tier={tier} en={en}/>
          <button type="button" disabled className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 text-white/75"><LockKeyhole size={16}/>{t('قريبًا','Coming soon')}</button>
        </>}
      </div>)}
    </div>
    <section className="mt-8 rounded-3xl border border-[#e9c47a]/40 bg-[radial-gradient(ellipse_at_top,#3a1016,#090809_75%)] px-3 py-6 text-center sm:p-8">
      <h3 dir="ltr" className="mb-5 flex items-center justify-center gap-3 font-serif text-2xl tracking-wider text-[#ffdf94]"><span className="h-px w-10 bg-current"/>{en ? "Royal Elite" : "النخبة الملكية"}<span className="h-px w-10 bg-current"/></h3>
      <Card tier={tiers[4]} en={en}/>
      <button type="button" disabled className="mx-auto mt-4 flex min-h-12 w-full max-w-[410px] items-center justify-center gap-2 rounded-xl border border-[#ffdf94]/35 text-[#ffdf94]"><Crown size={18}/>{t('بدعوة خاصة','By invitation only')}</button>
      <p className="mt-5 font-bold text-[#ffdf94]">{en?'An exclusive membership that money cannot buy':'عضوية استثنائية تُمنح ولا تُشترى'}</p>
      <p className="text-sm text-white/85">{en?'By private invitation from CityEve Elite only':'بدعوة خاصة من إدارة CityEve Elite فقط'}</p>
    </section>
  </div>;
}

export function DemoPortrait() {
  return <img src="/elite-identity.webp" alt="" className="absolute left-[-250%] top-0 w-[400%] max-w-none"/>;
}
export function BronzeCard({en}:{en:boolean}) {
  return <Card tier={tiers[0]} en={en} member/>;
}
