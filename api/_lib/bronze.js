import { validPhoto, withPhoto, queue, retryPhotos, sendPhoto } from './bronzePhotos.js';
import { bronzeFields, age } from '../../shared/bronzeFields.js';
const firstNumber = 11009995;

function publicStatus(row) {
  if (!row) return { status: 'new' };
  const { status, number, expiresAt } = row;
  return { status: expiresAt && expiresAt <= Date.now() ? 'expired' : status, number, expiresAt };
}

export async function bronze(req, res, db, actor, owner) {
  const action = req.query.bronze;
  const production = process.env.VERCEL_ENV === 'production';
  const root = db.collection('eliteMemberships').doc(production ? 'production' : 'preview');
  const members = root.collection('members');
  const self = members.doc(actor.uid);
  if (action === 'status') return res.json(publicStatus((await self.get()).data()));
  if (action === 'apply' && req.method === 'POST') {
    const {errors,...fields}=bronzeFields(req.body);
    if(!validPhoto(req.body?.photo))errors.photo='photo';
    if(Object.keys(errors).length)return res.status(400).json({errors});
    const prior=(await self.get()).data();
    if(prior)return res.json(publicStatus(prior));
    try {
      const result=await withPhoto(root,req.body.photo,(photo,job)=>db.runTransaction(async tx=>{
        if((await tx.get(self)).exists)throw Error('Duplicate');
        const row={...fields,photo,status:'pending',createdAt:Date.now(),tier:'bronze'};
        tx.create(self,row);
        tx.delete(job);
        return publicStatus(row);
      }));
      return res.json(result);
    } catch (error) {
      const saved=(await self.get()).data();
      if(saved)return res.json(publicStatus(saved));
      const stage=['PHOTO_CONFIG','PHOTO_PREPARE','PHOTO_UPLOAD','PHOTO_CONFIRM','APPLICATION_SAVE'].includes(error?.stage)?error.stage:'APPLICATION_UNKNOWN';
      console.warn('Bronze application failed',stage);
      return res.status(stage==='PHOTO_CONFIG'?503:502).json({stage});
    }
  }
  if (!owner) return res.status(403).end();
  if(action==='cleanup' && req.method==='POST')return res.json({cleanup:await retryPhotos(root)});
  if (['pending','initial','incomplete','approved','rejected'].includes(action)) {
    let query=members.where('status','==',action).orderBy('__name__');
    if(req.query.after)query=query.startAfter(req.query.after);
    const snap=await query.limit(51).get();
    const rows=snap.docs.slice(0,50).map(doc=>{
      const {photo,birth,...row}=doc.data();
      if(birth && !row.approxAge)row.approxAge=age(birth);
      return {id:doc.id,...row,...publicStatus(row),photoVersion:photo?.public_id.split('/').pop()};
    });
    const due=await root.collection('photoCleanup').where('due','<=',Date.now()).limit(1).get();
    return res.json({rows,next:snap.size>50?rows[49].id:null,cleanup:!due.empty});
  }
  const {id,decision,reason,expected}=req.body || {};
  if(req.method!=='POST'||typeof id!=='string'||!id||id.includes('/'))return res.status(400).end();
  const ref=members.doc(id);
  if(action==='photo')return sendPhoto(res,(await ref.get()).data()?.photo);
  if(action!=='review')return res.status(400).end();
  const reasonText=typeof reason==='string'?reason.trim():'';
  if(decision==='rejected' && (!reasonText || reasonText.length>500))return res.status(400).end();
  let obsolete;
  const review=(photo=null,job=null)=>db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(!row || row.status!==expected || (row.photo?.public_id.split('/').pop()||'')!==(req.body.photoVersion||''))throw Error('Stale');
    obsolete=row.photo?.public_id;
    const open=['pending','initial','incomplete'].includes(row.status);
    if(decision==='delete' && open){
      queue(tx,root,row.photo?.public_id);
      tx.delete(ref);
      return {deleted:true};
    }
    if(['removePhoto','replace'].includes(decision) && (open||row.status==='approved')){
      queue(tx,root,row.photo?.public_id);
      tx.update(ref,{photo});
      if(job)tx.delete(job);
      return publicStatus(row);
    }
    const next={pending:'initial',initial:'incomplete',incomplete:'approved'};
    if(!open || (decision!=='rejected' && (decision!==next[row.status] || !row.photo)))throw Error('Stale');
    const reviewedAt=Date.now();
    const update={status:decision,reviewedAt,reviewedBy:actor.uid};
    if(decision==='rejected'){
      update.reason=reasonText;
      update.photo=null;
      queue(tx,root,row.photo?.public_id);
    }
    if (decision === 'approved') {
      const number = (await tx.get(root)).data()?.nextNumber ?? firstNumber;
      if (!Number.isSafeInteger(number) || number < firstNumber) throw Error('Invalid sequence');
      const expiry = new Date(reviewedAt);
      expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
      if (expiry.getUTCMonth() !== new Date(reviewedAt).getUTCMonth()) expiry.setUTCDate(0);
      tx.create(root.collection('numbers').doc(String(number)), { uid: id });
      tx.set(root, { nextNumber: number + 1 }, { merge: true });
      Object.assign(update, { number, expiresAt: expiry.getTime(), price: 0 });
    }
    tx.update(ref, update);
    return publicStatus(update);
  });
  try {
    let result;
    if(decision==='replace'){
      if(!validPhoto(req.body.photo))return res.status(400).end();
      result=await withPhoto(root,req.body.photo,review);
    }else result=await review();
    const cleanup=['delete','replace','rejected','removePhoto'].includes(decision)
      ? await retryPhotos(root,obsolete).catch(()=>true) : false;
    return res.json({...result,cleanup});
  } catch(e) {
    if(e.message==='Stale')return res.status(409).end();
    throw e;
  }
}
