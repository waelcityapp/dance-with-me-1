import { adReportSources, isCampaignId, shareSources } from './adReporting.js';

const storagePrefix = 'cityeve:ad-report:v1:';
const pendingVisitMs = 20_000;

function readState(storage, eventId) {
  try {
    const data = JSON.parse(storage?.getItem(storagePrefix + eventId) ?? 'null');
    const { attribution, seen, pendingVisit, unavailable } = data ?? {};
    return {
      attribution: (
        isCampaignId(attribution?.campaignId) ||
        shareSources.includes(attribution?.share) ||
        adReportSources.includes(attribution?.source)
      ) ? attribution : undefined,
      seen: new Set(Array.isArray(seen) ? seen.filter(item => typeof item === 'string') : []),
      unavailable: new Set(Array.isArray(unavailable) ? unavailable.filter(item => typeof item === 'string') : []),
      pendingVisit: pendingVisit?.until > Date.now() ? pendingVisit : undefined,
    };
  } catch {
    return { seen: new Set(), unavailable: new Set() };
  }
}

function saveState(storage, eventId, state) {
  try {
    storage?.setItem(storagePrefix + eventId, JSON.stringify({
      attribution: state.attribution, seen: [...state.seen], pendingVisit: state.pendingVisit, unavailable: [...state.unavailable],
    }));
  } catch {}
}

function attributionKey(attribution) {
  if (attribution.campaignId) return `campaign:${attribution.campaignId}`;
  if (attribution.share) return `share:${attribution.share}`;
  return attribution.source;
}

/** @param {Storage | undefined} storage
 * @param {(payload: {eventId: string, action: string, source: string, campaignId?: string, share?: string}) => Promise<number>} send
 */
export function createAdReportSession(storage, send) {
  const states = new Map();
  const requests = new Map();

  async function record(eventId, action, source, candidate) {
    if (!states.has(eventId)) states.set(eventId, readState(storage, eventId));
    const state = states.get(eventId);
    const previous = state.attribution;
    const attribution = candidate || previous || { source };
    const key = attributionKey(attribution);
    if (state.unavailable.has(key)) return;
    const visit = action === 'visit';
    if (visit && state.seen.has(key)) {
      // This source was already validated when its view was recorded.
      if (candidate) state.attribution = candidate;
      saveState(storage, eventId, state);
      return;
    }

    if (visit && state.pendingVisit?.key === key && state.pendingVisit.until > Date.now()) return;
    if (visit) {
      // A reload can happen after the keepalive request was sent but before its reply.
      state.pendingVisit = { key, until: Date.now() + pendingVisitMs };
      saveState(storage, eventId, state);
    }

    const payload = { eventId, action, source, ...attribution };
    let status;
    try {
      status = await send(payload);
    } finally {
      if (visit) {
        state.pendingVisit = undefined;
        saveState(storage, eventId, state);
      }
    }
    if (status === 410) {
      // Revoked links must never fall back to a regular visit or interaction.
      state.unavailable.add(key);
      saveState(storage, eventId, state);
      return;
    }
    if (status === 422 && attribution.campaignId) {
      // An invalid link leaves the last accepted source in place.
      const fallback = previous?.campaignId === attribution.campaignId ? { source } : previous || { source };
      state.attribution = fallback;
      saveState(storage, eventId, state);
      return record(eventId, action, source, fallback);
    }
    if (status !== 204) return;

    state.attribution = attribution;
    if (visit) state.seen.add(key);
    saveState(storage, eventId, state);
  }

  return (eventId, action, source, candidate) => {
    // Order events per ad so an unverified campaign cannot capture a queued click.
    const existing = requests.get(eventId);
    const request = existing
      ? existing.then(() => record(eventId, action, source, candidate))
      : record(eventId, action, source, candidate);
    const pending = request.catch(() => {}).finally(() => {
      if (requests.get(eventId) === pending) requests.delete(eventId);
    });
    requests.set(eventId, pending);
    return pending;
  };
}
