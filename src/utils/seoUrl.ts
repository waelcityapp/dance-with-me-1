/** Public event links and the existing query links open the same event in the app. */
export function requestedEventId(location: Pick<Location, 'pathname' | 'search'> = window.location): string | null {
  const queryId = new URLSearchParams(location.search).get('event');
  if (queryId) return queryId;
  const match = location.pathname.match(/^\/(?:e|event)\/([^/]+)\/?$/);
  try { return match ? decodeURIComponent(match[1]) : null; } catch { return null; }
}

/** The hosted preview shares production Firestore, including legacy counters. */
export function isCityEvePublicHost(hostname: string): boolean {
  return hostname === 'cityeve.online' || hostname === 'www.cityeve.online';
}
