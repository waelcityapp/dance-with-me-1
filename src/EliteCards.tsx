import { Award, Crown, Gem, ShieldCheck, Sparkles } from 'lucide-react';

const tiers = [
  { name: 'Bronze', ar: 'برونزية', icon: ShieldCheck, ink: '#421b0e', edge: '#ffe0bd', metal: '#ac5937, #ffd2a7 33%, #cf8559 59%, #af603f 78%, #f1b689' },
  { name: 'Silver', ar: 'فضية', icon: Award, ink: '#202e41', edge: '#ffffff', metal: '#929daa, #f9fcff 35%, #c3cdd8 59%, #8998aa 80%, #e7edf5' },
  { name: 'Gold', ar: 'ذهبية', icon: Crown, ink: '#492806', edge: '#fff5b3', metal: '#c58926, #fff1ab 32%, #e9b747 59%, #c98e23 81%, #ffdf85' },
  { name: 'Diamond', ar: 'ماسية', icon: Gem, ink: '#102d54', edge: '#eaffff', metal: '#79bfe2, #edffff 28%, #addbff 49%, #b9b5ef 68%, #7bbee5 84%, #cbffff' },
  { name: 'Black Elite', ar: 'بلاك إيليت', icon: Sparkles, ink: '#f6d38b', edge: '#c29a5e', metal: '#060608, #242329 32%, #0b0a0d 59%, #020204 80%, #201d20' },
] as const;

function Card({ tier, en }: { tier: typeof tiers[number]; en: boolean }) {
  const { name, ar, icon: Icon, ink, edge, metal } = tier;
  const black = name === 'Black Elite';
  const label = name === 'Bronze' ? (en ? 'Free' : 'مجانية') : black ? (en ? 'By invitation' : 'بدعوة خاصة') : (en ? 'Monthly' : 'اشتراك شهري');
  return <div dir="ltr" className="relative isolate mx-auto aspect-[1.78] w-full max-w-[410px] overflow-hidden rounded-[1.15rem] border text-left leading-none shadow-xl [container-type:inline-size]"
    style={{ color: ink, borderColor: edge, background: 'repeating-linear-gradient(0deg, transparent 0 2px, #ffffff0d 2px 3px), linear-gradient(123deg,'+metal+')', boxShadow: 'inset 0 1px 2px '+edge+', inset 0 -2px 4px #0004, 0 12px 25px #10000666' }}>
    <div aria-hidden="true" className="absolute inset-[3%] rounded-[.8rem] border border-current opacity-40"/>
    <svg aria-hidden="true" viewBox="-100 -100 200 200" className="absolute -right-[11%] top-1/2 w-[70%] -translate-y-1/2" fill="none" stroke="currentColor">
      {Array.from({length:36},(_,i)=><ellipse key={i} rx="95" ry={black?35:41} strokeWidth=".46" opacity={black ? .36 : .26} transform={'rotate('+i*5+')'}/>)}
      <circle r="32" strokeWidth=".8"/><circle r="29" strokeWidth=".35"/>
    </svg>
    <Icon aria-hidden="true" strokeWidth={1.35} className="absolute right-[17%] top-1/2 size-[14cqw] -translate-y-1/2"/>
    <div className="absolute inset-x-[7%] inset-y-[13%] flex flex-col justify-between">
      <div className="flex items-center gap-[1.6cqw] font-serif text-[5.6cqw] font-semibold tracking-tight"><ShieldCheck className="size-[5.3cqw]"/>CityEve Elite</div>
      <div className="font-serif text-[8.4cqw] tracking-tight">{name}</div>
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
  return <div className="mx-auto max-w-4xl">
    <p className="mb-5 text-sm text-[#ead6ce]">{en?'Sample cards · The number shown is for illustration only.':'بطاقات تجريبية · رقم العضوية المعروض للتوضيح فقط.'}</p>
    <div className="grid gap-6 md:grid-cols-2">
      {tiers.slice(0,4).map(tier=><Card key={tier.name} tier={tier} en={en}/>)}
    </div>
    <section className="mt-8 rounded-3xl border border-[#e9c47a]/40 bg-[radial-gradient(ellipse_at_top,#3b2b22,#0b090e_75%)] px-3 py-6 text-center sm:p-8">
      <h3 dir="ltr" className="mb-5 flex items-center justify-center gap-3 font-serif text-2xl tracking-wider text-[#f6d38b]"><span className="h-px w-10 bg-current"/>Black Elite<span className="h-px w-10 bg-current"/></h3>
      <Card tier={tiers[4]} en={en}/>
      <p className="mt-5 font-bold text-[#f6d38b]">{en?'By private invitation from CityEve Elite only':'بدعوة خاصة من إدارة CityEve Elite فقط'}</p>
      <p className="text-sm text-white/80">{en?'This membership is reserved for future invitations and cannot be purchased.':'عضوية مستقبلية لا يمكن شراؤها أو التقديم عليها مباشرة.'}</p>
    </section>
  </div>;
}
