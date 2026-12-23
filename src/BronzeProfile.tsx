import { useState } from 'react';
import { BadgeCheck, ChevronDown, History, MessageSquare, ShieldCheck, UserRound, Settings, CreditCard } from 'lucide-react';
import { BronzeCard } from './EliteCards';

export function BronzeProfile({en}:{en:boolean}) {
  const t = (ar:string, english:string) => en ? english : ar;
  const [city, setCity] = useState('');
  const [interest, setInterest] = useState('');
  const percent = 60 + (city.trim()?20:0) + (interest.trim()?20:0);
  const field = 'mt-1 block w-full rounded-xl border border-white/25 bg-[#210912] px-3 py-2 text-base text-white';
  const sections = [
    [ShieldCheck,t('التوثيق وتقييم الثقة','Verification & trust'),t('الهوية موثقة في هذا النموذج. تقييم الإدارة ٤٫٨ من ٥، ومتوسط تقييم الأماكن ٤٫٦ من ٥.','Verified identity in this demo. Elite rating 4.8/5 · Venue rating 4.6/5.')],
    [History,t('سجل الزيارات','Visit history'),t('شرفة النيل · ٢٠ ديسمبر ٢٠٢٦ — دار القمر · ١٥ ديسمبر ٢٠٢٦','Nile Terrace · 20 Dec 2026 — Dar El Qamar · 15 Dec 2026')],
    [MessageSquare,t('الشكاوى والاعتراضات','Complaints & appeals'),t('لا توجد شكاوى أو اعتراضات.','No complaints or appeals.')],
    [CreditCard,t('الاشتراكات والترقيات','Subscriptions & upgrades'),t('البرونزية مجانية. الترقيات غير متاحة حاليًا.','Bronze is free. Upgrades are currently unavailable.')],
    [Settings,t('الإعدادات والخصوصية','Settings & privacy'),t('بيانات النموذج مؤقتة. لا تتم مشاركة أي بيانات مع الأماكن.','Demo entries are temporary and are never shared with venues.')]
  ] as const;
  return <section className="mx-auto my-6 max-w-4xl">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold text-[#ffda99]">{t('ملف عضويتي','My membership profile')}</h1>
      <span className="text-sm text-[#ebc9ba]">{t('معاينة فقط · بيانات غير حقيقية','Preview only · Sample data')}</span>
    </div>
    <div className="grid items-center gap-6 md:grid-cols-2">
      <BronzeCard en={en}/>
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-bold">{t('مريم عادل','Mariam Adel')}</h2>
          <span className="flex items-center gap-1 rounded-full bg-emerald-400/15 px-3 py-1 text-sm text-emerald-200"><BadgeCheck size={17}/>{t('عضوية نشطة','Active membership')}</span>
        </div>
        <p className="mt-2 text-[#f2c99b]">{t('برونزية مجانية · عضو منذ ١ ديسمبر ٢٠٢٦','Free Bronze · Member since 1 Dec 2026')}</p>
        <div className="mt-6 flex justify-between font-bold"><span>{t('اكتمال الملف الشخصي','Profile completion')}</span><bdi aria-live="polite">{percent}%</bdi></div>
        <div className="my-3 h-2 rounded-full bg-white/15"><div className="h-full rounded-full bg-gradient-to-r from-[#ce8051] to-[#ffe2ac]" style={{width:percent+'%'}}/></div>
        <details className="rounded-xl border border-[#eac08b]/40 p-3">
          <summary className="flex cursor-pointer items-center gap-2 font-bold text-[#ffda99]"><UserRound size={18}/>{t('استكمال بياناتي','Complete my profile')}<ChevronDown className="ms-auto" size={18}/></summary>
          <p className="my-3 text-sm">{t('جرّب كتابة بيانات وهمية وشوف النسبة بتتغير. مفيش حفظ.','Try sample entries to update the percentage. Nothing is saved.')}</p>
          <label>{t('المدينة','City')}<input autoComplete="off" className={field} value={city} onChange={e=>setCity(e.target.value)}/></label>
          <label className="mt-3 block">{t('الاهتمامات','Interests')}<input autoComplete="off" className={field} value={interest} onChange={e=>setInterest(e.target.value)}/></label>
        </details>
      </div>
    </div>
    <div className="mt-7 divide-y divide-white/10 rounded-2xl border border-white/15 bg-[#37101d] px-4">
      {sections.map(([Icon,title,body],i)=><details key={i} className="group">
        <summary className="flex cursor-pointer items-center gap-3 py-4 font-semibold"><Icon className="text-[#efca81]" size={20}/>{title}<ChevronDown size={18} className="ms-auto group-open:rotate-180"/></summary>
        <p className="pb-4 text-sm leading-7 text-[#efd8cf]">{body}</p>
      </details>)}
    </div>
    <a className="mt-5 inline-block text-sm text-[#efca81] underline" href={'/elite?lang='+(en?'en':'ar')+'#membership'}>{t('إنهاء التجربة وعرض صفحة التقديم','Exit demo and view membership options')}</a>
  </section>;
}
