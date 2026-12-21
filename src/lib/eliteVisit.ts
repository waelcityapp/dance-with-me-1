import { auth } from './firebase';
import { guestId } from './clubClick';
import { onAuthStateChanged } from 'firebase/auth';

function source(params:URLSearchParams) {
  const tag=params.get('src');
  if(tag && ['cityeve','whatsapp','facebook','instagram','share','copy'].includes(tag)) return tag;
  const host=document.referrer ? new URL(document.referrer).hostname : '';
  for(const channel of ['whatsapp','facebook','instagram'])
    if(host===channel+'.com'||host.endsWith('.'+channel+'.com')) return channel;
  if(/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search.yahoo.com)$/.test(host)) return 'search';
  return 'direct';
}
let active:ReturnType<typeof visit>|undefined;
let section=-1;
function visit() {
  const user=auth.currentUser;
  const signed=user && !user.isAnonymous;
  const guest=signed?'':guestId();
  const params=new URLSearchParams(location.search);
  const ref=params.get('ref')||'';
  const data={id:crypto.randomUUID(),source:source(params),ref:/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ref)?ref:null,
    code:signed?crypto.randomUUID():null,shares:0,copies:0,sent:0,seconds:0,sections:0};
  let started=document.hidden?null:performance.now(), ms=0, last='';
  let timer:number;
  async function flush() {
    clearTimeout(timer);
    if(started!==null){ms+=performance.now()-started;started=performance.now();}
    data.seconds=Math.min(86400,Math.floor(ms/1000));
    const body=JSON.stringify(data);
    if(body===last || auth.currentUser!==user) return;
    last=body;
    try {
      const headers=new Headers({'Content-Type':'application/json','X-Club-Action':'visit'});
      if(signed) headers.set('Authorization','Bearer '+await user.getIdToken());
      else headers.set('X-Club-Guest',guest);
      if(auth.currentUser!==user)return;
      const result=await fetch('/api/club',{method:'POST',headers,body,keepalive:true});
      if(!result.ok)last='';
    } catch { last=''; }
  }
  function schedule(){clearTimeout(timer);timer=window.setTimeout(flush,1200);}
  function visible(){
    if(document.hidden){void flush();started=null;}
    else started=performance.now();
  }
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('pagehide',flush);
  if(section>=0)data.sections=1<<section;
  void flush();
  return {data,schedule,flush,stop(){
    clearTimeout(timer);
    document.removeEventListener('visibilitychange',visible);
    window.removeEventListener('pagehide',flush);
  }};
}
export function startVisit(){
  if(location.pathname!=='/elite' && location.pathname!=='/elite/')return;
  const stop=onAuthStateChanged(auth,()=>{active?.stop();active=visit();});
  return ()=>{stop();active?.stop();active=undefined;};
}
export function viewSection(index:number){
  section=index;
  if(active && index>=0 && !(active.data.sections & (1<<index))){
    active.data.sections|=1<<index;
    active.schedule();
  }
}
export function shareMenu(){if(active){active.data.shares++;active.schedule();}}
export function shareAction(channel:string){
  const current=active;
  const url=new URL('https://cityeve.online/elite');
  url.searchParams.set('src',channel);
  if(current?.data.code) url.searchParams.set('ref',current.data.code);
  return {url:url.href,complete(){
    if(!current || current!==active)return;
    current.data.sent++;
    if(channel==='copy'||channel==='instagram')current.data.copies++;
    void current.flush();
  }};
}
