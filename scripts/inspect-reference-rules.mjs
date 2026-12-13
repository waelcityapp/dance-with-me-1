import {admin,getAdminApp} from '../api/_lib/firebaseAdmin.js';
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve'){
 try {
 const rules=await admin.securityRules(getAdminApp()).getFirestoreRuleset();
 const data=rules.source.map(s=>s.content).join('\n');
 console.log('REFERENCE_CHECK rules',JSON.stringify({counterMention:data.includes('system_counters'),refMention:data.includes('accountReference'),catchAllDeny:/match \\/\\{document=\\*\\*\\}\\s*\\{\\s*allow read: if false;\\s*allow write: if false;/.test(data)}))
 }catch(error){console.log('REFERENCE_CHECK rules unavailable',error.code)}
}
