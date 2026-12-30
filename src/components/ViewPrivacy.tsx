export function ViewPrivacy({ ar }: { ar: boolean }) {
  return <details className="rounded-xl border border-neutral-500/30 p-3 text-start text-sm leading-relaxed">
    <summary className="cursor-pointer font-bold">{ar ? 'سياسة الخصوصية · مشاهدات الإعلانات' : 'Privacy policy · Ad views'}</summary>
    <p className="mt-2">{ar
      ? 'لقياس وصول الإعلانات، نربط مشاهداتك أثناء تسجيل الدخول بحسابك. يمكن للإدارة فقط مراجعة اسمك ورقم عضويتك وعدد المشاهدات ووقت آخر مشاهدة وسجل تثبيت التطبيق. لا نعرض هويتك للمعلنين. نحتفظ بسجل المشاهدات حتى حذف الإعلان أو نسخته. نعدّ مشاهدات الزوار دون ربطها بأسماء، ونستخدم تخزين الجلسة لمنع تكرار العدّ.'
      : 'To measure ad reach, we link signed-in views to your account. Only administrators can review your name, membership reference, view count, last view time and recorded install status. Advertisers do not receive your identity. View records are retained until the ad or edition is deleted. Guest views are counted without names. Session storage prevents duplicate counts.'}</p>
    <p className="mt-2">{ar ? "نحسب ضغطات زر CityEve Elite حسب المتصفح للزوار، وبالاسم للحسابات المسجّلة. يطّلع مالك المنصة فقط على تقرير الأسماء وعدد الضغطات وتوقيتها." : "Elite clicks are counted by browser for guests and by name for signed-in accounts. Only the platform owner can view the report with names, counts and times."}</p>
    <p className="mt-2">{ar ? "نسجل ضغطات زر الحجز للحسابات المسجّلة ونستخدم معرّفًا عشوائيًا محفوظًا في متصفح الزائر لتقدير عدد الزوار. مالك المنصة وحده يطّلع على أسماء الحسابات وأرقام العضوية وعدد الضغطات ووقت آخر ضغطة. تُحذف سجلات الضغطات عند حذف الإعلان نهائيًا." : "We link booking clicks to signed-in accounts and use a random ID stored in the browser to estimate unique guests. Only the platform owner can see names, membership references, click counts and last click times. Click records are erased when the ad is permanently deleted."}</p>
  </details>;
}
