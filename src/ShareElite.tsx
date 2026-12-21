import { createContext, useContext, useState } from 'react';
import { Share2 } from 'lucide-react';
import {shareAction,shareMenu} from './lib/eliteVisit';

export const OwnerShare=createContext<string|null|undefined>(undefined);

export default function ShareElite({en}:{en:boolean}) {
  const referral=useContext(OwnerShare);
  const [result,setResult]=useState('');
  const [open,toggle]=useState(false);
  async function send(channel:string){
    setResult('');
    const action=shareAction(channel);
    const link=new URL(action.url);
    if(referral) link.searchParams.set('ref',referral);
    const url=link.href;
    try {
      if(channel==='share') await navigator.share({title:'CityEve Elite',url});
      else if(channel==='whatsapp'||channel==='facebook'){
        const base=channel==='whatsapp'?'https://wa.me/?text=':'https://www.facebook.com/sharer/sharer.php?u=';
        window.open(base+encodeURIComponent(url),'_blank','noopener,noreferrer');
      } else {
        await navigator.clipboard.writeText(url);
        setResult(en?'Link copied':'تم نسخ الرابط');
      }
      if(!referral) action.complete();
    } catch(error){if(!(error instanceof Error && error.name==='AbortError'))setResult(url);}
  }
  return <div className="relative max-w-full">
    <button aria-expanded={open} onClick={()=>{if(!open && !referral)shareMenu();toggle(!open);setResult('');}}
      className="inline-flex items-center gap-2 rounded-full border border-[#efca81]/70 px-4 py-2 text-sm text-white hover:bg-white/10">
      <Share2 size={16}/>{en?'Share CityEve Elite':'مشاركة CityEve Elite'}
    </button>
    {open && referral===null && <p role="status">{en?"Preparing link…":"جارٍ تجهيز الرابط…" }</p>}
    {open && <div className="mt-2 grid max-w-xs gap-1 rounded-xl border border-[#efca81]/40 bg-[#390f1d] p-3 text-start text-sm text-white">
      {Object.entries({whatsapp:'WhatsApp',facebook:'Facebook',instagram:en?'Copy for Instagram':'نسخ لإنستجرام',copy:en?'Copy link':'نسخ الرابط',...(typeof navigator.share==='function'?{share:en?'More apps':'تطبيقات أخرى'}:{})}).map(([key,label])=>
        <button disabled={referral===null} key={key} className="rounded-lg px-3 py-2 text-start hover:bg-white/10" onClick={()=>send(key)}>{label}</button>)}
      <p className="text-xs leading-5 text-white/80">{en?'For signed-in members, only the owner can see your name and referral counts.':'لو مسجّل، صاحب الموقع فقط يقدر يشوف اسمك وعدد الزيارات من رابطك.'}</p>
      <div role="status" className="select-all break-all text-[#efca81]">{result}</div>
    </div>}
  </div>;
}
