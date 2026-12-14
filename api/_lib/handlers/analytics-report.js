import crypto from 'node:crypto';
import { getAdminApp, getAdminDb, isAdminProfile, normalizeServiceAccountField, normalizePrivateKey } from '../firebaseAdmin.js';

const property = '544869753';
const cacheMs = 5 * 60 * 1000;
let cached, pending, liveCached, livePending;
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

async function accessToken() {
  const email = normalizeServiceAccountField(process.env.FIREBASE_CLIENT_EMAIL, 'client_email');
  const key = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
  if (!email) throw new Error('GA_CREDENTIAL_UNAVAILABLE');
  const now = Math.floor(Date.now()/1000);
  const input = b64({alg:'RS256',typ:'JWT'}) + '.' + b64({iss:email,scope:'https://www.googleapis.com/auth/analytics.readonly',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+600});
  const assertion = input + '.' + crypto.sign('RSA-SHA256', Buffer.from(input), key).toString('base64url');
  const response = await fetch('https://oauth2.googleapis.com/token', {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(7000)});
  if (!response.ok) throw new Error('GA_TOKEN_UNAVAILABLE');
  const data = await response.json();
  if (!data.access_token) throw new Error('GA_TOKEN_UNAVAILABLE');
  return data.access_token;
}
const hostFilter = {filter:{fieldName:'hostName',inListFilter:{values:['cityeve.online','www.cityeve.online'],caseSensitive:false}}};
async function report(token, dimensions, metrics, extra = {}) {
  const response = await fetch('https://analyticsdata.googleapis.com/v1beta/properties/'+property+':runReport',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({dateRanges:[{startDate:'9daysAgo',endDate:'today'}],dimensions:dimensions.map(name=>({name})),metrics:metrics.map(name=>({name})),dimensionFilter:hostFilter,...extra}),
    signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    const body = await response.json().catch(()=>({}));
    const disabled = body.error?.details?.some(d=>d.reason==='SERVICE_DISABLED');
    throw new Error(disabled?'GA_API_DISABLED':response.status===403?'GA_PERMISSION_DENIED':response.status===429?'GA_QUOTA':'GA_REPORT_UNAVAILABLE');
  }
  return response.json();
}
const count = value => Math.max(0, Number(value)||0);
export function parseReport(traffic, totals, actions, sources) {
  const daily = (traffic.rows||[]).map(row=>{
    const raw=row.dimensionValues?.[0]?.value||'';
    return {date:raw.slice(0,4)+'-'+raw.slice(4,6)+'-'+raw.slice(6,8),users:count(row.metricValues?.[0]?.value),views:count(row.metricValues?.[1]?.value)};
  }).filter(row=>/^\d{4}-\d{2}-\d{2}$/.test(row.date)).sort((a,b)=>a.date.localeCompare(b.date));
  const metrics=totals.rows?.[0]?.metricValues||[];
  const events=Object.fromEntries((actions.rows||[]).map(row=>[row.dimensionValues?.[0]?.value,count(row.metricValues?.[0]?.value)]).filter(([name])=>typeof name==='string'&&/^cityeve_[a-zA-Z0-9_]+$/.test(name)));
  const channels=(sources.rows||[]).map(row=>({source:row.dimensionValues?.[0]?.value||'(not set)',medium:row.dimensionValues?.[1]?.value||'(not set)',sessions:count(row.metricValues?.[0]?.value)}));
  return {daily,users:count(metrics[0]?.value),views:count(metrics[1]?.value),events,channels,updatedAt:new Date().toISOString(),days:10};
}
async function load() {
  const token=await accessToken();
  const [traffic,totals,actions,sources]=await Promise.all([
    report(token,['date'],['totalUsers','screenPageViews']),
    report(token,[],['totalUsers','screenPageViews']),
    report(token,['eventName'],['eventCount'],{limit:100,dimensionFilter:{andGroup:{expressions:[hostFilter,{filter:{fieldName:'eventName',stringFilter:{matchType:'BEGINS_WITH',value:'cityeve_'}}}]}}}),
    report(token,['sessionSource','sessionMedium'],['sessions'],{limit:10,orderBys:[{metric:{metricName:'sessions'},desc:true}]})
  ]);
  return parseReport(traffic,totals,actions,sources);
}
async function loadRealtime() {
  const token=await accessToken();
  const response=await fetch('https://analyticsdata.googleapis.com/v1beta/properties/'+property+':runRealtimeReport',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({metrics:[{name:'activeUsers'},{name:'eventCount'}],minuteRanges:[{name:'last30',startMinutesAgo:29,endMinutesAgo:0},{name:'last5',startMinutesAgo:4,endMinutesAgo:0}],dimensionFilter:{andGroup:{expressions:[{filter:{fieldName:'eventName',stringFilter:{matchType:'EXACT',value:'cityeve_live_page_view',caseSensitive:true}}},{filter:{fieldName:'streamId',stringFilter:{matchType:'EXACT',value:'15225953615'}}}]}}}),
    signal:AbortSignal.timeout(8000)
  });
  if(!response.ok){
    const body=await response.json().catch(()=>({}));
    console.warn('GA realtime report rejected',response.status,body.error?.status,body.error?.message);
    throw new Error(response.status===403?'GA_PERMISSION_DENIED':response.status===429?'GA_QUOTA':'GA_REALTIME_UNAVAILABLE');
  }
  const data=await response.json();
  const rangeIndex=(data.dimensionHeaders||[]).findIndex(h=>h.name==='dateRange');
  if(rangeIndex<0&&(data.rows||[]).length)throw new Error('GA_REALTIME_UNAVAILABLE');
  const rangeValues=name=>(data.rows||[]).find(row=>row.dimensionValues?.[rangeIndex]?.value===name)?.metricValues||[];
  const last30=rangeValues('last30'),last5=rangeValues('last5');
  return {users:count(last30[0]?.value),views:count(last30[1]?.value),users5:count(last5[0]?.value),updatedAt:new Date().toISOString(),minutes:30};
}
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).end();}
  const token=String(req.headers.authorization||'').match(/^Bearer (.+)$/i)?.[1];
  if(!token)return res.status(401).json({error:'LOGIN_REQUIRED'});
  let actor;
  try{actor=await getAdminApp().auth().verifyIdToken(token,true);}catch{return res.status(401).json({error:'LOGIN_REQUIRED'});}
  try{
    const profile=(await getAdminDb().collection('users').doc(actor.uid).get()).data();
    if(profile?.isSuspended||!isAdminProfile(actor,profile))return res.status(403).json({error:'ADMIN_REQUIRED'});
    if(req.query?.mode==='realtime'){
      if(liveCached&&Date.now()-liveCached.time<30000)return res.json(liveCached.data);
      livePending ||= loadRealtime().then(data=>{liveCached={time:Date.now(),data};return data;}).finally(()=>{livePending=undefined;});
      return res.json(await livePending);
    }
    if(cached&&Date.now()-cached.time<cacheMs)return res.json(cached.data);
    pending ||= load().then(data=>{cached={time:Date.now(),data};return data;}).finally(()=>{pending=undefined;});
    return res.json(await pending);
  }catch(error){
    const code=String(error?.message||'');
    return res.status(503).json({error:/^GA_[A-Z_]+$/.test(code)?code:'GA_REPORT_UNAVAILABLE'});
  }
}
