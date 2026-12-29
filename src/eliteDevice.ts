import {auth} from './lib/firebase';

const cacheName='cityeve-elite-private';
const channel=(admin:boolean)=>admin?'/__elite_admin__':'/__elite_member__';
const pref=(uid:string,admin:boolean)=>'elite-device:'+uid+':'+channel(admin);
export function optedOut(uid:string,admin=false){
  try{return localStorage.getItem(pref(uid,admin))==='off'}catch{return true}
}
export async function accountChanged(uid:string){
  if(!('caches' in window))return;
  const cache=await caches.open(cacheName);
  for(const admin of [false,true]){
    const path=channel(admin);
    const old=await (await cache.match(path))?.json();
    if(old&&old.uid!==uid&&uid===(auth.currentUser?.uid||''))await cache.delete(path);
  }
}
export async function registered(uid:string,admin=false){
  if(!uid||optedOut(uid,admin)||!('Notification' in window)||Notification.permission!=='granted')return false;
  const reg=await navigator.serviceWorker.getRegistration();
  const sub=await reg?.pushManager.getSubscription();
  const old=await (await (await caches.open(cacheName)).match(channel(admin)))?.json();
  return !!sub&&old?.uid===uid&&old.endpoint===sub.endpoint;
}
const running=new Map<string,Promise<any>>();
export function alertIssue(){
  if(!('Notification' in window)||!navigator.serviceWorker||!('PushManager' in window)||!('caches' in window))return 'unsupported';
  return Notification.permission==='denied'?'denied':'';
}
export async function reportAlert(signal:string){
  const user=auth.currentUser;
  if(!user||!signal)return;
  const key='elite-hint:'+user.uid;
  try{
    const day=signal+':'+Math.floor(Date.now()/86400000);
    if(localStorage.getItem(key)===day)return;
    const token=await user.getIdToken();
    if(auth.currentUser!==user)return;
    const response=await fetch('/api/club?bronze=device',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({signal})});
    if(response.ok)localStorage.setItem(key,day);
  }catch{}
}
export function deviceAction(en:boolean,action:'auto'|'enable'|'disable'|'test',key='',admin=false):Promise<any>{
  const user=auth.currentUser;
  if(!user)return Promise.reject(Error('401'));
  const id=pref(user.uid,admin);
  const previous=running.get(id);
  if(previous)return action==='auto'&&key!=='member'?previous:previous.catch(()=>{}).then(()=>auth.currentUser===user?deviceAction(en,action,key,admin):Promise.reject(Error('401')));
  const task=sync().finally(()=>running.delete(id));running.set(id,task);return task;
  async function sync(){
    if(!user||!('Notification' in window)||!navigator.serviceWorker||!('PushManager' in window))throw Error('unsupported');
    const auto=action==='auto',remove=action==='disable',path=channel(admin);
    if(auto&&key!=='member'&&Date.now()-Number(sessionStorage.getItem(id+':skip')||0)<3600000)return;
    if(auto&&(optedOut(user.uid,admin)||Notification.permission!=='granted'))return;
    if(remove)localStorage.setItem(id,'off');
    if(!remove&&Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')throw Error('permission');
    const cache=await caches.open(cacheName);
    const old=await (await cache.match(path))?.json();
    if(remove&&old?.uid===user.uid)await cache.delete(path);
    let reg=await navigator.serviceWorker.getRegistration();
    if(!reg?.active){
      if(auto||remove)return;
      await navigator.serviceWorker.register('/sw.js');
      reg=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('timeout')),12000))]);
    }
    let subscription=await reg.pushManager.getSubscription();
    if(!subscription){
      if(remove||auto)return;
      if(!key)throw Error('setup');
      subscription=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))});
    }
    const endpoint=subscription.endpoint;
    const same=old?.uid===user.uid&&old.endpoint===endpoint;
    if(auto&&same&&old.en===en&&Date.now()-old.at<86400000)return;
    const binding=same?old.binding:crypto.randomUUID();
    if(auth.currentUser!==user)throw Error('401');
    const token=await user.getIdToken();
    if(auth.currentUser!==user)throw Error('401');
    const res=await fetch('/api/club?bronze=device',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({subscription,binding,en,remove,admin,test:action==='test'})});
    if(auto&&res.status===403){sessionStorage.setItem(id+':skip',String(Date.now()));return}
    if(!res.ok)throw Error(String(res.status));
    if(auth.currentUser!==user)throw Error('401');
    if(!remove){
      await cache.put(path,new Response(JSON.stringify({uid:user.uid,binding,endpoint,en,at:Date.now()})));
      localStorage.removeItem(id);
      localStorage.removeItem('elite-hint:'+user.uid);
    }
    return res.json();
  }
}
