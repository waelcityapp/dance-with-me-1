import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { cloudinarySettings } from './lifecycleMedia.js';

function options() {
  const { cloudName, apiKey, secret } = cloudinarySettings();
  if(!cloudName || !apiKey || !secret) throw Error('Missing photo configuration');
  return {cloud_name:cloudName,api_key:apiKey,api_secret:secret,resource_type:'image',type:'authenticated',secure:true};
}
const prefix = 'CityEve-Elite/Members/'+(process.env.VERCEL_ENV==='production'?'production':'preview')+'/';
const owned = id => typeof id==='string' && id.startsWith(prefix) && /^[a-f0-9-]{36}$/.test(id.slice(prefix.length));
export function validPhoto(data){
  return typeof data==='string' && data.length<1900000 && data.startsWith('data:image/jpeg;base64,/9j/') && /^[a-zA-Z0-9+/]+=*$/.test(data.slice(23));
}
const job=(root,id)=>root.collection('photoCleanup').doc(id.slice(prefix.length));
export function queue(tx,root,id){
  if(id && owned(id)) tx.set(job(root,id),{id,due:0});
}
async function destroy(ref,id){
  if(!owned(id))return false;
  const result=await cloudinary.uploader.destroy(id,{...options(),invalidate:true});
  if(!['ok','not found'].includes(result.result))return false;
  await ref.delete();
  return true;
}
export async function retryPhotos(root,target){
  if(owned(target))return !(await destroy(job(root,target),target));

  const pending=await root.collection('photoCleanup').where('due','<=',Date.now()).limit(5).get();
  const done=await Promise.all(pending.docs.map(doc=>destroy(doc.ref,doc.data().id).catch(()=>false)));
  return done.includes(false) || pending.size===5;
}
export async function withPhoto(root,data,commit){
  let config;
  try { config=options() }
  catch { throw Object.assign(Error('Photo configuration'),{stage:'PHOTO_CONFIG'}) }
  const id=prefix+randomUUID(), ref=job(root,id);
  // A committed photo loses its cleanup job in the same transaction as the application.
  await ref.create({id,due:Date.now()+3600000}).catch(()=>{
    throw Object.assign(Error('Photo preparation'),{stage:'PHOTO_PREPARE'});
  });
  let uploaded=false,confirmed=false;
  try {
    const image=await cloudinary.uploader.upload(data,{...config,public_id:id,overwrite:false,
      allowed_formats:['jpg','jpeg'],format:'jpg',transformation:[{width:1200,height:1200,crop:'limit',quality:85}]});
    uploaded=true;
    if(image.public_id!==id || image.type!=='authenticated')throw Error('Photo not confirmed');
    confirmed=true;
    return await commit({public_id:id,version:image.version},ref);
  } catch(error) {
    if(uploaded && (await ref.get()).exists)await destroy(ref,id).catch(()=>false);
    if(error?.message==='Stale')throw error;
    const stage=confirmed?'APPLICATION_SAVE':uploaded?'PHOTO_CONFIRM':'PHOTO_UPLOAD';
    throw Object.assign(Error(stage),{stage});
  }
}
export async function sendPhoto(res,photo){
  if(!owned(photo?.public_id))return res.status(404).end();
  const url=cloudinary.url(photo.public_id,{...options(),sign_url:true,version:photo.version,format:'jpg'});
  const response=await fetch(url);
  if(!response.ok || !response.headers.get('content-type')?.startsWith('image/'))return res.status(502).end();
  res.setHeader('Content-Type','image/jpeg');
  res.setHeader('X-Content-Type-Options','nosniff');
  return res.end(Buffer.from(await response.arrayBuffer()));
}
