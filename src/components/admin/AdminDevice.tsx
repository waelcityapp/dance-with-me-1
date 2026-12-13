import React, { useEffect, useState } from 'react';
import { detachAdminDevice, enableAdminDevice, isAdminDevice } from '../../lib/adminAlerts';

export function AdminDevice({ uid, lang, pushEnabled }: { uid: string; lang: string; pushEnabled: boolean }) {
  const ar = lang === 'ar';
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const check = () => {
      if (!pushEnabled) { setActive(false); setBusy(false); return; }
      isAdminDevice(uid).then(value => { if (live) { setActive(value); setFailed(false); } })
        .catch(() => live && setFailed(true)).finally(() => live && setBusy(false));
    };
    check();
    window.addEventListener('focus', check);
    return () => { live = false; window.removeEventListener('focus', check); };
  }, [uid, pushEnabled]);
  async function toggle() {
    setBusy(true);
    try {
      if (active) await detachAdminDevice();
      else await enableAdminDevice(uid, lang);
      setActive(!active);
      setFailed(false);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <div className="my-3 flex flex-wrap justify-between items-center gap-3 rounded-xl border border-amber-400/50 p-4">
    <div><strong>{ar ? 'تنبيهات الإدارة على هذا الجهاز' : 'Admin alerts on this device'}</strong>
    <p role="status" className="text-sm">{!pushEnabled ? (ar ? 'فعّل إشعارات الجهاز من الجرس أولًا.' : 'Enable notifications from the bell first.')
      : busy ? '…' : failed ? (ar ? 'تعذّر تأكيد حالة الجهاز.' : 'Could not verify device.')
      : active ? (ar ? '✓ مسجّل لتنبيهات الإدارة' : '✓ Registered for admin alerts')
      : (ar ? 'غير مفعّلة. فعّلها على جهازك الشخصي فقط.' : 'Off. Enable on a personal device only.')}</p></div>
    <button disabled={busy || !pushEnabled} onClick={toggle} className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-black disabled:opacity-40">
      {active ? (ar ? 'إيقاف' : 'Disable') : (ar ? 'تفعيل على هذا الجهاز' : 'Enable on this device')}</button>
  </div>;
}
