import {eliteNotices} from '../../shared/eliteNotices.js';
import {createHash} from 'node:crypto';
import webPush from 'web-push';
import {validatedSubscription} from './handlers/push.js';

const env=process.env;
export function deliverySettings(){
  return {mailReady:!!(env.RESEND_API_KEY && env.ELITE_EMAIL_FROM),
    pushKey:env.PUSH_ENABLED==='true' && env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY||'' : ''};
}
export async function bindDevice(root,uid,data){
  const subscription=validatedSubscription(data?.subscription);
  if(!subscription || !deliverySettings().pushKey)return false;
  const key=createHash('sha256').update(subscription.endpoint).digest('hex');
  if(!data.remove && !/^[a-f0-9-]{36}$/.test(data.binding||''))return false;
  const ref=root.collection(data.admin===true?'bronzeAdminDevices':'bronzeDevices').doc(key);
  if(data.remove){
    await root.firestore.runTransaction(async tx=>{
      if((await tx.get(ref)).data()?.uid===uid){
        if(data.admin===true)tx.delete(ref);
        else tx.set(ref,{uid,disabled:true,updatedAt:Date.now()});
      }
    });
  }else await ref.set({uid,binding:data.binding,subscription,en:data.en===true,updatedAt:Date.now()});
  return true;
}
export async function deliver(root,service,uid,test=false,kind="",single=null,previous=null){
  const {mailReady,pushKey}=deliverySettings();
  const identity=kind==='identity',final=kind==='approved',admin=kind==='submitted'||kind==='adminTest';
  const path=admin?'/club?view=admin&stage=submitted&lang=':'/elite?view=bronze-application&lang=';
  const title=identity?'CityEve Elite | تم توثيق هويتك · Identity verified':final?'CityEve Elite | تم تفعيل عضويتك · Membership active':admin?'CityEve Elite | طلب للاعتماد النهائي':test?'CityEve Elite | تجربة التنبيهات':'CityEve Elite | موافقة مبدئية';
  const [body,english]=admin?(test?['تجربة تنبيهات الإدارة','Admin alert test']:['تم استكمال بيانات طلب عضوية برونزية. افتح الطلبات للاعتماد النهائي.','A Bronze application is ready for final review.']):eliteNotices[test?'test':kind];
  async function email(){
    if(previous?.mail==='accepted')return 'accepted';
    if(!mailReady)return 'setup';
    const user=await service.getUser(uid);
    if(!user.emailVerified||!user.email||user.disabled)return 'unverified';
    const base=env.VERCEL_ENV==='production'?'https://cityeve.online':'https://'+env.VERCEL_URL;
    const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(6000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:env.ELITE_EMAIL_FROM,to:[user.email],subject:title,
        text:body+'\n'+base+path+'ar\n\n'+english+'\n'+base+path+'en'})});
    return r.ok && (await r.json()).id?'accepted':'failed';
  }
  async function push(){
    if(!pushKey)return 'setup';
    const devices=single?{docs:[{data:()=>single}]}:await root.collection(admin?'bronzeAdminDevices':'bronzeDevices').where('uid','==',uid).get();
    if(!devices.docs.some(doc=>doc.data().binding))return 'device';
    const results=await Promise.allSettled(devices.docs.filter(doc=>doc.data().binding).sort((a,b)=>(b.data().updatedAt||0)-(a.data().updatedAt||0)).slice(0,5).map(async doc=>{
      const {subscription,en,binding}=doc.data(),lang=en?'en':'ar';
      if(!binding)throw Error('Rebind');
      try{return await webPush.sendNotification(validatedSubscription(subscription),JSON.stringify({elite:true,eliteAdmin:admin,eliteBinding:binding,lang,url:path+lang,
        title:'CityEve Elite',body:en?english:body,
        tag:'cityeve-alert-elite-'+Date.now()}),{timeout:5000,vapidDetails:{subject:'mailto:support@cityeve.online',publicKey:pushKey,privateKey:env.VAPID_PRIVATE_KEY}})}
      catch(err){
        if(!single&&!admin&&[404,410].includes(err.statusCode)){
          await root.firestore.runTransaction(async tx=>{
            if((await tx.get(doc.ref)).data()?.binding===binding)tx.set(doc.ref,{uid,disabled:true,updatedAt:Date.now()});
          }).catch(()=>{});
        }
        throw err;
      }
    }));
    return results.some(x=>x.status==='fulfilled')?'accepted':results.some(x=>[404,410].includes(x.reason?.statusCode))?'expired':results.some(x=>[401,403].includes(x.reason?.statusCode))?'key':'failed';
  }
  const [mail,notification]=await Promise.all([single||admin||(!test&&!['initial','approved','identity'].includes(kind))?'skip':email().catch(()=>'failed'),push().catch(()=>'failed')]);
  if(!test&&!admin&&notification!=='accepted')console.warn('Elite delivery',kind,notification,mail);
  return {mail,notification};
}
