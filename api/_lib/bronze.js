import {profile,handleProfile} from './memberProfile.js';
import {generalDeviceStates} from './handlers/push.js';
const bronzeDeadline = Date.parse('2026-12-30T21:00:00Z');
function eligibleBronze(row, now) {
  if (!row) return now < bronzeDeadline;
  return Number.isSafeInteger(row.createdAt) && row.createdAt > 0 && row.createdAt < bronzeDeadline;
}
function notices(row,kind,at=Date.now()){
  return [{kind,at},...(row?.notices||[])].slice(0,20);
}
import {createHash as identityHash} from 'node:crypto';
import {randomUUID} from 'node:crypto';
import {clubOwnerEmail} from './clubClicks.js';
import {deliverySettings,bindDevice,deliver} from './eliteDelivery.js';
import {validate,version,terms} from '../../shared/bronzeCharter.js';
import { validPhoto, withPhoto, queue, retryPhotos, sendPhoto } from './bronzePhotos.js';
import { bronzeFields, age } from '../../shared/bronzeFields.js';
const firstNumber = 11009995;

function complete(row){
  return !!(row.photo?.public_id && row.gender && (row.approxAge||row.birth) && row.area && row.governorate && row.name && row.phone);
}
function identityKey(row){
  return identityHash('sha256').update(JSON.stringify([row.name,row.completion?.ar,row.completion?.en,row.photo?.public_id,row.photo?.version])).digest('hex');
}
function identityState(row){
  if(!row.identityState)return 'none';
  if(row.identityState==='verified' && (!row.photo?.public_id || row.identityKey!==identityKey(row)))return 'changed';
  return row.identityState;
}
function identityRevision(row){
  return [row.identityAt||0,identityState(row),identityKey(row)].join(':');
}
function revision(row){
  return row ? String(row.updatedAt || row.createdAt)+':'+(row.photo?.public_id.split('/').pop()||'') : '';
}
function applicantStatus(row){
  if(row?.status!=='pending')return publicStatus(row);
  const {name,phone,gender,governorate,area,interests,createdAt,updatedAt}=row;
  return {status:'pending',createdAt,updatedAt,revision:revision(row),incomplete:!complete(row),hasPhoto:!!row.photo?.public_id,
    fields:{name,phone,gender,governorate,area,interests:interests||[],approxAge:String(row.approxAge || (row.birth?age(row.birth):''))}};
}

function publicStatus(row) {
  if (!row) return { status: 'new' };
  const { status, number, expiresAt } = row;
  return { status: expiresAt && expiresAt <= Date.now() ? 'expired' : status, number, expiresAt };
}

export async function bronze(req, res, db, actor, owner, service) {
  const action = req.query.bronze;
  const production = process.env.VERCEL_ENV === 'production';
  const root = db.collection('eliteMemberships').doc(production ? 'production' : 'preview');
  const testing=['testStart','testInitial','testFinish','testInbox'].includes(action);
  if(testing && (!owner || !actor?.uid))return res.status(403).end();
  const members = root.collection(testing?'bronzeTests':'members');
  if(action==='verify' && req.method==='POST'){
    const {number,key}=req.body||{};
    if(!/^\d{8,15}$/.test(String(number))||typeof key!=='string'||key.length!==36)return res.status(400).end();
    const link=(await root.collection('numbers').doc(String(number)).get()).data();
    if(!link||link.key!==key)return res.status(404).end();
    const card=(await members.doc(link.uid).get()).data();
    if(card?.status!=='approved'||card.number!==Number(number))return res.status(404).end();
    return res.json({...publicStatus(card),identityVerified:identityState(card)==='verified'});
  }
  if(!actor)return res.status(403).end();
  const self = members.doc(actor.uid);
  const enabled=async tx=>(await (tx?tx.get(root):root.get())).data()?.publicCompletion===true;
  if(['profileSave','profileRequest','changes','changeReview','changePhoto','ratingList','visits','deskVisits'].includes(action)){
    return handleProfile({req,res,db,root,members,actor,owner,enabled,identityState,identityKey,notices,
      notify:(uid,kind)=>deliver(root,service,uid,false,kind)});
  }
  if(action==='identityRequest' && req.method==='POST'){
    const ok=await db.runTransaction(async tx=>{
      if(!owner&&!await enabled(tx))return false;
      const row=(await tx.get(self)).data();
      if(!row||!row.number||!(row.expiresAt>Date.now())||publicStatus(row).status!=='approved'||!row.photo?.public_id||!row.completion?.ar||!row.completion?.en||
        !['none','declined','revoked','changed'].includes(identityState(row))||req.body?.revision!==identityRevision(row))return false;
      const now=Date.now();
      tx.update(self,{notices:notices(row,'identityRequest'),identityState:'pending',identityVerified:false,identityRequested:now,identityAt:now,identityReason:''});
      tx.create(self.collection('identityHistory').doc(),{state:'pending',at:now,by:actor.uid});
      return true;
    });
    return ok?res.json({ok:true}):res.status(409).end();
  }
  if(action==='device' && req.method==='POST'){
    if(!owner && !await enabled())return res.status(403).end();
    const admin=req.body?.admin===true;
    if(admin&&!owner)return res.status(403).end();
    if(!owner&&!(await self.get()).exists)return res.status(403).end();
    if(!admin && ['denied','unsupported','later','failed'].includes(req.body?.signal)){
      await self.update({alertHint:{state:req.body.signal,at:Date.now()}});
      return res.json({ok:true});
    }
    if(!await bindDevice(root,actor.uid,req.body))return res.status(400).end();
    if(req.body.test===true&&!req.body.remove){
      const lock=root.collection('eliteTestLimits').doc(actor.uid);
      const allowed=await db.runTransaction(async tx=>{
        const now=Date.now();
        if(now-((await tx.get(lock)).data()?.at||0)<30000)return false;
        const row=admin?null:(await tx.get(self)).data();
        if(row)tx.update(self,{notices:notices(row,'test',now)});
        tx.set(lock,{at:now});return true;
      });
      if(!allowed)return res.status(429).end();
      const delivery=await deliver(root,service,actor.uid,true,admin?'adminTest':'test',{subscription:req.body.subscription,en:req.body.en===true,binding:req.body.binding});
      return res.json({ok:true,delivery});
    }
    return res.json({ok:true});
  }
  if(owner && req.method==='POST' && action==='mode' && typeof req.body?.active==='boolean'){
    await root.set({publicCompletion:req.body.active},{merge:true});
    return res.json({active:req.body.active});
  }
  if(owner && req.method==='POST' && action==='testDelivery'){
    const allowed=await db.runTransaction(async tx=>{
      if(Date.now()-((await tx.get(root)).data()?.lastDeliveryTest||0)<30000)return false;
      tx.set(root,{lastDeliveryTest:Date.now()},{merge:true});
      return true;
    });
    if(!allowed)return res.status(429).end();
    return res.json(await deliver(root,service,actor.uid,true));
  }
  if(action==='myPhoto' && req.method==='POST'){
    const row=(await self.get()).data();
    if(row?.status!=='approved'||(!owner&&!await enabled()))return res.status(403).end();
    return sendPhoto(res,row.photo);
  }
  if (action === 'status') {
    const active=owner || await enabled();
    const reminder=req.query.reminder==='1';
    if(reminder&&!active)return res.json({active:false});
    const row=(await self.get()).data();
    const status=applicantStatus(row);
    if(reminder)return res.json({active:true,status:status.status,
      canFinish:row?.tier==='bronze'&&['initial','incomplete'].includes(row.status),
      pushKey:deliverySettings().pushKey});
    if(active && row?.status==='approved' && row.tier==='bronze' && row.number){
      status.profile=profile(row);
      status.card={identityState:identityState(row),identityRevision:identityRevision(row),identityVerified:identityState(row)==='verified',ar:row.completion?.ar||row.name,en:row.completion?.en||'',joined:row.reviewedAt,photo:!!row.photo?.public_id,key:row.cardKey||''};
    }
    if(active){
      status.pushKey=deliverySettings().pushKey;
      status.notices=row?.notices||[];
      status.pilotOwner=owner;
    }
    if(active && row?.tier==='bronze' && ['initial','incomplete'].includes(row.status)) {
      return res.json({...status,canFinish:true,revision:revision(row),name:row.name});
    }
    return res.json(status);
  }
  if(testing){
    if(req.method!==(action==='testInbox'?'GET':'POST'))return res.status(405).end();
    if(action==='testInbox'){
      const inbox=await members.where('status','==','submitted').orderBy('__name__').get();
      const row=inbox.docs.find(doc=>doc.id===actor.uid)?.data();
      const c=row?.completion;
      if(!row?.test || c?.acceptedBy!==actor.uid || !c.correct || !c.accept || c.version!==version)return res.status(404).end();
      return res.json({runId:row.runId,status:row.status,acceptedAt:c.acceptedAt});
    }
    if(!await enabled())return res.status(409).json({stage:'completionDisabled'});
    if(action==='testStart'){
      const runId=randomUUID();
      await self.set({test:true,runId,tier:'bronze',status:'pending',createdAt:Date.now(),
        name:'عضو تجريبي',gender:'male',approxAge:30,area:'Test',governorate:'Test',
        phone:'00000000000',photo:{public_id:'test/'+runId}});
      return res.json({runId,status:'pending'});
    }
    if(action==='testInitial'){
      const result=await db.runTransaction(async tx=>{
        const row=(await tx.get(self)).data();
        if(!row?.test || row.runId!==req.body?.runId || row.status!=='pending' || !complete(row))return null;
        const patch={status:'initial',updatedAt:Date.now()};
        tx.update(self,patch);
        return {...patch,name:row.name,revision:revision({...row,...patch}),runId:row.runId};
      });
      return result?res.json(result):res.status(409).end();
    }
  }
  if(action==='finish'||action==='testFinish'){
    if(req.method!=='POST')return res.status(403).end();
    const data=req.body;
    const {fields,errors}=validate(data);
    if(errors.length || data?.correct!==true || data.accept!==true || data.version!==version)
      return res.status(400).end();
    const saved=await db.runTransaction(async tx=>{
      if((testing||!owner) && !await enabled(tx))return false;
      const row=(await tx.get(self)).data();
      if(testing && (!row?.test || row.runId!==data.runId))return false;
      if(row?.tier!=='bronze' || !['initial','incomplete'].includes(row.status) ||
         !complete(row) || data.revision!==revision(row) || row.completion)return false;
      const now=Date.now();
      const completion={...fields,correct:true,accept:true,version,acceptedAt:now,acceptedBy:actor.uid};
      tx.update(self,{notices:notices(row,'submitted'),completion,status:'submitted',updatedAt:now});
      if(!testing)tx.create(self.collection('charterHistory').doc(),{...completion,terms:terms.map(([ar,en])=>({ar,en}))});
      return true;
    });
    if(!saved)return res.status(409).end();
    if(testing)return res.json({status:'submitted'});
    const delivery=await service.getUserByEmail(clubOwnerEmail()).then(user=>
      user.emailVerified&&!user.disabled?deliver(root,service,user.uid,false,'submitted'):null).catch(()=>null);
    return res.json({status:'submitted',...(owner?{delivery}:{})});
  }
  if (action === 'apply' && req.method === 'POST') {
    const {errors,...fields}=bronzeFields(req.body);
    const prior=(await self.get()).data();
    if(!eligibleBronze(prior,Date.now()))return res.status(410).json({stage:"BRONZE_CLOSED"});
    const same=row=>!row ? !req.body?.revision : row.status==='pending' && revision(row)===req.body?.revision;
    if(!same(prior))return res.status(409).end();
    const replace=!!req.body?.photo;
    if((replace || !prior?.photo?.public_id) && !validPhoto(req.body?.photo))errors.photo='photo';
    if(Object.keys(errors).length)return res.status(400).json({errors});
    const save=(photo,job)=>db.runTransaction(async tx=>{
      const current=(await tx.get(self)).data();
      if(!same(current))throw Error('Stale');
      const now=Date.now();
      if(!eligibleBronze(current,now))throw Error("BronzeClosed");
      const row={...fields,notices:notices(current,'pending'),photo,status:'pending',createdAt:current?.createdAt??now,tier:'bronze'};
      if(current){
        row.updatedAt=Math.max(now,(current.updatedAt||current.createdAt||0)+1);
        if(job)queue(tx,root,current.photo?.public_id);
        tx.update(self,row);
      }else tx.create(self,row);
      if(job)tx.delete(job);
      return {...applicantStatus(row),submitted:true};
    });
    try {
      const result=replace ? await withPhoto(root,req.body.photo,save) : await save(prior.photo);
      if(replace && prior?.photo?.public_id)await retryPhotos(root,prior.photo.public_id).catch(()=>false);
      return res.json(result);
    } catch (error) {
      if(error.message==="BronzeClosed")return res.status(410).json({stage:"BRONZE_CLOSED"});
      if(error.message==='Stale')return res.status(409).end();
      const stage=['PHOTO_CONFIG','PHOTO_PREPARE','PHOTO_UPLOAD','PHOTO_CONFIRM','APPLICATION_SAVE'].includes(error?.stage)?error.stage:'APPLICATION_UNKNOWN';
      console.warn('Bronze application failed',stage);
      return res.status(stage==='PHOTO_CONFIG'?503:502).json({stage});
    }
  }
  if (!owner) return res.status(403).end();
  if(action==='memberLookup'&&req.method==='POST'){
    const {number,key}=req.body||{};
    if(typeof number!=='string'||!/^\d{8,15}$/.test(number)||
      (key!==undefined&&(typeof key!=='string'||key.length!==36)))return res.status(400).end();
    const link=(await root.collection('numbers').doc(number).get()).data();
    if(!link?.uid||(key!==undefined&&key!==link.key))return res.status(404).end();
    const row=(await members.doc(link.uid).get()).data();
    if(row?.status!=='approved'||String(row.number)!==number||!row.expiresAt)return res.status(404).end();
    const r=row.ratings;
    const {ar,en,phone,country,job,governorate,area,social,interests}=profile(row);
    return res.json({id:link.uid,...publicStatus(row),ar,en,phone,country,job,governorate,area,social,interests,
      tier:row.tier,joined:row.reviewedAt,photo:!!row.photo?.public_id,gender:row.gender,
      years:row.approxAge||(row.birth?age(row.birth):null),verified:identityState(row)==='verified',
      scores:r?.venues?{venues:r.venues,count:r.count,scores:r.sums.map(n=>n/r.venues)}:null});
  }
  if(action==='queueCounts'&&req.method==='GET'){
    const count=async(field,value)=>(await members.where(field,'==',value).count().get()).data().count;
    const [pending,submitted,identityPending,changes]=await Promise.all([
      count('status','pending'),count('status','submitted'),count('identityState','pending'),count('changePending',true)
    ]);
    return res.json({pending,submitted,identityPending,changes});
  }
  if(action==='cleanup' && req.method==='POST')return res.json({cleanup:await retryPhotos(root)});
  const queueState=({identityPending:'pending',identityHeld:'held',identityDeclined:'declined',identityRevoked:'revoked',identityVerified:'verified'})[action];
  if (typeof queueState==='string'||['pending','initial','incomplete','submitted','approved','rejected'].includes(action)) {
    let query=members.where(queueState?'identityState':'status','==',queueState||action).orderBy('__name__');
    if(req.query.after)query=query.startAfter(req.query.after);
    const snap=await query.limit(50).get();
    const rows=snap.docs.slice(0,50).map(doc=>{
      const {photo,birth,...row}=doc.data();
      row.incomplete=!complete(doc.data());
      row.ownerEntry=doc.id===actor.uid;
      row.identityState=identityState(doc.data());
      row.identityRevision=identityRevision(doc.data());
      delete row.change;
      delete row.cardKey;
      delete row.identityKey;
      row.revision=revision(doc.data());
      if(birth && !row.approxAge)row.approxAge=age(birth);
      return {id:doc.id,...row,...publicStatus(row),photoVersion:photo?.public_id.split('/').pop()};
    });
    if(rows.length){
      const states=new Map();
      const ids=rows.map(row=>row.id);
      for(let i=0;i<ids.length;i+=25){
        const records=await root.collection('bronzeDevices').where('uid','in',ids.slice(i,i+25))
          .select('uid','binding','disabled','updatedAt').get().catch(()=>null);
        if(!records)for(const uid of ids.slice(i,i+25))states.set(uid,'unknown');
        for(const doc of records?.docs||[]){
          const item=doc.data();
          if(states.get(item.uid)==='on')continue;
          const recent=item.updatedAt>Date.now()-30*86400000;
          if(item.binding&&recent&&!item.disabled)states.set(item.uid,'on');
          else if(!recent||!item.disabled)states.set(item.uid,'unknown');
          else if(!states.has(item.uid))states.set(item.uid,'off');
        }
      }
      const general=await generalDeviceStates(db,ids);
      for(const row of rows){
        row.deviceState=states.get(row.id)||((row.alertHint?.at||0)>Date.now()-30*86400000?row.alertHint.state:'none');
        delete row.alertHint;
        row.generalDeviceState=general.get(row.id)||'unknown';
      }
    }
    const due=await root.collection('photoCleanup').where('due','<=',Date.now()).limit(1).get();
    let totals;
    if(!req.query.after && snap.size===50){
      const [all,verified]=await Promise.all([
        query.count().get(),
        action==='approved'?members.where('status','==','approved').where('identityState','==','verified').count().get():null
      ]);
      totals={total:all.data().count,verified:verified?.data().count??0};
    }
    return res.json({active:await enabled(),...deliverySettings(),rows,totals,next:snap.size===50 && totals?.total!==50 ? rows[49].id : null,cleanup:!due.empty});
  }
  const {id,decision,reason,expected}=req.body || {};
  if(req.method!=='POST'||typeof id!=='string'||!id||id.includes('/'))return res.status(400).end();
  const ref=members.doc(id);
  if(action==='photo')return sendPhoto(res,(await ref.get()).data()?.photo);
  async function sendApproval(kind,at,previous){
    const delivery=await deliver(root,service,id,false,kind,null,previous).catch(()=>({notification:'failed',mail:'failed'}));
    const record={kind,at,...delivery};
    try{
      await db.runTransaction(async tx=>{
        const current=(await tx.get(ref)).data();
        if(current?.lastDelivery?.at===at&&current.lastDelivery.kind===kind)
          tx.update(ref,{lastDelivery:record,['approvalDelivery.'+kind]:record});
      });
    }catch{console.warn('Elite delivery record unavailable')}
    return record;
  }
  if(action==='retryApproval'){
    if(id!==actor.uid&&!await enabled())return res.status(403).end();
    const job=await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data(),at=Date.now();
      if(!row||row.status!==expected||!['initial','incomplete','approved'].includes(expected)||
        row.reviewedAt!==req.body.reviewedAt||(row.expiresAt&&row.expiresAt<=at))return null;
      const kind=expected==='approved'?'approved':'initial';
      const previous=row.lastDelivery?.kind===kind?row.lastDelivery:null;
      if(previous&&(at-previous.at<60000||previous.notification==='accepted'))return null;
      tx.update(ref,{lastDelivery:{kind,at,notification:'sending',mail:previous?.mail||'sending'}});
      return {kind,at,previous};
    });
    if(!job)return res.status(409).end();
    return res.json(await sendApproval(job.kind,job.at,job.previous));
  }
  if(action==='correctApplication'){
    const result=await db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      if(!row || row.tier!=='bronze' || row.number || row.status!==expected ||
         !['pending','initial','incomplete','submitted'].includes(expected) ||
         revision(row)!==req.body.revision)return {code:409};
      const data=req.body.fields;
      const {errors,...base}=bronzeFields(data);
      const extra=row.completion ? validate(data) : null;
      if(Object.keys(errors).length || extra?.errors.length)return {code:400};
      const changes={},before={},after={};
      for(const [key,value] of Object.entries(base)){
        if(JSON.stringify(row[key])===JSON.stringify(value))continue;
        before[key]=row[key]??null;
        after[key]=value;
        changes[key]=value;
      }
      if(extra){
        for(const [key,value] of Object.entries(extra.fields)){
          if((row.completion[key]??'')===value)continue;
          before['completion_'+key]=row.completion[key]??null;
          after['completion_'+key]=value;
          changes.completion={...row.completion,...extra.fields};
        }
      }
      if(!Object.keys(changes).length)return {code:200,patch:{}};
      const at=Date.now();
      changes.updatedAt=Math.max(at,(row.updatedAt||row.createdAt||0)+1);
      const updated={...row,...changes};
      tx.create(ref.collection('adminCorrections').doc(),{at,by:actor.uid,before,after,status:expected});
      tx.update(ref,changes);
      return {code:200,patch:{...changes,revision:revision(updated),incomplete:!complete(updated)}};
    });
    return res.status(result.code).json({patch:result.patch??null});
  }
  if(action==='identityReview'){
    const target=({idApprove:'verified',idHold:'held',idDecline:'declined',idRevoke:'revoked'})[decision];
    const note=typeof reason==='string'?reason.trim():'';
    if(typeof target!=='string'||note.length>500||(['declined','revoked'].includes(target)&&!note))return res.status(400).end();
    const ok=await db.runTransaction(async tx=>{
      if(id!==actor.uid&&!await enabled(tx))return false;
      const row=(await tx.get(ref)).data();
      if(row?.status!=='approved'||req.body.identityRevision!==identityRevision(row))return false;
      const before=identityState(row);
      if(target==='revoked'?before!=='verified':!['pending','held'].includes(before))return false;
      if(target==='held'&&before==='held')return false;
      if(target==='verified'&&(!row.photo?.public_id||!row.completion?.ar||!row.completion?.en||row.expiresAt<=Date.now()))return false;
      const now=Date.now(),key=identityKey(row);
      tx.update(ref,{notices:notices(row,target==='verified'?'identity':target),identityState:target,identityVerified:target==='verified',identityKey:key,identityAt:now,identityReason:note});
      tx.create(ref.collection('identityHistory').doc(),{state:target,at:now,by:actor.uid,reason:note,key});
      return true;
    });
    if(!ok)return res.status(409).end();
    const delivery=await deliver(root,service,id,false,target==='verified'?'identity':target).catch(()=>({mail:'failed',notification:'failed'}));
    return res.json({ok:true,delivery});
  }
  if(action!=='review')return res.status(400).end();
  const reasonText=typeof reason==='string'?reason.trim():'';
  if(decision==='rejected' && (!reasonText || reasonText.length>500))return res.status(400).end();
  let obsolete;
  const review=(photo=null,job=null)=>db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(!row || (row.updatedAt && req.body.revision!==revision(row)) || row.status!==expected || (row.photo?.public_id.split('/').pop()||'')!==(req.body.photoVersion||''))throw Error('Stale');
    obsolete=row.photo?.public_id;
    const open=['pending','initial','incomplete','submitted'].includes(row.status);
    if(decision==='delete' && open){
      queue(tx,root,row.photo?.public_id);
      tx.delete(ref);
      return {deleted:true};
    }
    if(['removePhoto','replace'].includes(decision) && (open||row.status==='approved')){
      queue(tx,root,row.photo?.public_id);
      tx.update(ref,{notices:notices(row,decision),photo,...(row.identityState==='verified'?{identityVerified:false,identityState:'changed',identityAt:Date.now()}:{})});
      if(job)tx.delete(job);
      return publicStatus(row);
    }
    const next={pending:'initial',initial:'incomplete',incomplete:'approved',submitted:'approved'};
    if(decision==='approved' && (id===actor.uid || row.status==='submitted' || await enabled(tx)) &&
       (row.status!=='submitted'||row.completion?.acceptedBy!==id||!['1.0',version].includes(row.completion?.version)||
        row.completion?.correct!==true||row.completion?.accept!==true))throw Error('Stale');
    if(!open || (decision!=='rejected' && (decision!==next[row.status] || !complete(row))))throw Error('Stale');
    const reviewedAt=Date.now();
    const update={notices:notices(row,decision),status:decision,reviewedAt,reviewedBy:actor.uid};
    if(decision==='rejected'){
      update.reason=reasonText;
      update.photo=null;
      queue(tx,root,row.photo?.public_id);
    }
    if (decision === 'approved') {
      if(!eligibleBronze(row,reviewedAt))throw Error('Stale');
      const number = (await tx.get(root)).data()?.nextNumber ?? firstNumber;
      if (!Number.isSafeInteger(number) || number < firstNumber) throw Error('Invalid sequence');
      const expiry = new Date(reviewedAt);
      expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
      if (expiry.getUTCMonth() !== new Date(reviewedAt).getUTCMonth()) expiry.setUTCDate(0);
      update.cardKey=randomUUID();
      tx.create(root.collection('numbers').doc(String(number)), { uid: id,key:update.cardKey });
      tx.set(root, { nextNumber: number + 1 }, { merge: true });
      Object.assign(update, { number, expiresAt: expiry.getTime(), price: 0 });
    }
    if(['initial','approved'].includes(decision))update.lastDelivery={kind:decision,at:reviewedAt,notification:'sending',mail:'sending'};
    tx.update(ref, update);
    return {...publicStatus(update),approvalAt:update.lastDelivery?.at};
  });
  try {
    let result;
    if(decision==='replace'){
      if(!validPhoto(req.body.photo))return res.status(400).end();
      result=await withPhoto(root,req.body.photo,review);
    }else result=await review();
    const cleanup=['delete','replace','rejected','removePhoto'].includes(decision)
      ? await retryPhotos(root,obsolete).catch(()=>true) : false;
    const delivery=decision!=='delete' && (id===actor.uid || await enabled().catch(()=>false))
      ? result.approvalAt ? await sendApproval(decision,result.approvalAt,null) : await deliver(root,service,id,false,decision)
      : null;
    if(result.approvalAt&&!delivery)await ref.update({lastDelivery:{kind:decision,at:result.approvalAt,notification:'skip',mail:'skip'}}).catch(()=>{});
    return res.json({...result,cleanup,delivery});
  } catch(e) {
    if(e.message==='Stale')return res.status(409).end();
    throw e;
  }
}
