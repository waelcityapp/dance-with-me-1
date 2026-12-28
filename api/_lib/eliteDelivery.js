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
  }else await ref.set({uid,subscription,en:data.en===true,updatedAt:Date.now()});
  return true;
}
export async function deliver(root,service,uid,test=false,kind="",single=null){
  const {mailReady,pushKey}=deliverySettings();
  const identity=kind==='identity',final=kind==='approved',admin=kind==='submitted';
  const path=admin?'/club?view=admin&stage=submitted&lang=':'/elite?view=bronze-application&lang=';
  const title=identity?'CityEve Elite | تم توثيق هويتك · Identity verified':final?'CityEve Elite | تم تفعيل عضويتك · Membership active':admin?'CityEve Elite | طلب للاعتماد النهائي':test?'CityEve Elite | تجربة التنبيهات':'CityEve Elite | موافقة مبدئية';
  const english=identity?'Your identity has been verified. Open your card to see your badge.':final?'Congratulations! Your Bronze membership is active. Open your card.':admin?'A Bronze application is ready for final review.':test?'Test only. Your status has not changed.':'Preliminary approval. Complete your details and review the charter.';
  const body=identity?'تم توثيق هويتك بنجاح. افتح بطاقتك لمشاهدة علامة التوثيق.':final?'مبروك! تم تفعيل عضويتك البرونزية في CityEve Elite. اضغط لعرض بطاقة عضويتك الشخصية.':admin?'تم استكمال بيانات طلب عضوية برونزية. افتح الطلبات للاعتماد النهائي.':test?'دي رسالة تجريبية فقط. حالة طلبك لم تتغير.':'تمت الموافقة المبدئية على طلبك. استكمل بياناتك وراجع ميثاق العضوية.';
  async function email(){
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
    const devices=single?{docs:[{data:()=>single}]}:await root.collection('bronzeDevices').where('uid','==',uid).get();
    if(devices.empty)return 'device';
    const results=await Promise.allSettled(devices.docs.slice().sort((a,b)=>(b.data().updatedAt||0)-(a.data().updatedAt||0)).slice(0,5).map(doc=>{
      const {subscription,en}=doc.data(),lang=en?'en':'ar';
      return webPush.sendNotification(validatedSubscription(subscription),JSON.stringify({elite:true,lang,url:path+lang,
        title:'CityEve Elite',body:en?english:body,
        tag:'cityeve-alert-elite-'+Date.now()}),{timeout:5000,vapidDetails:{subject:'mailto:support@cityeve.online',publicKey:pushKey,privateKey:env.VAPID_PRIVATE_KEY}});
    }));
    return results.some(x=>x.status==='fulfilled')?'accepted':results.some(x=>[404,410].includes(x.reason?.statusCode))?'expired':results.some(x=>[401,403].includes(x.reason?.statusCode))?'key':'failed';
  }
  const [mail,notification]=await Promise.all([single||admin?"skip":email().catch(()=>'failed'),push().catch(()=>'failed')]);
  return {mail,notification};
}
