import {admin,getAdminApp} from '../api/_lib/firebaseAdmin.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve' && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith('Release CityEve signup rules 704753')){
const app=getAdminApp();
if(app.options.credential.projectId!=='dance-with-me-35e98')throw Error('project');
const service=admin.securityRules(app);
const live=await service.getFirestoreRuleset();
if(live.source.length!==1)throw Error('unexpected source count');
const old=readFileSync('scripts/before.rules','utf8'),next=readFileSync('firestore.rules','utf8'),source=live.source[0].content;
const hash=s=>createHash('sha256').update(s).digest('hex');
const norm=s=>s.replace(/\/\/[^\n]*/g,'').replace(/\s/g,'');
function block(s,a,b){
 const start=s.indexOf(a),end=s.indexOf(b,start);
 if(start<0||end<=start||s.lastIndexOf(a)!==start)throw Error('guard '+a);
 return s.slice(start,end).trimEnd();
}
let target=source;
for(const [a,b] of [['function isAdmin()', 'function hasAdEndDate'],['match /users/{userId}', 'match /app_assets/']]){
 const actual=block(source,a,b),desired=block(next,a,b);
 if(norm(actual)===norm(desired))continue;
 if(norm(actual)!==norm(block(old,a,b)))throw Error('drift '+a);
 target=target.replace(actual,()=>desired);
}
if((await service.getFirestoreRuleset()).name!==live.name)throw Error('changed');
if(target!==source)await service.releaseFirestoreRulesetFromSource(target);
const result=await service.getFirestoreRuleset();
if(hash(result.source[0].content)!==hash(target))throw Error('verification failed');
console.log('CE_RULES_VERIFIED',result.name,hash(target),'normalizedMatch',norm(next)===norm(target));
}
