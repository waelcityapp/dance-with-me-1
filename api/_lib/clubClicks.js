import { eliteStore } from './eliteStore.js';
import { createHash } from 'node:crypto';
import { isAdminProfile } from './firebaseAdmin.js';

// Match the dashboard's configured owner, never the general admin role.
export function clubOwnerEmail() {
  return process.env.VITE_ADMIN_EMAIL?.trim().toLowerCase() ||
    process.env.ADMIN_EMAIL?.trim().toLowerCase() || 'waelvts@gmail.com';
}

const cairo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' });
export function startDay(range, now) {
  const day = cairo.format(now);
  if (range === 'all') return '';
  if (range === 'month') return day.slice(0, 8) + '01';
  if (range === 'today') return day;
  if (range !== 'week') return null;
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 1) % 7);
  return date.toISOString().slice(0, 10);
}


export async function recordClick(req, res, auth, db) {
  if (!req.headers.host || req.headers.origin !== 'https://' + req.headers.host ||
      !['visit','click'].includes(req.headers['x-club-action'])) return res.status(403).end();
  try {
    let identity, name = null;
    if (req.headers.authorization) {
      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization)?.[1];
      if (!token) return res.status(401).end();
      let actor;
      try { actor = await auth().verifyIdToken(token, true); }
      catch { return res.status(401).end(); }
      if (actor.email_verified === true && actor.email?.trim().toLowerCase() === clubOwnerEmail()) return res.status(204).end();
      const profile = (await db().collection('users').doc(actor.uid).get()).data();
      if (!profile || profile.isSuspended || isAdminProfile(actor, profile)) return res.status(204).end();
      identity = 'user:' + actor.uid;
      name = String(profile.name || actor.name || '').trim().slice(0, 100);
    } else {
      const guest = req.headers['x-club-guest'];
      if (typeof guest !== 'string' || !/^[a-f0-9-]{36}$/i.test(guest)) return res.status(400).end();
      identity = 'guest:' + guest;
    }
    const key = createHash('sha256').update(identity).digest('hex');
    const now = Date.now();
    if (req.headers['x-club-action'] === 'visit') {
      return await saveVisit(req.body, res, db, key, name, now);
    }
    const day = cairo.format(now);
    await (await eliteStore(db)).click(day,key,name,now);
    return res.status(204).end();
  } catch { return res.status(503).end(); }
}

export async function reportClicks(range, res, db) {
  const from = startDay(range, Date.now());
  if (from === null) return res.status(400).end();
  try {
    const visitors = new Map();
    let total = 0;
    const store = await eliteStore(db);
    for await (const row of store.rows('daily',from)) {
      total += row.clicks;
      const prior = visitors.get(row.key);
      visitors.set(row.key, {
        name: row.name, clicks: row.clicks + (prior?.clicks ?? 0),
        first: prior?.first ?? row.first, last: row.last,
      });
    }
    const users = [...visitors.values()].filter(row => row.name !== null).sort((a,b) => b.last - a.last);
    return res.status(200).json({ total, guests: visitors.size - users.length, users });
  } catch { return res.status(503).end(); }
}

const channels = ['cityeve','whatsapp','facebook','instagram','copy','share','search','direct'];
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);

async function saveVisit(body, res, db, key, name, now) {
  if (!uuid(body?.id) || !channels.includes(body.source) ||
      !['shares','copies','sent','seconds','sections'].every(k => Number.isInteger(body[k]) && body[k]>=0 &&
        body[k] <= (k==='seconds'?86400:k==='sections'?7:1000)) ||
      (body.code && !uuid(body.code)) || (body.ref && !uuid(body.ref))) return res.status(400).end();
  const store = await eliteStore(db);
  const id = createHash('sha256').update(key+body.id).digest('hex');
  await store.visit(id,cairo.format(now),(old,day) => {
    const row = old ? {...old} : {day, key, name, source:body.source, ref:body.ref || null};
    for (const field of ['shares','copies','sent','seconds']) row[field] = Math.max(row[field] || 0,body[field]);
    row.sections = (row.sections || 0) | body.sections;
    if (name !== null && body.code && row.sent) row.code = row.code || body.code;
    return row;
  });
  res.status(204).end();
}

// Public attribution only. This value never authorizes access.
export function ownerLink(uid) {
  const hex=createHash('sha256').update('elite:referral:v1:'+uid).digest('hex');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20,32)].join('-');
}

export async function marketing(range,res,db,ownerUid) {
  const ownerRef=ownerLink(ownerUid);
  const unique=new Set(), accounts=new Map();
  const channelsForOwner=channels.slice(1,6);
  const breakdown=new Map(channelsForOwner.map(channel=>[channel,{visits:0,keys:new Set()}]));
  let visitsFromOwner=0;
  const from = startDay(range,Date.now());
  if (from===null) return res.status(400).end();
  const store = await eliteStore(db);
  const sources = Object.fromEntries(channels.map(k=>[k,0]));
  const sections = [new Set(),new Set(),new Set()];
  const people = new Map(), refs = new Map(), codes = new Map();
  let total=0, seconds=0, shares=0, copies=0, sent=0;
  function person(row) {
    if (!people.has(row.key)) people.set(row.key,{name:row.name,sent:0,visits:0});
    return people.get(row.key);
  }
  for await (const row of store.rows('visits',from)) {
    total++;
    sources[row.source]++;
    seconds+=row.seconds;
    shares+=row.shares;
    copies+=row.copies;
    sent+=row.sent;
    sections.forEach((set,i)=>{if (row.sections & (1<<i)) set.add(row.key);});
    if (row.code) {
      codes.set(row.code,row);
      person(row).sent+=row.sent;
    }
    if (row.ref === ownerRef) {
      const group=breakdown.get(row.source);
      if(group){
        group.visits++;
        group.keys.add(row.key);
        visitsFromOwner++;
        unique.add(row.key);
        if(row.name!==null) accounts.set(row.key,{name:row.name,visits:(accounts.get(row.key)?.visits||0)+1});
      }
    } else if (row.ref) {
      if(!refs.has(row.ref)) refs.set(row.ref,[]);
      refs.get(row.ref).push(row.key);
    }
  }
  // Resolve links shared before the selected period in batches.
  const missing=[...refs.keys()].filter(code=>!codes.has(code));
  for(let i=0;i<missing.length;i+=16) {
    await Promise.all(missing.slice(i,i+16).map(async code=>{
      const match=await store.code(code);
      if(match) codes.set(code,match);
    }));
  }
  for(const [ref,keys] of refs) {
    const row=codes.get(ref);
    if(!row) continue;
    const count=keys.filter(key=>key!==row.key).length;
    if(count) person(row).visits+=count;
  }
  return res.status(200).json({ownerShares:{visits:visitsFromOwner,unique:unique.size,accounts:[...accounts.values()].sort((a,b)=>b.visits-a.visits),
    channels:[...breakdown].map(([channel,g])=>({channel,visits:g.visits,unique:g.keys.size}))},total,sources,shares,copies,sent,seconds:total?Math.round(seconds/total):0,
    sections:sections.map(set=>set.size),people:[...people.values()].sort((a,b)=>b.visits-a.visits)});
}
