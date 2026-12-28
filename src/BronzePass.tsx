import {useState,useEffect} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {UserRound} from 'lucide-react';

type Pass={ar:string;en:string;joined:number;photo:boolean;key:string};
function date(time:number,en:boolean){
  return new Date(time).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
}
function Face({card,number,expires,en,photo}:{card:Pass;number:number;expires:number;en:boolean;photo:string}){
  const ink='#421b0e',edge='#ffe0bd',metal='#ac5937, #ffd2a7 33%, #cf8559 59%, #af603f 78%, #f1b689';
  return <div dir="ltr" className="relative isolate mx-auto aspect-[1.78] w-full max-w-[410px] overflow-hidden rounded-[1.15rem] border text-left leading-none shadow-xl [container-type:inline-size]"
    style={{ color: ink, borderColor: edge, background: 'repeating-linear-gradient(0deg, transparent 0 2px, #ffffff0d 2px 3px), linear-gradient(123deg,'+metal+')', boxShadow: 'inset 0 1px 2px '+edge+', inset 0 -2px 4px #0004, 0 12px 25px #10000666' }}>
    <div aria-hidden="true" className="absolute inset-[3%] rounded-[.8rem] border border-current opacity-40"/>
    <svg aria-hidden="true" viewBox="-100 -100 200 200" className="absolute -right-[11%] top-1/2 w-[70%] -translate-y-1/2" fill="none" stroke="currentColor">
      {Array.from({length:36},(_,i)=><ellipse key={i} rx="95" ry={41} strokeWidth=".46" opacity={.26} transform={'rotate('+i*5+')'}/>)}
      <circle r="32" strokeWidth=".8"/><circle r="29" strokeWidth=".35"/>
    </svg>

    <div className="absolute right-[11%] top-[52%] flex size-[27cqw] -translate-y-1/2 items-center justify-center overflow-hidden rounded-full border border-current bg-white/20">
      {photo?<img className="size-full object-cover" alt={en?'Member':'صورة العضو'} src={photo}/>:<UserRound className="size-[20cqw]"/>}
    </div>
    <div className="absolute inset-y-[10%] left-[7%] flex w-[51%] flex-col justify-between">
      <strong className="font-serif text-[5.6cqw]">CityEve Elite</strong>
      <div className="font-serif text-[5cqw]">Bronze</div>
      {[card.ar,card.en].map((name,i)=><svg key={i} viewBox="0 0 200 23" className="w-full" role="img" aria-label={name}>
        <text x={i?0:199} y="17" direction={i?'ltr':'rtl'} fill="currentColor" fontWeight="bold" fontSize={Math.min(16,290/Math.max(1,name.length))}>{name}</text>
      </svg>)}
      <div dir={en?'ltr':'rtl'} className="text-[3.1cqw] font-semibold leading-snug">
        {en?'Joined':'الانضمام'} · {date(card.joined,en)}<br/>{en?'Expires':'الانتهاء'} · {date(expires,en)}
      </div>
      <span className="font-mono text-[4.5cqw] tracking-widest">{String(number).replace(/(\d)(?=(\d{3})+$)/g,'$1 ')}</span>
    </div>
    <span className="absolute bottom-[8%] right-[7%] rounded-full border border-current px-[2cqw] py-[1cqw] text-[3cqw]">{en?'Bronze · Free year':'برونزية · سنة مجانًا'}</span>
  </div>;
}
export function BronzePass({card,number,expires,en,loadPhoto,compact=false}:{compact?:boolean;card:Pass;number:number;expires:number;en:boolean;loadPhoto:()=>Promise<Blob>}){
  const [photo,set]=useState('');
  const [failed,fail]=useState(false);
  useEffect(()=>{
    let live=true,url='';
    if(card.photo)loadPhoto().then(blob=>{if(live){url=URL.createObjectURL(blob);set(url)}}).catch(()=>{if(live)fail(true)});
    return ()=>{live=false;if(url)URL.revokeObjectURL(url)};
  },[card]);
  if(compact)return <Face {...{card,number,expires,en,photo}}/>;
  const valid=expires>Date.now();
  return <section className="mx-auto mt-6 max-w-[410px] space-y-5 text-center">
    <Face {...{card,number,expires,en,photo}}/>
    {failed&&<p>{en?'Could not load photo':'تعذر تحميل الصورة'}</p>}
    <strong className={'block rounded-xl p-3 '+(valid?'bg-green-100 text-green-900':'bg-red-100 text-red-900')}>{valid?(en?'● Active membership':'● عضوية سارية'):(en?'Expired':'عضوية منتهية')}</strong>
    {card.key&&valid&&<div className="rounded-2xl bg-white p-4 text-stone-900">
      <QRCodeSVG className="mx-auto max-w-full" size={190} marginSize={4} value={location.origin+'/elite?view=verify&lang='+(en?'en':'ar')+'#'+number+'.'+card.key}/>
      <p>{en?'Scan to check membership status':'امسح الرمز للتحقق من سريان العضوية'}</p>
    </div>}
  </section>;
}
export function VerifyPass({en}:{en:boolean}){
  const [status,set]=useState('');
  useEffect(()=>{
    const [number,key]=location.hash.slice(1).split('.');
    const controller=new AbortController();
    fetch('/api/club?bronze=verify',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({number,key}),signal:controller.signal})
      .then(async r=>{if(!r.ok)throw Error();return r.json()})
      .then(x=>set((x.status==='approved'?(en?'Active membership':'عضوية سارية'):(en?'Expired membership':'عضوية منتهية'))+' · '+x.number+' · '+(en?'Expiry ':'تاريخ الانتهاء ')+date(x.expiresAt,en)))
      .catch(()=>{if(!controller.signal.aborted)set(en?'Unable to verify membership':'تعذر التحقق من العضوية')});
    return ()=>controller.abort();
  },[en]);
  return <main className="mx-auto my-12 max-w-md rounded-2xl bg-amber-50 p-8 text-center text-stone-900"><h1 className="text-2xl font-bold">CityEve Elite · Bronze</h1><p role="status" className="mt-5">{status||'…'}</p></main>;
}
