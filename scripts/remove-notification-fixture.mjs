import {admin,getAdminApp,getAdminDb} from '../api/_lib/firebaseAdmin.js';
import {createHash} from 'node:crypto';
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve' && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith('Remove notification fixture f12e9') && Date.now()<Date.parse('2026-12-14T13:30:00Z')){
 const auth=admin.auth(getAdminApp()), uid='beFakWR7V6cbTBy9c6Lj3XKyFak1';
 const user=await auth.getUser(uid);
 if(user.uid!==uid || user.emailVerified || createHash('sha256').update(user.email).digest('hex')!=='d3d4e3a572431746112ababd3f7b1874aa1cd65f0ed5da871528518ca4cc1db9' || (await getAdminDb().doc('users/'+uid).get()).exists) throw Error('Fixture mismatch');
 await auth.deleteUser(uid);
 const check=await auth.getUsers([{uid}]);
 if(check.notFound.length!==1)throw Error('Deletion unconfirmed');
 console.log('Fixture removal verified f12e9');
}
