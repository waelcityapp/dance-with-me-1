import { receiptKey } from '../../lib/notificationReads';
import type { NotificationItem } from '../../types';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { X, Bell, BellRing, CheckCircle, Sparkles, Calendar, BookOpen, Volume2, Info, Smartphone, Check, Trash2, ListChecks } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { formatRelativeTime } from '../../utils/dateUtils';
import { showTestNotification, playNotificationChime } from '../../lib/pushNotifications';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({ isOpen, onClose }) => {
  const { lang, bellNotifications: visibleNotifications, dismissNotifications, triggerConfirm, markNotificationRead, markAllNotificationsAsRead, pushEnabled, togglePushNotifications, user } = useApp();
  const [testingChime, setTestingChime] = useState(false);
  
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const selected = visibleNotifications.filter(n => selection?.has(receiptKey(n)));
  React.useEffect(() => {
    setSelection(null);
    setFeedback('');
  }, [isOpen, user?.id, lang]);

  async function remove(items: NotificationItem[]) {
    if (!items.length || deleting) return;
    const count = items.length;
    const ar = lang === 'ar';
    const detail = count === 1 ? ' «' + (ar ? items[0].titleAr : items[0].titleEn) + '»' : '';
    setDeleting(true);
    setFeedback('');
    try {
      const confirmed = await triggerConfirm(ar
        ? `حذف ${count} من إشعاراتك${detail}؟ هتختفي من جرس حسابك على كل أجهزتك بس، وهتفضل ظاهرة لباقي المستخدمين.`
        : `Remove ${count} notification(s)${detail} from your bell on all your devices? Other accounts won't be affected.`);
      if (!confirmed) return;
      await dismissNotifications(items);
      setSelection(null);
      setFeedback(ar ? `تم حذف ${count} من جرس حسابك فقط.` : `Removed ${count} from your bell only.`);
    } catch {
      setFeedback(ar ? 'تعذّر تأكيد الحذف. راجع الحساب والاتصال وحاول تاني.' : 'Could not confirm removal. Check your account and connection.');
    } finally { setDeleting(false); }
  }

  if (!isOpen) return null;

  const handleTestChime = async () => {
    setTestingChime(true);
    playNotificationChime();
    await showTestNotification(lang);
    setTimeout(() => setTestingChime(false), 1500);
  };

  const typeIcons = {
    new_party: { icon: Sparkles, color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
    course_alert: { icon: BookOpen, color: 'text-purple-400 bg-purple-500/10 border-purple-500/20' },
    trip: { icon: Sparkles, color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
    expiry_warning: { icon: Bell, color: 'text-red-400 bg-red-500/10 border-red-500/20' },
    support_reply: { icon: Info, color: 'text-blue-400 bg-blue-500/10 border-blue-500/20' },
    system: { icon: Info, color: 'text-blue-400 bg-blue-500/10 border-blue-500/20' }
  };

  const isRtl = lang === 'ar';

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/85 backdrop-blur-md">
        {/* Backdrop overlay */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 cursor-pointer"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ type: 'spring', duration: 0.5, bounce: 0.15 }}
          className="relative w-full max-w-lg overflow-hidden rounded-[2rem] border border-white/10 bg-neutral-900/95 backdrop-blur-2xl shadow-2xl gold-glow max-h-[80vh] flex flex-col z-10"
        >
          {/* Top Decorative bar */}
          <div className="h-1.5 w-full bg-gradient-to-r from-amber-600 via-amber-400 to-amber-500 shrink-0" />

          {/* Header */}
          <div className={`flex items-center justify-between border-b border-white/5 bg-neutral-950/40 p-5 shrink-0 ${isRtl ? 'flex-row-reverse' : ''}`}>
            <div className={`flex items-center gap-3.5 ${isRtl ? 'flex-row-reverse text-right' : 'text-left'}`}>
              <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
                <BellRing className="h-5 w-5 animate-pulse-slow text-amber-400" />
                {visibleNotifications.some(n => !n.read) && (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 rounded-full bg-amber-500 ring-4 ring-neutral-900" />
                )}
              </div>
              <div>
                <h3 className="font-extrabold text-white text-base tracking-tight">
                  {lang === 'ar' ? 'تنبيهات مجتمع الرقص الفورية' : 'Dance Alerts & News'}
                </h3>
                <p className="text-[11px] text-neutral-400 font-medium">
                  {lang === 'ar' ? 'أحدث أخبار الحفلات، الكورسات والرحلات' : 'Instant updates on parties, bootcamps & trips'}
                </p>
              </div>
            </div>

            <div className={`flex items-center gap-2 ${isRtl ? 'flex-row-reverse' : ''}`}>
              {visibleNotifications.some(n => !n.read) && (
                <motion.button
                  whileHover={{ scale: 1.02, backgroundColor: '#262626' }}
                  whileTap={{ scale: 0.98 }}
                  onClick={markAllNotificationsAsRead}
                  className={`flex items-center gap-1.5 rounded-xl bg-neutral-900 border border-white/5 px-3 py-2 text-xs font-bold text-neutral-300 transition-all`}
                  title={lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
                >
                  <CheckCircle className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">{lang === 'ar' ? 'قراءة الكل' : 'Mark Read'}</span>
                </motion.button>
              )}

              <motion.button
                whileHover={{ scale: 1.05, backgroundColor: '#ef4444', color: '#ffffff' }}
                whileTap={{ scale: 0.95 }}
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-800 text-neutral-400 transition-all border border-white/5"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>
          </div>

          {/* Push Notification Toggle Box */}
          <div className={`bg-neutral-950/80 p-4 px-5 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0`}>
            <div className={`flex items-center gap-3 text-xs ${isRtl ? 'flex-row-reverse text-right' : 'text-left'}`}>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 shrink-0">
                <Smartphone className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-neutral-100 font-bold block">
                    {lang === 'ar' ? 'إشعارات الهاتف الفورية مع الرنة' : 'Instant Push Alerts & Chime'}
                  </span>
                  {pushEnabled && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full font-bold">
                      <Check className="w-2.5 h-2.5" />
                      {lang === 'ar' ? 'نشط' : 'Active'}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-neutral-400 block">
                  {lang === 'ar' ? 'تصلك تنبيهات الحفلات الجديدة مع رنة مميزة واهتزاز حتى لو التطبيق مغلق' : 'Get notified with distinct chime & vibration when new events drop even if app is closed'}
                </span>
              </div>
            </div>

            <div className={`flex items-center gap-2 self-end sm:self-auto ${isRtl ? 'flex-row-reverse' : ''}`}>
              {pushEnabled && (
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={handleTestChime}
                  disabled={testingChime}
                  className="rounded-xl px-3 py-1.5 text-xs font-bold bg-neutral-900 border border-amber-500/30 text-amber-400 hover:bg-neutral-800 transition-all flex items-center gap-1.5 shrink-0"
                  title={lang === 'ar' ? 'تجربة الرنة والإشعار' : 'Test Ringtone & Notification'}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>{testingChime ? (lang === 'ar' ? 'جاري الرن...' : 'Ringing...') : (lang === 'ar' ? 'تجربة الرنة 🔔' : 'Test Chime 🔔')}</span>
                </motion.button>
              )}

              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={togglePushNotifications}
                className={`rounded-xl px-4 py-1.5 text-xs font-extrabold transition-all border shrink-0 ${
                  pushEnabled
                    ? 'bg-amber-500 text-neutral-950 border-amber-400/40 shadow-lg gold-glow font-bold'
                    : 'bg-neutral-900 text-neutral-400 border-white/5 hover:border-white/10'
                }`}
              >
                {pushEnabled ? (lang === 'ar' ? '✓ مفعلة' : '✓ ON') : (lang === 'ar' ? 'تفعيل الآن' : 'Enable')}
              </motion.button>
            </div>
          </div>

          {user && (visibleNotifications.length > 0 || feedback || deleting) && (
            <div className="shrink-0 border-b border-white/10 bg-neutral-900 px-4 py-2 text-xs font-bold" dir={isRtl ? 'rtl' : 'ltr'}>
              {visibleNotifications.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" disabled={deleting} onClick={() => { setSelection(selection ? null : new Set()); setFeedback(''); }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-amber-300 hover:bg-amber-400/10">
                  <ListChecks className="h-4 w-4" />
                  {selection ? (isRtl ? 'إلغاء التحديد' : 'Cancel') : (isRtl ? 'تحديد إشعارات' : 'Select')}
                </button>
                <button type="button" disabled={deleting || (!!selection && !selected.length)}
                  onClick={() => void remove(selection ? selected : visibleNotifications)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/30 px-2 py-2 text-red-300 hover:bg-red-500/10 disabled:opacity-40">
                  <Trash2 className="h-4 w-4" />
                  {selection ? (isRtl ? 'حذف المحدد' : 'Remove selected') : (isRtl ? 'حذف الكل من جرسي' : 'Clear my bell')}
                  <span>({selection ? selected.length : visibleNotifications.length})</span>
                </button>
              </div>}
              <div role="status" className="text-center text-neutral-200">{deleting ? (isRtl ? 'جارٍ التأكيد…' : 'Confirming…') : feedback}</div>
            </div>
          )}
          {/* Notifications List */}
          <div className="overflow-y-auto p-5 space-y-3.5 flex-1 custom-scrollbar">
            {visibleNotifications.length === 0 ? (
              <div className="py-16 text-center">
                <div className="relative inline-block mb-4">
                  <div className="absolute inset-0 bg-amber-500/10 blur-xl rounded-full" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-neutral-950 border border-white/5 text-neutral-500">
                    <Bell className="h-7 w-7 opacity-50" />
                  </div>
                </div>
                <h4 className="text-white font-extrabold text-sm mb-1">
                  {lang === 'ar' ? 'صندوق الوارد فارغ' : 'Inbox is Clean'}
                </h4>
                <p className="text-xs text-neutral-400 max-w-xs mx-auto">
                  {lang === 'ar' ? 'لا توجد إشعارات أو تنبيهات نشطة حالياً. بمجرد توفر حفل جديد ستظهر هنا فوراً!' : 'No active alerts at the moment. As soon as a new social is posted, you will see it here.'}
                </p>
              </div>
            ) : (
              visibleNotifications.map(notif => {
                const iconConf = typeIcons[notif.type] || typeIcons.system;
                const Icon = iconConf.icon;
                const isUnread = !notif.read;

                return (
                  <motion.div
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    key={receiptKey(notif)}
                    className={`relative flex gap-4 rounded-2xl p-4 border transition-all ${
                      isUnread
                        ? 'bg-neutral-800/90 border-amber-500/30 shadow-lg gold-glow-sm'
                        : 'bg-neutral-950/40 border-white/5 opacity-75'
                    }`}
                  >
                    {/* Visual left/right accent indicator for unread messages */}
                    {isUnread && (
                      <span className={`absolute top-0 bottom-0 w-1 bg-amber-500 rounded-full my-3 ${isRtl ? 'right-0' : 'left-0'}`} />
                    )}

                    {selection ? <label className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center">
                      <input type="checkbox" className="h-5 w-5 accent-amber-400" disabled={deleting}
                        aria-label={isRtl ? notif.titleAr : notif.titleEn} checked={selection.has(receiptKey(notif))}
                        onChange={() => {
                          const next = new Set(selection);
                          const key = receiptKey(notif);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          setSelection(next);
                        }} />
                    </label> : <div className={`flex h-11 w-11 items-center justify-center rounded-xl border shrink-0 ${iconConf.color} ${isRtl ? 'mr-1' : 'ml-1'}`}>
                      <Icon className="h-5 w-5" />
                    </div>}

                    <div className={`flex-1 overflow-hidden ${isRtl ? 'text-right' : 'text-left'}`}>
                      <div className={`flex items-start justify-between gap-3 mb-1.5 ${isRtl ? 'flex-row-reverse' : ''}`}>
                        <h4 className="font-extrabold text-xs sm:text-sm text-neutral-100 tracking-tight leading-snug">
                          {lang === 'ar' ? notif.titleAr : notif.titleEn}
                        </h4>
                        <span className="text-[9px] font-bold font-mono text-neutral-400 bg-neutral-900/60 border border-white/5 px-2 py-0.5 rounded-full shrink-0">
                          {formatRelativeTime(notif.date, lang)}
                        </span>
                      </div>

                      <p className="text-xs text-neutral-300 leading-relaxed font-medium">
                        {lang === 'ar' ? notif.messageAr : notif.messageEn}
                      </p>
                      {user && !selection && <button type="button" disabled={deleting} onClick={() => void remove([notif])}
                        aria-label={(isRtl ? 'حذف من جرسي ' : 'Remove from my bell ') + (isRtl ? notif.titleAr : notif.titleEn)}
                        className="mt-2 me-2 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold text-red-300 hover:bg-red-400/10">
                        <Trash2 className="h-4 w-4" />{isRtl ? 'حذف' : 'Remove'}
                      </button>}
                      {isUnread && !selection && <button type="button" onClick={() => void markNotificationRead(notif)}
                        className="mt-2 me-3 inline-flex items-center gap-1 rounded-lg border border-amber-400/40 px-2 py-1 text-xs font-bold text-amber-300 hover:bg-amber-500/10">
                        <Check className="h-4 w-4" />{isRtl ? 'تحديد كمقروء' : 'Mark as read'}
                      </button>}
                      {!selection && notif.adminTarget && user?.isAdmin && <a className="mt-2 inline-block text-sm underline text-amber-400"
                        href={'/?adminAlert=' + encodeURIComponent(notif.id)}>{lang === 'ar' ? 'فتح الطلب' : 'Open request'}</a>}
                    </div>
                  </motion.div>
                );
              })
            )}
          </div>

          {/* Footer Notice */}
          <div className="p-3.5 bg-neutral-950/90 text-center text-[10px] font-bold text-neutral-500 border-t border-white/5 shrink-0">
            {lang === 'ar'
              ? '📢 يتم تحديث البيانات فورياً فور النشر والموافقة على الإعلانات'
              : '📢 Alerts are delivered instantly upon event posting and admin approval'}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

