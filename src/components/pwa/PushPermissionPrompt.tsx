import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { BellRing, X, ShieldCheck, Smartphone } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { pushPreferenceChanged, pushPreferenceKey, subscribeUserToPush } from '../../lib/pushNotifications';

import { promptKey, createPrompt, interestEvent, week } from '../../lib/pushPrompt';

const demo = location.hostname === 'dance-with-me-1-git-ai-studio-cityeve-waelcityapps-projects.vercel.app'
  && location.hash === '#test-push-prompt';
const sample = new Map<string,string>();
let clock = 1;
const simulation = () => createPrompt({
  getItem: key => sample.get(key) ?? null,
  setItem: (key,value) => { sample.set(key,value); },
}, () => clock);

export const PushPermissionPrompt: React.FC = () => {
  const { lang } = useApp();
  const [isVisible, setIsVisible] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [step, setStep] = useState('اختار إعلانين مختلفين أو أضف للمفضلة');
  const [prompt, replacePrompt] = useState(() => {
    if (demo) return simulation();
    try { return createPrompt(localStorage); } catch { return null; }
  });

  useEffect(() => {
    if (!prompt || demo) return;
    function allowed() {
      try {
        return 'Notification' in window && Notification.permission === 'default'
          && 'serviceWorker' in navigator && 'PushManager' in window
          && localStorage.getItem(pushPreferenceKey) !== 'false' && prompt?.eligible();
      } catch { return false; }
    }
    const interest = (event: Event) => {
      const { id, favorite } = (event as CustomEvent).detail;
      if (allowed() && prompt.interest(id, favorite)) setIsVisible(true);
    };
    const refresh = () => { if (!allowed()) setIsVisible(false); };
    window.addEventListener(interestEvent, interest);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener(pushPreferenceChanged, refresh);
    return () => {
      window.removeEventListener(interestEvent, interest);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(pushPreferenceChanged, refresh);
    };
  }, [prompt]);

  const handleDismiss = () => {
    prompt?.later();
    setIsVisible(false);
    if (demo) setStep(sample.get(promptKey) === '-1' ? 'انتهت التذكيرات التلقائية' : 'تم التأجيل أسبوعًا');
  };
  const handleEnable = async () => {
    if (demo) {
      setStep('محاكاة فقط — لم يتغير اشتراكك');
      setIsVisible(false);
      return;
    }
    setIsSubscribing(true);
    try {
      const result = await subscribeUserToPush(undefined, true);
      if (!result.success && Notification.permission === 'default') handleDismiss();
      else setIsVisible(false);
      if (!result.success && Notification.permission === 'granted') alert(result.message);
    } finally { setIsSubscribing(false); }
  };

  if (demo && prompt && !isVisible) {
    const simulate = (id: string) => {
      if (prompt.interest(id, id === 'favorite')) setIsVisible(true);
      else if (prompt.eligible()) setStep('افتح تفاصيل إعلان مختلف');
    };
    return <aside dir="rtl" className="fixed top-24 inset-x-4 z-[9999] mx-auto max-w-md rounded-xl bg-neutral-950 p-5 text-white shadow-xl">
      <strong>محاكاة طلب الإشعارات</strong><p className="my-3">{step}</p>
      <div className="flex flex-wrap gap-3 text-amber-300 underline">
        <button onClick={() => simulate('1')}>تفاصيل إعلان ١</button>
        <button onClick={() => simulate('2')}>تفاصيل إعلان ٢</button>
        <button onClick={() => simulate('favorite')}>إضافة للمفضلة</button>
        <button onClick={() => { clock += week; replacePrompt(simulation()); setStep('مر أسبوع، جرّب تاني'); }}>مرور أسبوع</button>
        <button onClick={() => { sample.clear(); clock = 1; replacePrompt(simulation()); setStep('ابدأ من جديد'); }}>إعادة الاختبار</button>
      </div>
    </aside>;
  }

  if (!isVisible) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 50, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 30, scale: 0.95 }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="fixed bottom-20 sm:bottom-6 inset-x-3 sm:inset-x-auto sm:end-6 z-50 max-w-md w-auto rounded-3xl border-2 border-amber-500/40 bg-neutral-950/95 backdrop-blur-2xl p-4 sm:p-5 shadow-2xl shadow-amber-500/20 text-white gold-glow overflow-hidden"
      >
        {demo && <p className="mb-2 text-amber-300">محاكاة فقط</p>}
        {/* Glow Header Accent */}
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 animate-pulse" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400">
              <BellRing className="h-6 w-6 animate-bounce" />
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
              </span>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h4 className="font-extrabold text-sm sm:text-base text-white tracking-tight">
                  {lang === 'ar' ? 'متفوّتش أحلى الحفلات! 🔔' : 'Enable Event & Nightlife Alerts 🔔'}
                </h4>
              </div>
              <p className="text-xs text-neutral-300 mt-1 leading-relaxed">
                {lang === 'ar'
                  ? 'فعّل الإشعارات علشان تعرف أحدث الحفلات والعروض المميزة أول بأول.'
                  : 'Get alerts about upcoming events and special offers.'}
              </p>
            </div>
          </div>

          <button
            disabled={isSubscribing} onClick={handleDismiss}
            className="flex h-7 w-7 items-center justify-center rounded-xl bg-neutral-800/80 text-neutral-400 hover:text-white hover:bg-neutral-700 transition-colors shrink-0 cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Benefits Badges */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[11px] text-amber-300/90 font-medium">
          <span className="flex items-center gap-1 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-lg">
            <Smartphone className="h-3 w-3 text-amber-400" />
            <span>{lang === 'ar' ? 'تنبيه شاشة القفل' : 'Lock Screen Alerts'}</span>
          </span>
          <span className="flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-lg text-emerald-300">
            <ShieldCheck className="h-3 w-3 text-emerald-400" />
            <span>{lang === 'ar' ? 'مجاني وبدون إزعاج' : '100% Free'}</span>
          </span>
        </div>

        {/* Action Buttons */}
        <div className="mt-4 flex items-center gap-2">
          <button
            onClick={handleEnable}
            disabled={isSubscribing}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-neutral-950 font-black text-xs sm:text-sm shadow-lg shadow-amber-500/25 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
          >
            <BellRing className="h-4 w-4 stroke-[2.5]" />
            <span>
              {isSubscribing
                ? (lang === 'ar' ? 'جاري تفعيل الإذن...' : 'Enabling...')
                : (lang === 'ar' ? 'فعّل الإشعارات' : 'Allow Push Alerts ✓')}
            </span>
          </button>
          <button
            disabled={isSubscribing} onClick={handleDismiss}
            className="py-2.5 px-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-neutral-400 hover:text-white font-bold text-xs transition-colors shrink-0 cursor-pointer"
          >
            {lang === 'ar' ? 'لاحقاً' : 'Later'}
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
