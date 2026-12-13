export function isExclusiveAd(event) {
  return event?.createdSource === 'admin' && event.isWeeklyPromo === true;
}

/** Select the banner from the already active, language-visible ads. */
export function selectExclusiveAd(activeEvents) {
  const exclusive = activeEvents.filter(isExclusiveAd);
  return exclusive.find(event => event.position === 1)
    ?? exclusive.sort((a, b) => Date.parse(b.uploadDate) - Date.parse(a.uploadDate))[0];
}

export const minAdDays = 7;
export const maxAdDays = 365;

export function adDisplayTier(event) {
  if (event.adType === 'free') return 2;
  if (event.adType) return event.adType === 'vip' ? 0 : 1;
  return event.isFeatured || (event.position > 0 && event.position < 20) ? 0 : 1;
}

export const defaultAdPricing = {
  vip: { basePrice: 100, extraDayPrice: 20, videoSurchargePercentage: 20 },
  standard: { basePrice: 50, extraDayPrice: 10, videoSurchargePercentage: 10 },
  free: { basePrice: 0, extraDayPrice: 0, videoSurchargePercentage: 0 },
};

export function quoteAd(config, type, days, mediaType) {
  const defaults = defaultAdPricing[type];
  if (!defaults || !Number.isInteger(days) || days < minAdDays || days > maxAdDays || (type === 'free' && days !== minAdDays)) return null;
  const rates = type === 'free' ? defaults : { ...defaults, ...config?.[type] };
  const [basePrice, extraDayRate, videoSurchargePercentage] = [rates.basePrice, rates.extraDayPrice, rates.videoSurchargePercentage].map(Number);
  if ([basePrice, extraDayRate, videoSurchargePercentage].some(value => !Number.isFinite(value) || value < 0)) return null;
  const extraDays = days - minAdDays;
  const extraPrice = extraDays * extraDayRate;
  const subtotal = Math.round((basePrice + extraPrice) * 100) / 100;
  const videoSurcharge = mediaType === 'video' ? Math.round(subtotal * videoSurchargePercentage / 100) : 0;
  return { days, basePrice, extraDayRate, videoSurchargePercentage, extraDays, extraPrice, subtotal, videoSurcharge, total: subtotal + videoSurcharge };
}
