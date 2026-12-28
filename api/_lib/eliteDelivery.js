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
  const ref=root.collection('bronzeDevices').doc(key);
  if(data.remove){
    await root.firestore.runTransaction(async tx=>{
      if((await tx.get(ref)).data()?.uid===uid)tx.delete(ref);
    });
  }else await ref.set({uid,subscription,en:data.en===true});
  return true;
}
export async function deliver(root,service,uid,test=false){
  const {mailReady,pushKey}=deliverySettings();
  const path='/elite?view=bronze-application&lang=';
  const title=test?'CityEve Elite | تجربة التنبيهات':'CityEve Elite | موافقة مبدئية';
  const body=test?'دي رسالة تجريبية فقط. حالة طلبك لم تتغير.':'تمت الموافقة المبدئية على طلبك. استكمل بياناتك وراجع ميثاق العضوية.';
  async function email(){
    if(!mailReady)return 'setup';
    const user=await service.getUser(uid);
    if(!user.emailVerified||!user.email||user.disabled)return 'unverified';
    const base=env.VERCEL_ENV==='production'?'https://cityeve.online':'https://'+env.VERCEL_URL;
    const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(6000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:env.ELITE_EMAIL_FROM,to:[user.email],subject:title,
        text:body+'\n'+base+path+'ar\n\n'+(test?'Test only. Your status has not changed.':'Preliminary approval. Complete your details and review the charter.')+'\n'+base+path+'en'})});
    return r.ok && (await r.json()).id?'accepted':'failed';
  }
  async function push(){
    if(!pushKey)return 'setup';
    const devices=await root.collection('bronzeDevices').where('uid','==',uid).limit(5).get();
    if(devices.empty)return 'device';
    const results=await Promise.allSettled(devices.docs.map(doc=>{
      const {subscription,en}=doc.data(),lang=en?'en':'ar';
      return webPush.sendNotification(subscription,JSON.stringify({elite:true,lang,url:path+lang,
        title:'CityEve Elite',body:en?(test?'Test only. Your status has not changed.':'Preliminary approval. Complete your details and review the charter.'):body,
        tag:'cityeve-alert-elite-'+Date.now()}),{timeout:5000,vapidDetails:{subject:'mailto:support@cityeve.online',publicKey:pushKey,privateKey:env.VAPID_PRIVATE_KEY}});
    }));
    return results.some(x=>x.status==='fulfilled')?'accepted':'failed';
  }
  const [mail,notification]=await Promise.all([email().catch(()=>'failed'),push().catch(()=>'failed')]);
  return {mail,notification};
}
