export const adReportSources = [
  'facebook_paid', 'facebook_organic', 'facebook_unknown',
  'instagram_paid', 'instagram_organic', 'instagram_unknown',
  'meta_paid', 'google', 'chatgpt', 'tiktok', 'internal', 'unknown',
  'campaign_other', 'user_share',
];

/** @type {readonly ('visit' | 'whatsapp' | 'phone' | 'booking')[]} */
export const adReportActions = ['visit', 'whatsapp', 'phone', 'booking'];

export function classifyAdSource(search, referrer) {
  const params = new URLSearchParams(search);
  const source = (params.get('utm_source') || '').toLowerCase().trim();
  const medium = (params.get('utm_medium') || '').toLowerCase().trim();
  let host = '';
  try { host = new URL(referrer).hostname.toLowerCase(); } catch {}
  const from = domain => host === domain || host.endsWith(`.${domain}`);
  const paid = /^(paid(_|-)?social|paid|cpc|ppc|cpm)$/.test(medium);
  const organic = /^(organic(_|-)?social|organic|social)$/.test(medium);
  const social = source === 'fb' ? 'facebook' : source === 'ig' ? 'instagram' : source;
  if (social === 'facebook' || social === 'instagram') return `${social}_${paid ? 'paid' : organic ? 'organic' : 'unknown'}`;
  if (['meta', 'facebook_instagram'].includes(source) && paid) return 'meta_paid';
  if (['chatgpt', 'chatgpt.com'].includes(source) || from('chatgpt.com')) return 'chatgpt';
  if (source === 'tiktok' || from('tiktok.com')) return 'tiktok';
  if (from('facebook.com') || from('fb.com')) return 'facebook_unknown';
  if (from('instagram.com')) return 'instagram_unknown';
  if (!params.has('gclid') && !paid && (source === 'google' || /^((www|m|images)\.)?google\.(com|[a-z]{2}|(?:com|co)\.[a-z]{2})$/.test(host))) return 'google';
  return 'unknown';
}

export const shareSources = ['whatsapp', 'native', 'copy'];
export const marketingPlatforms = [
  'facebook', 'instagram', 'whatsapp', 'tiktok', 'youtube', 'telegram', 'snapchat',
  'google', 'chatgpt', 'email', 'website', 'qr', 'other',
];
export const marketingTypes = ['organic', 'paid'];
export const campaignLimits = Object.freeze({ count: 60, platform: 40, source: 80, name: 80 });
export const campaignParameter = 'ce_campaign';
export const isCampaignId = value => typeof value === 'string' && /^[a-f\d]{32}$/.test(value);

function cleanLabel(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max * 2) return null;
  if (/[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const label = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  return label.length <= max && (label || !required) ? label : null;
}

export function normalizeCampaign(input) {
  if (!input || !marketingPlatforms.includes(input.platform) || !marketingTypes.includes(input.medium)) return null;
  const platformName = input.platform === 'other' ? cleanLabel(input.platformName, campaignLimits.platform, true) : '';
  const sourceName = cleanLabel(input.sourceName, campaignLimits.source, true);
  const name = cleanLabel(input.name ?? '', campaignLimits.name);
  if (platformName === null || sourceName === null || name === null) return null;
  return {
    platform: input.platform, platformName, sourceName, medium: input.medium, name,
    language: input.language === 'en' ? 'en' : 'ar',
  };
}

export function campaignIdentity(campaign) {
  return JSON.stringify([
    campaign.platform, campaign.platformName, campaign.sourceName, campaign.medium, campaign.name,
  ].map(part => part.toLowerCase()));
}

export function campaignReportSource(campaign) {
  const { platform, medium } = campaign;
  if (platform === 'facebook' || platform === 'instagram') return `${platform}_${medium}`;
  if (['google', 'chatgpt', 'tiktok'].includes(platform)) return platform;
  return 'campaign_other';
}

export function eventLink(origin, eventId, language) {
  const url = new URL(`/e/${encodeURIComponent(eventId)}`, origin);
  if (language === 'ar' || language === 'en') url.searchParams.set('lang', language);
  return url;
}

export function marketingLink(origin, eventId, campaign) {
  const url = eventLink(origin, eventId, campaign.language);
  url.searchParams.set('utm_source', campaign.platform === 'other' ? campaign.platformName : campaign.platform);
  url.searchParams.set('utm_medium', campaign.medium);
  if (campaign.name) url.searchParams.set('utm_campaign', campaign.name);
  url.searchParams.set(campaignParameter, campaign.id);
  return url.toString();
}

export function shortMarketingLink(origin, campaignId) {
  if (!isCampaignId(campaignId)) throw new TypeError('Invalid campaign ID');
  const bytes = campaignId.match(/../g).map(byte => String.fromCharCode(parseInt(byte, 16))).join('');
  const code = btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return new URL(`/r/${code}`, origin).toString();
}

export function sharingLink(origin, eventId, language, source) {
  const url = eventLink(origin, eventId, language);
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', 'share');
  return url.toString();
}

export function linkAttribution(search) {
  const params = new URLSearchParams(search);
  if (params.has(campaignParameter)) {
    const values = params.getAll(campaignParameter);
    return values.length === 1 && isCampaignId(values[0])
      ? { campaignId: values[0] }
      : null;
  }
  if (params.getAll('utm_medium').length !== 1 || params.get('utm_medium') !== 'share') return undefined;
  const sources = params.getAll('utm_source');
  if (sources.length !== 1) return null;
  const source = sources[0] === 'x' ? 'native' : sources[0];
  return shareSources.includes(source) ? { share: source } : null;
}
