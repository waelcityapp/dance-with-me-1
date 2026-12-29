import {createHash,randomUUID,randomInt} from 'node:crypto';
import {validate} from '../../shared/bronzeCharter.js';
import {bronzeFields} from '../../shared/bronzeFields.js';
import {withPhoto,validPhoto,sendPhoto,queue,retryPhotos} from './bronzePhotos.js';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const active=row=>row?.status==='approved'&&row.number&&row.expiresAt>Date.now();
const current=row=>({
  ar:row.completion?.ar||row.name,en:row.completion?.en||'',country:row.completion?.country||'',phone:row.phone,
  job:row.completion?.job||'',social:row.completion?.social||'',governorate:row.governorate||'',area:row.area||'',interests:row.interests||[]
});
const rev=row=>digest([current(row),row.photo?.public_id,row.change?.id,row.identityAt]);
const required=ok=>{if(!ok)throw Error('Stale')};
export function profile(row){
  const r=row.ratings;
  const ratings=r?.venues>=3?{venues:r.venues,count:r.count,scores:r.sums.map(n=>n/r.venues)}:null;
  return {...current(row),revision:rev(row),pending:!!row.change,ratings,lastDecision:row.lastDecision||null};
}
export async function handleProfile({req,res,db,root,members,actor,owner,enabled,identityState,identityKey,notices,notify}){
  const action=req.query.bronze,body=req.body||{};
  const own=['visits','profileSave','profileRequest'].includes(action);
  if(!own&&!owner)return res.status(403).end();
  if(action==='changes'){
    let q=members.where('changePending','==',true).orderBy('__name__');
    if(req.query.after)q=q.startAfter(req.query.after);
    const snap=await q.limit(31).get();
    return res.json({rows:snap.docs.slice(0,30).map(doc=>{
      const row=doc.data(),c=row.change;
      return {id:doc.id,number:row.number,before:current(row),after:c.fields,photo:!!row.photo,newPhoto:!!c.photo,
        verified:identityState(row)==='verified',at:c.at,revision:rev(row),request:c.id};
    }),next:snap.size>30?snap.docs[29].id:null});
  }
  const uid=own?actor.uid:body.id;
  if(req.method!=='POST'||typeof uid!=='string'||!uid||uid.includes('/'))return res.status(400).end();
  const ref=members.doc(uid);
  if(action==='changePhoto'){
    const c=(await ref.get()).data()?.change;
    if(!c?.photo||c.id!==body.request)return res.status(404).end();
    return sendPhoto(res,c.photo);
  }
  if(action==='ratingList'){
    let q=ref.collection('visitRatings').orderBy('__name__');
    if(req.query.after)q=q.startAfter(req.query.after);
    const snap=await q.limit(31).get();
    return res.json({rows:snap.docs.slice(0,30).map(d=>d.data()),next:snap.size>30?snap.docs[29].id:null});
  }
  try{
    if(action==='visits'||action==='deskVisits'){
      if(!own&&!owner)return res.status(403).end();
      if((!owner||uid!==actor.uid)&&!await enabled())return res.status(403).end();
      const list=ref.collection('checkins'),op=body.op||'list';
      const now=Date.now(),hour=3600000;
      if(op==='list'){
        // Publish closed reviews once, even if only one side responded.
        const due=await list.where('publishAt','<=',now).limit(10).get();
        for(const doc of due.docs)await db.runTransaction(async tx=>{
          const v=(await tx.get(doc.ref)).data();
          if(!v?.publishAt||v.publishAt>Date.now())return;
          const venue=v.code,visit=doc.id,scores=v.venueScores;
          const row=(await tx.get(ref)).data();
          if(scores){
            const record=ref.collection('visitRatings').doc(digest([venue,visit]));
            const place=ref.collection('ratingVenues').doc(digest(venue));
        const old=(await tx.get(place)).data()||{count:0,sums:[0,0,0,0]};
        const sums=scores.map((v,i)=>old.sums[i]+v);
        const totals=row.ratings||{venues:0,count:0,sums:[0,0,0,0]};
        // Replace this venue's contribution, so frequent visits cannot outweigh other venues.
        const combined=sums.map((v,i)=>totals.sums[i]+v/(old.count+1)-old.sums[i]/(old.count||1));
        tx.create(record,{venue,visit,scores,at:v.venueAt,by:v.reviewer});
        tx.set(place,{count:old.count+1,sums});
        const venues=totals.venues+(old.count?0:1),count=totals.count+1;
        tx.update(ref,{ratings:{venues,count,sums:combined}});

          }
          if(v.memberScores)tx.set(root.collection('venueReviews').doc(visit),{uid,venue,name:v.name,at:v.memberAt,scores:v.memberScores});
          tx.update(doc.ref,{publishAt:null});
        });
        let q=list.orderBy('at','desc');
        if(Number.isSafeInteger(body.before))q=q.startAfter(body.before);
        const snap=await q.limit(21).get();
        const row=(await ref.get()).data();
        required(row?.number);
        return res.json({now:Date.now(),ratings:!own&&row.ratings?.venues?{venues:row.ratings.venues,count:row.ratings.count,scores:row.ratings.sums.map(n=>n/row.ratings.venues)}:profile(row).ratings,more:snap.size>20,rows:snap.docs.slice(0,20).map(d=>{
          const v=d.data(),pending=!v.confirmed&&!v.closed&&v.until>Date.now();
          return {id:d.id,name:v.name,at:v.at,until:v.until,closed:v.closed,confirmed:v.confirmed,
            pin:own&&pending?v.pin:null,code:own?null:v.code,
            done:!!(own?v.memberScores:v.venueScores),
            review:!own&&v.end<=Date.now()?v.memberScores||null:null};
        })});
      }
      const start=op==='start'&&!own;
      required(start||/^[a-f0-9-]{36}$/.test(String(body.visit)));
      const doc=start?list.doc(randomUUID()):list.doc(body.visit);
      if(own&&op==='watch'){
        // Only observe the signed-in member's own check-in. Never send the PIN here.
        const state=await new Promise((resolve,reject)=>{
          let unsubscribe=()=>{};
          const finish=(value,error)=>{
            clearTimeout(timer);
            res.off('close',cancel);
            unsubscribe();
            if(error)reject(error);else resolve(value);
          };
          const cancel=()=>finish(null);
          const timer=setTimeout(cancel,24000);
          res.once('close',cancel);
          unsubscribe=doc.onSnapshot(snap=>{
            const v=snap.data();
            if(!v||v.confirmed||v.closed||v.until<=Date.now())
              finish({confirmed:v?.confirmed||null,closed:v?.closed||null,until:v?.until||0});
          },error=>finish(null,error));
        });
        if(res.destroyed)return;
        return res.json({state,now:Date.now()});
      }
      const result=await db.runTransaction(async tx=>{
        const row=(await tx.get(ref)).data();
        required(active(row));
        const at=Date.now();
        if(start){
          required(typeof body.code==='string'&&typeof body.name==='string');
          const code=body.code.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase(),name=body.name.trim();
          required(code&&code.length<=70&&name&&name.length<=80);
          const lock=ref.collection('visitLocks').doc(digest(code));
          const last=(await tx.get(lock)).data();
          if(last?.until>at||row.nextCheckin>at)return 'duplicate';
          const venueRef=root.collection('checkinVenues').doc(digest(code));
          const registered=(await tx.get(venueRef)).data();
          if(registered&&registered.name!==name)return 'name';
          if(!registered)tx.create(venueRef,{name,code});
          const until=at+15*60000;
          tx.create(doc,{at,until,name,code,pin:String(randomInt(100000,1000000)),attempts:0,by:actor.uid,confirmed:null,closed:null});
          tx.set(lock,{until});
          tx.update(ref,{nextCheckin:until,notices:notices(row,'checkin',at)});
          return 'sent';
        }
        const v=(await tx.get(doc)).data();
        required(v);
        if(op==='rate'){
          const scores=body.scores,key=own?'memberScores':'venueScores';
          required(v.confirmed&&at>=v.confirmed+2*hour&&at<v.end&&!v[key]);
          required(Array.isArray(scores)&&scores.length===(own?5:4)&&scores.every(x=>Number.isInteger(x)&&x>=1&&x<=5));
          tx.update(doc,{[key]:scores,publishAt:v.end,...(own?{memberAt:at}:{venueAt:at,reviewer:actor.uid})});
          return 'saved';
        }
        required(!v.closed&&!v.confirmed&&v.until>at);
        if(own&&op==='deny'){
          tx.update(doc,{closed:'denied',pin:null});
          return 'denied';
        }
        required(!own&&op==='confirm');
        if(body.pin!==v.pin){
          const locked=v.attempts>=4;
          tx.update(doc,{attempts:v.attempts+1,...(locked?{closed:'locked',pin:null}:{})});
          return locked?'locked':'wrong';
        }
        tx.update(doc,{confirmed:at,end:at+50*hour,pin:null,confirmedBy:actor.uid});
        tx.set(ref.collection('visitLocks').doc(digest(v.code)),{until:at+6*hour});
        return 'confirmed';
      });
      if(result==='sent')await notify(uid,'checkin').catch(()=>{});
      return res.json({result});
    }
    if(action==='changeReview'){
      const approve=body.approve,reason=typeof body.reason==='string'?body.reason.trim():'';
      if(typeof approve!=='boolean'||(!approve&&!reason)||reason.length>400)return res.status(400).end();
      const kind=approve?'changeApproved':'changeDeclined';
      const obsolete=await db.runTransaction(async tx=>{
        const row=(await tx.get(ref)).data(),c=row?.change;
        required(c&&c.id===body.request&&rev(row)===body.revision&&(!approve||active(row)));
        const now=Date.now();
        const patch={change:null,changePending:false,updatedAt:now,notices:notices(row,kind,now),
          lastDecision:{approve,at:now,reason:approve?'':reason}};
        if(approve){
          const {phone,...fields}=c.fields;
          if(phone!==row.phone)required(body.phoneChecked===true);
          patch.phone=phone;
          patch.completion={...row.completion,...fields};
          if(fields.ar!==current(row).ar)patch.name=fields.ar;
          if(c.photo)patch.photo=c.photo;
          if(identityState(row)==='verified'&&identityKey({...row,...patch})!==identityKey(row)){
            required(['keep','review'].includes(body.identity));
            const keep=body.identity==='keep';
            Object.assign(patch,{identityState:keep?'verified':'changed',identityVerified:keep,identityAt:now,identityKey:identityKey({...row,...patch})});
            tx.create(ref.collection('identityHistory').doc(),{state:patch.identityState,at:now,by:actor.uid,key:patch.identityKey});
          }
        }
        const discard=approve?(c.photo?row.photo:null):c.photo;
        queue(tx,root,discard?.public_id);
        tx.update(ref,patch);
        tx.create(ref.collection('changeHistory').doc(c.id),{at:now,by:actor.uid,approve,reason,phoneChecked:approve&&body.phoneChecked===true,requested:c.at});
        return discard?.public_id;
      });
      if(obsolete)await retryPhotos(root,obsolete).catch(()=>{});
      if(uid===actor.uid||await enabled().catch(()=>false))await notify(uid,kind).catch(()=>{});
      return res.json({ok:true});
    }
    if(!own)return res.status(400).end();
    if(!owner&&!await enabled())return res.status(403).end();
    const direct=action==='profileSave';
    const baseline=(await ref.get()).data();
    required(active(baseline)&&rev(baseline)===body.revision&&(direct||!baseline.change));
    const before=current(baseline),input=body.fields||{};
    const allowed=direct?['job','social','governorate','area','interests']:['ar','en','phone','country'];
    const fields=Object.fromEntries(allowed.map(k=>[k,input[k]]));
    const check=validate({...before,...fields});
    const basic=bronzeFields({...before,...fields,name:baseline.name,gender:baseline.gender,approxAge:String(baseline.approxAge||'')});
    const invalid=allowed.filter(k=>check.errors.includes(k)||basic.errors[k]);
    if(invalid.length)return res.status(400).json({errors:invalid});
    const clean=Object.fromEntries(allowed.map(k=>[k,check.fields[k]??basic[k]]));
    const upload=!direct&&!!body.photo;
    if(upload&&!validPhoto(body.photo))return res.status(400).end();
    if(!upload&&!allowed.some(k=>JSON.stringify(before[k])!==JSON.stringify(clean[k])))return res.status(400).json({stage:'UNCHANGED'});
    const save=(photo=null,job=null)=>db.runTransaction(async tx=>{
      if(!owner)required(await enabled(tx));
      const row=(await tx.get(ref)).data();
      required(active(row)&&rev(row)===body.revision&&(direct||!row.change));
      const now=Date.now();
      const patch=direct?{governorate:clean.governorate,area:clean.area,interests:clean.interests,
        completion:{...row.completion,job:clean.job,social:clean.social}}:
        {change:{fields:clean,photo,id:randomUUID(),at:now},changePending:true,lastDecision:null};
      tx.update(ref,{...patch,updatedAt:now});
      if(job)tx.delete(job);
      return profile({...row,...patch});
    });
    return res.json(upload?await withPhoto(root,body.photo,save):await save());
  }catch(e){
    if(e.message==='Stale')return res.status(409).end();
    if(e.stage)return res.status(503).json({stage:e.stage});
    throw e;
  }
}
