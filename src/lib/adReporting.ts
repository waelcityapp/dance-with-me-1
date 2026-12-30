import { useEffect } from 'react';
import { classifyAdSource, linkAttribution } from '../../shared/adReporting.js';
import { createAdReportSession } from '../../shared/adReportSession.js';
import { isCampaignLanding, requestedEventId } from '../utils/seoUrl';
import { auth } from './firebase';

type Action = 'visit' | 'whatsapp' | 'phone' | 'booking';
type ActionCounts = Partial<Record<Action, number>>;

let recordInSession: ReturnType<typeof createAdReportSession> | undefined;

let temporaryGuest: string | undefined;
function bookingGuest() {
  const key = 'cityeve.bookingGuest';
  try {
    const current = localStorage.getItem(key);
    if (current) return current;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch { return temporaryGuest ??= globalThis.crypto?.randomUUID?.(); }
}

function getSessionStorage() {
  try { return window.sessionStorage; } catch { return undefined; }
}

export function recordAdReportAction(eventId: string, action: Action) {
  const landingEventId = requestedEventId();
  const referrer = document.referrer;
  const fromCityEve = referrer.startsWith(`${window.location.origin}/`);
  const search = window.location.search;
  const landing = landingEventId === eventId;
  const tracking = landing ? linkAttribution(search) : undefined;
  const params = new URLSearchParams(search);
  const utmSource = landing && tracking === undefined && params.has('utm_source')
    ? classifyAdSource(search, '') : 'unknown';
  const explicitSource = utmSource === 'unknown' ? undefined : { source: utmSource };
  const fallback = (landingEventId && !landing) || fromCityEve
    ? 'internal'
    : classifyAdSource(tracking === undefined ? search : '', referrer);

  recordInSession ??= createAdReportSession(getSessionStorage(), async payload => {
    await auth.authStateReady();
    const user = auth.currentUser;
    const token = await user?.getIdToken();
    if (auth.currentUser !== user) return 401;
    const response = await fetch('/api/ad-report', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      keepalive: true,
      body: JSON.stringify({ ...payload, guestId: !user && payload.action === 'booking' ? bookingGuest() : undefined, requestId: globalThis.crypto?.randomUUID?.() }),
    });
    return response.status;
  });
  void recordInSession(eventId, action, fallback, tracking ?? explicitSource);
}

export function useCampaignLinkOpen(enabled: boolean) {
  useEffect(() => {
    const location = window.location;
    if (!enabled || !isCampaignLanding(location)) return;
    const eventId = requestedEventId(location);
    if (!eventId) return;

    const recordWhenVisible = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', recordWhenVisible);
      recordAdReportAction(eventId, 'visit');
    };
    document.addEventListener('visibilitychange', recordWhenVisible);
    recordWhenVisible();
    return () => document.removeEventListener('visibilitychange', recordWhenVisible);
  }, [enabled]);
}

export class AdReportLoadError extends Error {
  constructor(public readonly status: number, public readonly code?: string) {
    super('Ad report request did not succeed');
  }
}

export interface MarketingCampaignInput {
  platform: string;
  platformName: string;
  sourceName: string;
  medium: 'organic' | 'paid';
  name: string;
  language: 'ar' | 'en';
}
export interface MarketingCampaign extends MarketingCampaignInput {
  id: string;
  createdAt: number;
  deleting?: boolean;
}
export type AdTrackingLink = { campaignId: string } | { share: string };

export interface AdReport {
  totals: Record<string, number>;
  regions: Record<string, Record<string, number>>;
  campaigns: MarketingCampaign[];
  campaignCounts: Record<string, ActionCounts>;
  shareCounts: Record<string, ActionCounts>;
  disabledShares?: string[];
}

export async function adminReportRequest<T>(body: object, signal?: AbortSignal, onSuccess?: (status: number) => void): Promise<T> {
  await auth.authStateReady();
  signal?.throwIfAborted();
  const user = auth.currentUser;
  if (!user) throw new AdReportLoadError(401);
  const send = async (refresh = false) => {
    const token = await user.getIdToken(refresh);
    // POST keeps private report responses outside the PWA's GET cache.
    return fetch('/api/ad-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal,
    });
  };

  let response = await send();
  if (response.status === 401 && auth.currentUser === user) response = await send(true);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new AdReportLoadError(response.status, error?.error);
  }
  const data: T = await response.json();
  onSuccess?.(response.status);
  return data;
}

export async function loadAdReport(eventId: string, days: number, signal: AbortSignal): Promise<AdReport> {
  const { totals, regions = {}, campaigns = [], campaignCounts = {}, shareCounts = {}, disabledShares = [] } =
    await adminReportRequest<AdReport>({ eventId, action: 'summary', days }, signal);
  return { totals, regions, campaigns, campaignCounts, shareCounts, disabledShares };
}

export function createMarketingCampaign(eventId: string, campaign: MarketingCampaignInput, signal?: AbortSignal, onSuccess?: (status: number) => void) {
  return adminReportRequest<MarketingCampaign>({ eventId, action: 'create_campaign', campaign }, signal, onSuccess);
}

export function removeAdTrackingLink(eventId: string, link: AdTrackingLink) {
  const action = 'campaignId' in link ? 'delete_campaign' : 'disable_share';
  return adminReportRequest<AdTrackingLink>({ eventId, action, ...link });
}
