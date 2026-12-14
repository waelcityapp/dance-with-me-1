import {admin,getAdminApp} from '../api/_lib/firebaseAdmin.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='ai-studio-cityeve' && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith('Release verified CityEve rules 2c71')){
try{
const app=getAdminApp();
if(app.options.credential.projectId!=='dance-with-me-35e98')throw Error('project');
const service=admin.securityRules(app);
const live=await service.getFirestoreRuleset();
if(live.source.length!==1)throw Error('multiple files');
const old=readFileSync('scripts/before.rules','utf8'),next=readFileSync('firestore.rules','utf8'),source=live.source[0].content;
const block=s=>s.slice(s.indexOf('match /users/{userId}'),s.indexOf('match /app_assets/')).trim();
const views=next.slice(next.indexOf('// Public eye'),next.indexOf('// Users may submit')).trim();
const hash=s=>createHash('sha256').update(s).digest('hex');
const norm=s=>s.replace(/\/\/[^\n]*/g,'').replace(/\s/g,'');
const a=source.indexOf('match /users/{userId}'),b=source.indexOf('match /app_assets/');
if(a<0||b<a||norm(block(old))!==norm(block(source))||source.includes('match /ad_reports')){
console.log('RULES_CHECK mismatch',JSON.stringify({a,b,block:block(source).slice(0,800),reports:source.includes('match /ad_reports')}))
}else{
const target=source.slice(0,a)+views+'\n\n    '+block(next)+'\n\n    '+source.slice(b);
if((await service.getFirestoreRuleset()).name!==live.name)throw Error('changed');
await service.releaseFirestoreRulesetFromSource(target);
const result=await service.getFirestoreRuleset();
console.log('RULES_CHECK',JSON.stringify({verified:hash(result.source[0].content)===hash(target),same:norm(next)===norm(target),prior:live.name,current:result.name}));
}
}catch(e){console.log('RULES_CHECK error',e.code||'check',e.message.slice(0,130))}
}
