import {useState,useEffect} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {UserRound,BadgeCheck} from 'lucide-react';

type Pass={ar:string;en:string;joined:number;photo:boolean;key:string;identityState?:string;identityRevision?:string;identityVerified?:boolean};
function date(time:number,en:boolean){
  return new Date(time).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
}
// Code 128 standard alternating bar/space widths, symbols 0–106.
const widths='212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
function encodeNumber(value:string){
  const symbols=[105]; // Start C, two digits per symbol
  for(let i=0;i+1<value.length;i+=2)symbols.push(Number(value.slice(i,i+2)));
  if(value.length%2)symbols.push(100,16+Number(value.slice(-1))); // switch to B
  const check=symbols.reduce((sum,n,i)=>sum+n*(i||1),0)%103;
  let x=10,path='';
  for(const symbol of [...symbols,check,106]){
    [...widths[symbol]].forEach((w,i)=>{
      if(i%2===0)path+='M'+x+' 0h'+w+'v24h-'+w+'z';
      x+=Number(w);
    });
  }
  return {path,width:x+10};
}
function Barcode({number,en}:{number:number;en:boolean}){
  const {path,width}=encodeNumber(String(number));
  return <svg dir="ltr" role="img" aria-label={(en?'Membership barcode ':'باركود العضوية ')+number} className="block w-full rounded-sm bg-white" viewBox={'0 -2 '+width+' 28'} preserveAspectRatio="none" style={{height:'100%'}}>
    <path d={path} fill="#000" shapeRendering="crispEdges"/>
  </svg>;
}

function IdentityBadge({en}:{en:boolean}){
  return <span className="inline-flex items-center justify-center gap-1"><BadgeCheck className="size-[1.4em] fill-blue-600 text-white" aria-hidden/>{en?'Identity verified':'هوية موثّقة'}</span>
}
function Face({card,number,expires,en,photo}:{card:Pass;number:number;expires:number;en:boolean;photo:string}){
  const badge='absolute bottom-[6%] right-[4.5%] w-[43%] rounded-full py-[1.3cqw] text-center text-[3.05cqw] font-bold leading-tight shadow-sm';
  const ink='#421b0e',edge='#ffe0bd',metal='#ac5937, #ffd2a7 33%, #cf8559 59%, #af603f 78%, #f1b689';
  return <div dir="ltr" className="relative isolate mx-auto aspect-[1.78] w-full max-w-[410px] overflow-hidden rounded-[1.15rem] border text-left leading-none shadow-xl [container-type:inline-size]"
    style={{ color: ink, borderColor: edge, background: 'repeating-linear-gradient(0deg, transparent 0 2px, #ffffff0d 2px 3px), linear-gradient(123deg,'+metal+')', boxShadow: 'inset 0 1px 2px '+edge+', inset 0 -2px 4px #0004, 0 12px 25px #10000666' }}>
    <div aria-hidden="true" className="absolute inset-[3%] rounded-[.8rem] border border-current opacity-40"/>
    <svg aria-hidden="true" viewBox="-100 -100 200 200" className="absolute -right-[9%] top-[43%] w-[70%] -translate-y-1/2" fill="none" stroke="currentColor">
      {Array.from({length:36},(_,i)=><ellipse key={i} rx="95" ry={41} strokeWidth=".46" opacity={.26} transform={'rotate('+i*5+')'}/>)}
      <circle r="32" strokeWidth=".8"/><circle r="29" strokeWidth=".35"/>
    </svg>

    <div className="absolute right-[6%] top-[43%] flex size-[40cqw] -translate-y-1/2 items-center justify-center overflow-hidden rounded-full border-[.6cqw] border-[#ffe0bd] bg-white/20 shadow-[0_0_0_.35cqw_#75361b,0_1cqw_2cqw_#421b0e55]">
      {photo?<img className="size-full object-cover" alt={en?'Member':'صورة العضو'} src={photo}/>:<UserRound className="size-[20cqw]"/>}
    </div>
    <div className="absolute inset-y-[8%] left-[5.5%] flex w-[46%] flex-col items-center justify-between text-center">
      <strong className="font-serif text-[5.4cqw] tracking-tight">CityEve Elite</strong>
      <div className="text-[3.2cqw] font-semibold">{en?'Bronze · Free year':'برونزية · سنة مجانًا'}</div>
      <div className="w-full">
        {[card.ar,card.en].map((name,i)=><svg key={i} viewBox="0 0 200 25" className="block w-full" role="img" aria-label={name}>
          <text x="100" y="18" textAnchor="middle" direction={i?'ltr':'rtl'} fill="currentColor" fontWeight="bold" fontSize={Math.min(i?17:20,300/Math.max(1,name.length))}>{name}</text>
        </svg>)}
      </div>
      <div dir={en?'ltr':'rtl'} className="text-[3.2cqw] font-semibold leading-tight">
        {en?'Joined':'الانضمام'} · {date(card.joined,en)}<br/>{en?'Expires':'الانتهاء'} · {date(expires,en)}
      </div>
      <div className="h-[7cqw] w-full"><Barcode number={number} en={en}/></div>
      <span className="font-mono text-[4cqw] tracking-[.12em]">{String(number).replace(/(\d)(?=(\d{3})+$)/g,'$1 ')}</span>
    </div>
    {card.identityVerified?<span dir={en?'ltr':'rtl'} className={badge+' bg-blue-50 text-blue-950'}><IdentityBadge en={en}/></span>
      : ['pending','held'].includes(card.identityState||'')?<span className={badge+' bg-amber-100 text-amber-950'}>{en?'Under review':'التوثيق قيد المراجعة'}</span>
      : expires>Date.now()?<a className={badge+' bg-[#193a76] text-white hover:bg-blue-900 focus-visible:ring-2'} href={'/elite?view=bronze-application&identity=1&lang='+(en?'en':'ar')}>{en?'Get verified':'احصل على علامة التوثيق'}</a>:null}
  </div>;
}
export function BronzePass({card,number,expires,en,loadPhoto,compact=false}:{compact?:boolean;card:Pass;number:number;expires:number;en:boolean;loadPhoto:()=>Promise<Blob>}){
  const [code,toggle]=useState('');
  const [photo,set]=useState('');
  const [failed,fail]=useState(false);
  useEffect(()=>{
    let live=true,url='';
    if(card.photo)loadPhoto().then(blob=>{if(live){url=URL.createObjectURL(blob);set(url)}}).catch(()=>{if(live)fail(true)});
    return ()=>{live=false;if(url)URL.revokeObjectURL(url)};
  },[card]);
  if(compact)return <Face {...{card,number,expires,en,photo}}/>;
  const valid=expires>Date.now();
  return <section className="mx-auto max-w-[410px] space-y-3 text-center">
    <Face {...{card,number,expires,en,photo}}/>
    {!card.identityVerified&&['declined','changed','revoked'].includes(card.identityState||'')&&<p>{identityLabel(card.identityState,en)}</p>}
    {failed&&<p>{en?'Could not load photo':'تعذر تحميل الصورة'}</p>}
    <strong className={'block rounded-xl p-3 '+(valid?'bg-green-100 text-green-900':'bg-red-100 text-red-900')}>{valid?(en?'● Active membership':'● عضوية سارية'):(en?'Expired':'عضوية منتهية')}</strong>
    {valid&&<div className="grid grid-cols-2 gap-2">
      {[['qr',en?'Show QR':'عرض QR'],['bar',en?'Enlarge barcode':'تكبير الباركود']].map(([id,label])=>
        <button type="button" key={id} disabled={id==='qr'&&!card.key} aria-expanded={code===id} className="min-h-12 rounded-xl border border-[#ba8763] bg-white px-1 text-sm font-bold text-[#49152a] aria-expanded:bg-[#49152a] aria-expanded:text-white disabled:opacity-50 dark:bg-[#421625] dark:text-white dark:aria-expanded:bg-[#965433]" onClick={()=>toggle(code===id?'':id)}>{code!==id?label:id==='qr'?(en?'Hide QR':'إخفاء QR'):(en?'Shrink barcode':'تصغير الباركود')}</button>)}
    </div>}
    {valid&&code==='bar'&&<div className="rounded-xl bg-white p-2 text-stone-950"><div className="h-24"><Barcode number={number} en={en}/></div><bdi>{number}</bdi></div>}
    {card.key&&valid&&code==='qr'&&<div className="rounded-2xl bg-white p-4 text-stone-900">
      <QRCodeSVG className="mx-auto max-w-full" size={190} marginSize={4} value={location.origin+'/elite?view=verify&lang='+(en?'en':'ar')+'#'+number+'.'+card.key}/>
      <p>{en?'Scan to check membership status':'امسح الرمز للتحقق من سريان العضوية'}</p>
    </div>}
  </section>;
}
export function VerifyPass({en}:{en:boolean}){
  const [status,set]=useState('');
  const [verified,verify]=useState(false);
  useEffect(()=>{
    const [number,key]=location.hash.slice(1).split('.');
    const controller=new AbortController();
    fetch('/api/club?bronze=verify',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({number,key}),signal:controller.signal})
      .then(async r=>{if(!r.ok)throw Error();return r.json()})
      .then(x=>{verify(x.identityVerified===true);set((x.status==='approved'?(en?'Active membership':'عضوية سارية'):(en?'Expired membership':'عضوية منتهية'))+' · '+x.number+' · '+(en?'Expiry ':'تاريخ الانتهاء ')+date(x.expiresAt,en))})
      .catch(()=>{if(!controller.signal.aborted)set(en?'Unable to verify membership':'تعذر التحقق من العضوية')});
    return ()=>controller.abort();
  },[en]);
  return <main className="mx-auto my-12 max-w-md rounded-2xl bg-amber-50 p-8 text-center text-stone-900"><h1 className="text-2xl font-bold">CityEve Elite · Bronze</h1><p role="status" className="mt-5">{status||'…'}</p>{verified&&<div className="mt-4 text-blue-900"><IdentityBadge en={en}/></div>}</main>;
}

export function identityLabel(state:string|undefined,en:boolean){
  const labels:Record<string,string[]>={pending:['طلب التوثيق قيد المراجعة','Verification pending'],held:['المراجعة مؤجلة','Review deferred'],verified:['هوية موثّقة','Identity verified'],declined:['لم تتم الموافقة على طلب التوثيق','Verification declined'],revoked:['تم سحب التوثيق','Verification withdrawn'],changed:['تغيّرت بيانات الهوية. اطلب التوثيق من جديد.','Identity details changed. Please reapply.']};
  return (labels[state||'']||['غير موثّق','Unverified'])[en?1:0];
}
