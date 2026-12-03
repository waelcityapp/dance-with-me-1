import React, { useEffect, useState } from 'react';
import {
  adReportActions, campaignLimits, shortMarketingLink, marketingPlatforms, shareSources,
} from '../../../shared/adReporting.js';
import { AdReport, AdReportLoadError, AdTrackingLink, createMarketingCampaign, MarketingCampaign, removeAdTrackingLink } from '../../lib/adReporting';

const publicationOrigin = 'https://cityeve.online';
const platformLabels: Record<string, [string, string]> = {
  facebook: ['Facebook', 'Facebook'],
  instagram: ['Instagram', 'Instagram'],
  whatsapp: ['WhatsApp', 'WhatsApp'],
  tiktok: ['TikTok', 'TikTok'],
  youtube: ['YouTube', 'YouTube'],
  telegram: ['Telegram', 'Telegram'],
  snapchat: ['Snapchat', 'Snapchat'],
  google: ['Google', 'Google'],
  chatgpt: ['ChatGPT', 'ChatGPT'],
  email: ['البريد الإلكتروني', 'Email'],
  website: ['المواقع الإلكترونية', 'Websites'],
  qr: ['رمز QR', 'QR Code'],
  other: ['أخرى', 'Other'],
};
const shareLabels: Record<string, [string, string]> = {
  whatsapp: ['مشاركة عبر WhatsApp', 'Shared via WhatsApp'],
  native: ['مشاركة عبر تطبيقات أخرى', 'Shared via other apps'],
  copy: ['روابط منسوخة', 'Copied links'],
};
const control = 'min-h-10 w-full rounded-lg border border-neutral-300 bg-white px-2 dark:border-neutral-700 dark:bg-neutral-950';
const section = 'space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900';
const button = 'min-h-10 rounded-lg border border-neutral-300 px-3 text-sm font-bold hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800';
const deleteButton = `${button} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950`;
const cell = 'min-w-0 break-words px-2 py-2 text-start md:px-3';
const compactRow = 'grid grid-cols-2 gap-x-2 border-b border-neutral-200 py-1 last:border-0 md:table-row dark:border-neutral-700';

function ReportCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <td className={cell}>
      <span className="block text-xs text-neutral-600 md:hidden dark:text-neutral-300">{label}</span>
      {children}
    </td>
  );
}
const emptyFilters = { platform: '', source: '', medium: '', name: '' };

interface Props {
  eventId: string;
  eventTitle: string;
  language: 'ar' | 'en';
  adLanguage: 'ar' | 'en';
  report: AdReport;
  onCampaign: (campaign: MarketingCampaign) => void;
  onRemoveLink: (link: AdTrackingLink) => void;
}

export function AdMarketingReports({ eventId, eventTitle, language, adLanguage, report, onCampaign, onRemoveLink }: Props) {
  const isAr = language === 'ar';
  const labelIndex = isAr ? 0 : 1;
  const [formOpen, setFormOpen] = useState(false);
  const [platform, setPlatform] = useState('facebook');
  const [platformName, setPlatformName] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [medium, setMedium] = useState<'organic' | 'paid'>('organic');
  const [name, setName] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean; copiedId?: string }>();
  const [shareFeedback, setShareFeedback] = useState<{ text: string; error?: boolean }>();
  const [fallbackLink, setFallbackLink] = useState('');
  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timeout = window.setTimeout(() => setFeedback(undefined), 3000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  const number = new Intl.NumberFormat(isAr ? 'ar-EG' : 'en');
  const rate = new Intl.NumberFormat(isAr ? 'ar-EG' : 'en', { style: 'percent', maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeZone: 'Africa/Cairo' });
  const actions = isAr ? ['المشاهدات', 'ضغطات WhatsApp', 'ضغطات الاتصال', 'ضغطات الحجز'] :
    ['Views', 'WhatsApp clicks', 'Call clicks', 'Booking clicks'];
  const campaignActions = [isAr ? 'مرات فتح الرابط' : 'Link opens', ...actions.slice(1)];
  const campaignColumns = isAr ? ['المنصة', 'المصدر', 'نوع التسويق', 'الحملة'] :
    ['Platform', 'Source', 'Marketing type', 'Campaign'];
  const mediumLabel = (value: string) => value === 'paid' ? (isAr ? 'ممول' : 'Paid') : (isAr ? 'مجاني' : 'Organic');
  const campaignPlatform = (item: MarketingCampaign) => item.platformName || platformLabels[item.platform][labelIndex];
  const campaignFields = (item: MarketingCampaign) => [
    campaignPlatform(item), item.sourceName, mediumLabel(item.medium), item.name || '—',
  ];
  const filterOptions = [
    { key: 'platform', values: report.campaigns.map(campaignPlatform) },
    { key: 'source', values: report.campaigns.map(item => item.sourceName) },
    { key: 'medium', values: ['organic', 'paid'] },
    { key: 'name', values: report.campaigns.map(item => item.name || '—') },
  ] as const;
  const matchingCampaigns = report.campaigns.filter(item =>
    (!filters.platform || campaignPlatform(item) === filters.platform) &&
    (!filters.source || item.sourceName === filters.source) &&
    (!filters.medium || item.medium === filters.medium) &&
    (!filters.name || (item.name || '—') === filters.name),
  );

  async function copyCampaign(campaign: MarketingCampaign) {
    const url = shortMarketingLink(publicationOrigin, campaign.id);
    setFeedback(undefined);
    setFallbackLink('');
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ text: isAr ? 'تم نسخ الرابط.' : 'Link copied.', copiedId: campaign.id });
    } catch {
      setFallbackLink(url);
      setFeedback({ text: isAr ? 'تعذّر النسخ التلقائي. انسخ الرابط من الحقل أدناه.' : 'Automatic copying failed. Copy the link from the field below.', error: true });
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || removing) return;
    setFeedback(undefined);
    setFallbackLink('');
    setSaving(true);
    try {
      let created = false;
      const campaign = await createMarketingCampaign(eventId, { platform, platformName, sourceName, medium, name, language: adLanguage }, undefined, status => { created = status === 201; });
      onCampaign(campaign);
      setFormOpen(false);
      setFeedback({ text: created
        ? (isAr ? 'تم إنشاء الرابط التسويقي بنجاح.' : 'Marketing link created successfully.')
        : (isAr ? 'الرابط التسويقي موجود بالفعل.' : 'Marketing link already exists.') });
    } catch (error) {
      let text = isAr ? 'تعذّر إنشاء الرابط. جرّب مرة أخرى.' : 'Could not create the link. Try again.';
      if (error instanceof AdReportLoadError) {
        if (error.code === 'CAMPAIGN_WRITES_DISABLED') text = isAr
          ? 'إنشاء الروابط وحفظها متاح في بيئة التشغيل.' : 'Saving links is available in production.';
        if (error.status === 401 || error.status === 403) text = isAr
          ? 'جلسة الإدارة انتهت. افتح التقرير مرة تانية.' : 'Your admin session expired. Reopen the report.';
        if (error.status === 409) text = isAr
          ? `وصل الإعلان إلى حد ${number.format(campaignLimits.count)} رابطًا.`
          : `This ad reached its limit of ${campaignLimits.count} links.`;
        if (error.status === 404) text = isAr ? 'الإعلان غير متاح للنشر.' : 'This ad is unavailable for publishing.';
        if (error.status === 400) text = isAr ? 'راجع حقول الرابط وأعد المحاولة.' : 'Check the link fields and try again.';
      }
      setFeedback({ text, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function removeLink(link: AdTrackingLink, label: string) {
    if (saving || removing) return;
    const manual = 'campaignId' in link;
    const message = manual
      ? (isAr ? `حذف حملة «${label}»؟ الروابط هتتوقف، ومشاهدات الحملة وضغطاتها هتتمسح من التقرير.`
        : `Delete “${label}”? Both links will stop working and campaign views and clicks will be removed from the report.`)
      : (isAr ? `إيقاف «${label}» لهذا الإعلان؟ كل روابط المشاركة بالطريقة دي هتتوقف، والأرقام السابقة هتفضل في التقرير.`
        : `Disable “${label}” for this ad? All links using this sharing method will stop working. Previous counts will stay in the report.`);
    if (!window.confirm(message)) return;

    const showFeedback = manual ? setFeedback : setShareFeedback;
    showFeedback(undefined);
    if (manual) setFallbackLink('');
    setRemoving(manual ? link.campaignId : link.share);
    try {
      await removeAdTrackingLink(eventId, link);
      if (manual) setFilters(emptyFilters);
      onRemoveLink(link);
      showFeedback({ text: manual
        ? (isAr ? 'تم حذف الحملة وعداداتها وإيقاف روابطها.' : 'Campaign and counts deleted. Links disabled.')
        : (isAr ? 'تم إيقاف روابط المشاركة.' : 'Sharing links disabled.') });
    } catch (error) {
      let text = manual
        ? (isAr ? 'الحذف ما اكتملش. اضغط حذف مرة تانية عشان يكمّل.' : 'Deletion is incomplete. Select Delete again to retry.')
        : (isAr ? 'تعذّر إيقاف الرابط. جرّب مرة أخرى.' : 'Could not disable the link. Try again.');
      if (error instanceof AdReportLoadError) {
        if (error.code === 'CAMPAIGN_WRITES_DISABLED') text = isAr
          ? 'حذف الروابط متاح في بيئة التشغيل.' : 'Deleting links is available in production.';
        if (error.status === 401 || error.status === 403) text = isAr
          ? 'جلسة الإدارة انتهت. افتح التقرير مرة تانية.' : 'Your admin session expired. Reopen the report.';
      }
      showFeedback({ text, error: true });
    } finally {
      setRemoving(undefined);
    }
  }

  return (
    <>
      <section className={section} aria-labelledby="ad-marketing-links">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="ad-marketing-links" className="text-lg font-black">{isAr ? 'الروابط التسويقية' : 'Marketing links'}</h2>
          <button type="button" className={button} aria-expanded={formOpen} onClick={() => setFormOpen(!formOpen)}>
            {isAr ? 'إنشاء رابط تسويقي' : 'Create marketing link'}
          </button>
        </div>
        {formOpen && (
          <form onSubmit={submit} className="grid gap-3 rounded-xl border border-neutral-200 p-3 text-sm sm:grid-cols-2 dark:border-neutral-700">
            <label className="space-y-1">
              <span>{campaignColumns[0]}</span>
              <select className={control} value={platform} onChange={event => setPlatform(event.target.value)}>
                {marketingPlatforms.map(item => <option key={item} value={item}>{platformLabels[item][labelIndex]}</option>)}
              </select>
            </label>
            {platform === 'other' && (
              <label className="space-y-1">
                <span>{isAr ? 'اسم القناة' : 'Channel name'}</span>
                <input className={control} required maxLength={campaignLimits.platform} value={platformName} onChange={event => setPlatformName(event.target.value)} />
              </label>
            )}
            <label className="space-y-1">
              <span>{isAr ? 'اسم المصدر التسويقي' : 'Marketing source name'}</span>
              <input className={control} required maxLength={campaignLimits.source} value={sourceName} onChange={event => setSourceName(event.target.value)} />
            </label>
            <label className="space-y-1">
              <span>{campaignColumns[2]}</span>
              <select className={control} value={medium} onChange={event => setMedium(event.target.value === 'paid' ? 'paid' : 'organic')}>
                <option value="organic">{mediumLabel('organic')}</option>
                <option value="paid">{mediumLabel('paid')}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span>{isAr ? 'اسم الحملة (اختياري)' : 'Campaign name (optional)'}</span>
              <div className="flex gap-2">
                <input className={control} maxLength={campaignLimits.name} value={name} onChange={event => setName(event.target.value)} />
                <button type="button" className={button} onClick={() => setName(eventTitle.slice(0, campaignLimits.name))}>
                  {isAr ? 'اقتراح' : 'Suggest'}
                </button>
              </div>
            </label>
            <div className="sm:col-span-2">
            <button type="submit" className={button} disabled={saving || Boolean(removing)}>
                {saving ? (isAr ? 'جارٍ إنشاء الرابط…' : 'Creating link…') : (isAr ? 'إنشاء الرابط' : 'Create link')}
              </button>
            </div>
          </form>
        )}
        {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.copiedId ? 'sr-only' : feedback.error ? 'text-sm text-red-700 dark:text-red-300' : 'text-sm'}>{feedback.text}</p>}
        {fallbackLink && (
          <input aria-label={isAr ? 'الرابط التسويقي' : 'Marketing link'} className={control} readOnly dir="ltr" value={fallbackLink} onFocus={event => event.target.select()} />
        )}
        {report.campaigns.length === 0 ? (
          <p className="text-sm">{isAr ? 'مفيش روابط تسويقية محفوظة.' : 'No marketing links saved.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="block w-full text-sm md:table md:min-w-[34rem]" aria-labelledby="ad-marketing-links">
              <thead className="hidden md:table-header-group"><tr>{[...campaignColumns, isAr ? 'تاريخ الإنشاء' : 'Created', isAr ? 'الرابط' : 'Link'].map(label => <th className={cell} scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody className="block md:table-row-group">
                {report.campaigns.map(item => (
                  <tr className={compactRow} key={item.id}>
                    {campaignFields(item).map((value, index) => <ReportCell label={campaignColumns[index]} key={index}>{value}</ReportCell>)}
                    <ReportCell label={isAr ? 'تاريخ الإنشاء' : 'Created'}>{date.format(item.createdAt)}</ReportCell>
                    <td className={cell}><div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={feedback?.copiedId === item.id
                          ? 'min-h-10 rounded-lg border border-green-700 bg-green-700 px-3 text-sm font-bold text-white hover:bg-green-800 dark:border-green-600 dark:bg-green-700 dark:hover:bg-green-800'
                          : button}
                        onClick={() => void copyCampaign(item)}
                        disabled={item.deleting || removing === item.id}
                      >
                        {feedback?.copiedId === item.id
                          ? (isAr ? '✓ تم النسخ' : '✓ Copied')
                          : (isAr ? 'نسخ الرابط' : 'Copy link')}
                      </button>
                      <button type="button" className={deleteButton} disabled={saving || Boolean(removing)}
                        onClick={() => void removeLink({ campaignId: item.id }, item.name || item.sourceName)}>
                        {removing === item.id
                          ? (isAr ? 'جارٍ الحذف…' : 'Deleting…')
                          : item.deleting ? (isAr ? 'استكمال الحذف' : 'Resume deletion') : (isAr ? 'حذف' : 'Delete')}
                      </button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className={section} aria-labelledby="ad-marketing-campaigns">
        <h2 id="ad-marketing-campaigns" className="text-lg font-black">{isAr ? 'تقارير الحملات التسويقية' : 'Marketing campaign reports'}</h2>
        <div className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4">
          {filterOptions.map(({ key, values }, index) => (
            <label key={key} className="min-w-0 space-y-1">
              <span>{campaignColumns[index]}</span>
              <select value={filters[key]} className={control} onChange={event => setFilters({ ...filters, [key]: event.target.value })}>
                <option value="">{isAr ? 'الكل' : 'All'}</option>
                {[...new Set(values)].map(value => <option key={value} value={value}>{key === 'medium' ? mediumLabel(value) : value}</option>)}
              </select>
            </label>
          ))}
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{isAr
          ? 'معدل الضغطات يساوي مجموع ضغطات التواصل والاتصال والحجز مقسومًا على مرات فتح الرابط. ممكن يتجاوز ١٠٠٪. الأرقام الأقدم كانت بتتحسب عند ظهور الإعلان. ضغطات الحجز مش حجوزات مؤكدة.'
          : 'Click rate is total contact, call and booking clicks divided by link opens. It may exceed 100%. Older counts were recorded when the ad appeared. Booking clicks are not confirmed bookings.'}</p>
        {matchingCampaigns.length === 0 ? (
          <p className="text-sm">{isAr ? 'مفيش حملات مطابقة.' : 'No matching campaigns.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="block w-full text-sm md:table md:min-w-[48rem]" aria-labelledby="ad-marketing-campaigns">
              <thead className="hidden md:table-header-group"><tr>{[...campaignColumns, ...campaignActions, isAr ? 'معدل الضغطات' : 'Click rate'].map(label => <th className={cell} scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody className="block md:table-row-group">
                {matchingCampaigns.map(item => {
                  const counts = report.campaignCounts[item.id] ?? {};
                  const clicks = (counts.whatsapp ?? 0) + (counts.phone ?? 0) + (counts.booking ?? 0);
                  return (
                    <tr className={compactRow} key={item.id}>
                      {campaignFields(item).map((value, index) => <ReportCell label={campaignColumns[index]} key={index}>{value}</ReportCell>)}
                      {adReportActions.map((action, index) => <ReportCell label={campaignActions[index]} key={action}>{number.format(counts[action] ?? 0)}</ReportCell>)}
                      <ReportCell label={isAr ? 'معدل الضغطات' : 'Click rate'}>{counts.visit ? rate.format(clicks / counts.visit) : '—'}</ReportCell>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className={section} aria-labelledby="ad-natural-reach">
        <h2 id="ad-natural-reach" className="text-lg font-black">{isAr ? 'الانتشار الطبيعي للإعلان' : 'Ad reach from sharing'}</h2>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{isAr
          ? 'الصفوف بتوضح طريقة تجهيز رابط المشاركة على CityEve. المشاهدات بتتحسب لما حد يفتح الرابط ويظهر الإعلان.'
          : 'Rows show how the share link was prepared on CityEve. Views count when someone opens a link and sees the ad.'}</p>
        {shareFeedback && <p role={shareFeedback.error ? 'alert' : 'status'} className={`text-sm ${shareFeedback.error ? 'text-red-700 dark:text-red-300' : 'text-green-700 dark:text-green-300'}`}>{shareFeedback.text}</p>}
        <div className="overflow-x-auto">
          <table className="block w-full text-sm md:table md:min-w-[30rem]" aria-labelledby="ad-natural-reach">
            <thead className="hidden md:table-header-group"><tr>{[isAr ? 'طريقة المشاركة' : 'Sharing method', ...actions, isAr ? 'الروابط' : 'Links'].map(label => <th className={cell} scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody className="block md:table-row-group">
              {shareSources.map(source => (
                <tr className={compactRow} key={source}>
                  <th className={`${cell} col-span-2`} scope="row">{shareLabels[source][labelIndex]}</th>
                  {adReportActions.map((action, index) => <ReportCell label={actions[index]} key={action}>{number.format(report.shareCounts[source]?.[action] ?? 0)}</ReportCell>)}
                  <td className={cell}>
                    {report.disabledShares?.includes(source)
                      ? <span className="text-sm text-neutral-600 dark:text-neutral-300">{isAr ? 'متوقفة' : 'Disabled'}</span>
                      : <button type="button" className={deleteButton} disabled={saving || Boolean(removing)}
                        onClick={() => void removeLink({ share: source }, shareLabels[source][labelIndex])}>
                        {removing === source ? (isAr ? 'جارٍ الإيقاف…' : 'Disabling…') : (isAr ? 'إيقاف الروابط' : 'Disable links')}
                      </button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
