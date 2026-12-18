// Count letters only. Diacritics, tatweel, digits and separators have no vote.
export function bookingLanguage(name, fallback) {
  let balance = 0;
  for (const char of String(name ?? '').normalize('NFC')) {
    if (!/\p{L}/u.test(char)) continue;
    if (/\p{Script=Arabic}/u.test(char)) balance++;
    else if (/\p{Script=Latin}/u.test(char)) balance--;
  }
  if (balance !== 0) return balance > 0 ? 'ar' : 'en';
  return fallback === 'ar' ? 'ar' : 'en';
}

export function ticketLanguage(booking, siteLanguage) {
  if (booking?.status !== 'approved') return siteLanguage;
  const saved = booking.confirmationLanguage;
  return saved === 'ar' || saved === 'en' ? saved : bookingLanguage(booking.userName, siteLanguage);
}
