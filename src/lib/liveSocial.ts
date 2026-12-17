import type { Auth } from 'firebase/auth';
import { eventSocialRequest } from './eventSocialRequest';

import { rememberCounts, type Counts } from './socialCounts';

export type Summary = Counts & { reaction: 'like' | 'love' | 'fire' | null; joined: boolean };
type Listener = (data?: Summary) => void;
type Feed = { eventId: string; edition?: string; listeners: Set<Listener>; last?: Summary; stop: () => void };
const feeds = new Map<string, Feed>();

// A card and its detail view can display the same edition at the same time.
export function publishSelection(channel: string, previous: Summary, saved: Summary) {
  const last = feeds.get(channel)?.last;
  const next = last && last !== previous
    ? { ...last, reaction: saved.reaction, joined: saved.joined } : saved;
  publishSocial(channel, next);
  return next;
}

function publishSocial(channel: string, data: Summary) {
  const feed = feeds.get(channel);
  if (!feed) return;
  feed.last = data;
  rememberCounts(feed.eventId, feed.edition, data);
  feed.listeners.forEach(listener => listener(data));
}

export function subscribeSocial(channel: string, auth: Auth, uid: string | undefined,
  eventId: string, edition: string | undefined, listener: Listener) {
  const existing = feeds.get(channel);
  const feed: Feed = existing ?? { eventId, edition, listeners: new Set(), stop: () => {} };
  feed.listeners.add(listener);
  if (feed.last) listener(feed.last);
  if (!existing) {
    feeds.set(channel, feed);
    const current = () => feeds.get(channel) === feed;
    const payload = { action: 'summary' as const, eventId, edition };
    let retry: ReturnType<typeof setTimeout>, failures = 0;
    let controller: AbortController;
    feed.stop = () => { clearTimeout(retry); controller.abort(); };

    async function connect() {
      controller = new AbortController();
      const signal = controller.signal;
      let watchdog = setTimeout(() => controller.abort(), 15000);
      let received = false;
      const initial = feed.last;
      try {
        const response: Response = await eventSocialRequest(auth, uid, payload, current, signal);
        if (!current()) return;
        if (!response.ok || !response.body) throw Error('Social stream unavailable');
        if (!response.headers.get('content-type')?.includes('application/x-ndjson')) {
          // Inactive editions return the standard empty summary.
          const data = await response.json();
          if (current()) publishSocial(channel, data);
          return;
        }
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = '';
        while (current()) {
          const { value, done } = await reader.read();
          if (!current()) return;
          if (done) break;
          clearTimeout(watchdog);
          watchdog = setTimeout(() => controller.abort(), 45000);
          const lines = (pending + value).split('\n');
          pending = lines.pop()!;
          for (const line of lines) {
            if (!line.trim()) continue;
            const frame = JSON.parse(line);
            // A local mutation may have completed while membership was loading.
            if (!received && feed.last !== initial && feed.last) {
              frame.joined = feed.last.joined;
              frame.reaction = feed.last.reaction;
            }
            publishSocial(channel, { ...feed.last, ...frame });
            received = true;
            failures = 0;
          }
        }
      } catch {
        if (!current()) return;
      } finally {
        clearTimeout(watchdog);
        controller.abort();
      }
      if (!current()) return;
      if (!received && !feed.last) {
        try {
          const summary = await eventSocialRequest(auth, uid, payload, current);
          if (current() && !feed.last) publishSocial(channel, summary);
        } catch { if (current()) feed.listeners.forEach(fn => fn()); }
      }
      if (current()) retry = setTimeout(connect, received ? 1000 : Math.min(60000, 2000 * 2 ** failures++));
    }
    void connect();
  }
  return () => {
    feed.listeners.delete(listener);
    if (!feed.listeners.size && feeds.get(channel) === feed) {
      feeds.delete(channel);
      feed.stop();
    }
  };
}

export function whileVisible(element: HTMLElement, start: () => () => void) {
  let visible = false, paused = false;
  let stop: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function disconnect() {
    clearTimeout(timer);
    timer = undefined;
    stop?.();
    stop = undefined;
  }
  function sync() {
    if (!visible || paused || document.hidden || !navigator.onLine) return disconnect();
    if (!stop && !timer) {
      // Skip rows passing through the viewport during a fast scroll.
      timer = setTimeout(() => { timer = undefined; stop = start(); }, 120);
    }
  }
  const observer = new IntersectionObserver(entries => {
    const entry = entries[entries.length - 1];
    visible = entry.isIntersecting && entry.intersectionRatio > 0;
    sync();
  }, { threshold: [0, 0.001] });
  const hide = () => { paused = true; disconnect(); };
  const show = () => { paused = false; sync(); };
  observer.observe(element);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  return () => {
    hide();
    observer.disconnect();
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', show);
    window.removeEventListener('online', sync);
    window.removeEventListener('offline', sync);
  };
}
