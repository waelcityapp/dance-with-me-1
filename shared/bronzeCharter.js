export const version='1.1';
export const terms=[
 ['أقدّم بيانات صحيحة وأحدّثها عند تغييرها.','I provide accurate information and keep it current.'],
 ['عضويتي شخصية. لا أشاركها مع غيري ولا أنتحل شخصية أحد.','My membership is personal. I will not share it or impersonate others.'],
 ['ألتزم بالآداب العامة وأحترم حقوق الآخرين وخصوصيتهم.','I respect public conduct standards, privacy and the rights of others.'],
 ['ألتزم بتعليمات الأماكن والمنظمين وشروط الحجز والدخول.','I follow venue and organizer rules, including booking and entry policies.'],
 ['أحترم العاملين والأعضاء وأمتنع عن الإساءة والعدوان والسلوك غير اللائق.','I respect staff and members and refrain from abuse, aggression and misconduct.'],
 ['لا أصوّر الآخرين أو أنشر صورهم دون موافقتهم.','I do not photograph others or publish their images without consent.'],
 ['أسدّد المستحقات المتفق عليها للحجوزات والخدمات.','I pay agreed charges for bookings and services.'],
 ['لا أقدّم بلاغات كيدية أو تقييمات مضللة.','I do not submit malicious reports or misleading reviews.'],
 ['تغيير اسمي أو بياناتي لا يغيّر رقم عضويتي أو سجل تقييماتي.','Changing my name or details does not change my membership number or rating history.'],
 ['يحق لإدارة CityEve Elite تعليق عضويتي أو إلغاؤها في حالة مخالفة ميثاق العضوية.','CityEve Elite may suspend or revoke my membership if I violate the membership charter.'],
 ['العضوية لا تضمن دخول جميع الأماكن والفعاليات، وتطبق شروط كل مكان.','Membership does not guarantee admission to all venues and events. Each venue’s entry rules apply.'],
 ['ألتزم بميثاق العضوية وأي تعديلات أو تحديثات تطرأ عليه ويتم إخطاري بها.','I agree to follow the membership charter and any changes or updates I am notified of.']
];
export const choices={single:['أعزب / عزباء','Single'],married:['متزوج / متزوجة','Married'],divorced:['مطلق / مطلقة','Divorced'],widowed:['أرمل / أرملة','Widowed']};
export function validate(data){
  const clean=v=>typeof v==='string'?v.trim().replace(/\s+/g,' '):'';
  const fields={ar:clean(data?.ar),en:clean(data?.en),job:clean(data?.job),country:clean(data?.country),social:clean(data?.social)};
  const errors=[];
  if(fields.ar.length>100 || !/^[\u0621-\u063A\u0641-\u064A][\u0621-\u063A\u0641-\u065F-]* [\u0621-\u063A\u0641-\u064A][\u0621-\u063A\u0641-\u065F-]*$/u.test(fields.ar))errors.push('ar');
  if(fields.en.length>100 || !/^[A-Za-z][A-Za-z'-]* [A-Za-z][A-Za-z'-]*$/.test(fields.en))errors.push('en');
  if(!fields.country || fields.country.length>70)errors.push('country');
  if(!Object.hasOwn(choices,fields.social))errors.push('social');
  if(fields.job.length>100)errors.push('job');
  return {fields,errors};
}
