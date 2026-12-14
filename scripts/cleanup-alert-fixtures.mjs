import {getAdminDb} from '../api/_lib/firebaseAdmin.js';
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve' && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith('Verify deleted fixtures 3f8a') && Date.now()<Date.parse('2026-12-14T13:45Z')){
 const db=getAdminDb(),keys=['sub-beFakWR7V6-test-dec21', 'sub-LwBOodsk8C-logo2', 'sub-Z7guIusAYp-logo3'];
 const query=db.collection('admin_inbox').where('adminTarget.key','in',keys);
 const count=await db.runTransaction(async tx=>{
 const requests=await tx.getAll(...keys.map(k=>db.doc('ad_submissions/'+k)));
 if(requests.some(d=>d.exists))throw Error('Request exists');
 const alerts=await tx.get(query);
 for(const d of alerts.docs){
 if(d.get('adminTarget.kind')!=='ad'||!keys.includes(d.get('adminTarget.key'))||d.get('titleAr')!=='طلب إعلان مجاني')throw Error('Unexpected alert');
 tx.delete(d.ref);
 }
 return alerts.size;
 });
 if(!(await query.get()).empty)throw Error('Alert remains');
 console.log('Fixture audit confirmed 3f8a removed='+count);
}
