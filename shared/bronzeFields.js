export function bronzeFields(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const phone = typeof input?.phone === 'string' ? input.phone.trim()
    .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) % 16)).replace(/[ ()-]/g,'') : '';
  const errors = {};
  if (!name) errors.name = 'nameRequired';
  else if (name.length < 2 || name.length > 100) errors.name = 'nameLength';
  if (!phone) errors.phone = 'phoneRequired';
  else if (!/^\+?\d+$/.test(phone)) errors.phone = 'digits';
  else if (/^(01|\+201|00201)/.test(phone) && !/^(0|\+20|0020)1[0125]\d{8}$/.test(phone)) errors.phone = 'egypt';
  else if (!/^\+?\d{8,15}$/.test(phone)) errors.phone = 'length';
  const clean = v => typeof v==='string' ? v.trim() : '';
  const gender=clean(input?.gender), birth=clean(input?.birth);
  const governorate=clean(input?.governorate), area=clean(input?.area);
  if(!['male','female'].includes(gender)) errors.gender='gender';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth<'1900-01-01' || birth>today()
      || !Number.isFinite(Date.parse(birth)) || new Date(birth).toISOString().slice(0,10)!==birth) errors.birth='birth';
  if(!governorate || governorate.length>80) errors.governorate='governorate';
  if(!area || area.length>100) errors.area='area';
  const interests=input?.interests ?? [];
  if(!Array.isArray(interests) || interests.length>parties.length || interests.some(i=>!parties.some(p=>p[0]===i))) errors.interests='interests';
  return { name, phone, gender, birth, governorate, area, interests:errors.interests?[]:[...new Set(interests)], errors };
}

export const parties=[
  ['latin','لاتيني','Latin'],['arabic','عربي','Arabic'],['english','أجنبي','English'],
  ['disco','ديسكو','Disco'],['oriental','رقص شرقي','Belly dance'],['live','موسيقى حية','Live music'],
  ['dj','دي جي','DJ'],['mix','حفلات متنوعة','Mix'],['opera','كلاسيكية وأوبرا','Classical & opera'],['other','أخرى','Other']
];
export function today(){
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
export function age(birth){
  const now=today();
  return Number(now.slice(0,4))-Number(birth.slice(0,4))-Number(now.slice(5)<birth.slice(5));
}
