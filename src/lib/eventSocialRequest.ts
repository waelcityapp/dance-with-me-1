import type { Auth } from 'firebase/auth';

type Action = 'summary' | 'react' | 'interest' | 'share' | 'people' | 'favorite';
type Payload = { action: Action; eventId: string; edition?: string; value?: string | boolean | null; cursor?: string };

export async function eventSocialRequest(
  auth: Pick<Auth, 'authStateReady' | 'currentUser'>, uid: string | undefined,
  payload: Payload, current = () => true, liveSignal?: AbortSignal,
) {
  // A cached profile can render before Firebase has restored its session.
  if (uid) await auth.authStateReady();
  const reading = payload.action === 'summary';
  const delays = [350, 1000];
  for (let attempt = 0; ; attempt++) {
    if (!current()) return;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const account = auth.currentUser;
    if (uid && account?.uid !== uid) throw Error('Account changed');
    const controller = new AbortController();
    const timeout = reading && !liveSignal ? setTimeout(() => controller.abort(), 12000) : undefined;
    try {
      if (uid && account) {
        headers.Authorization = 'Bearer ' + await account.getIdToken();
        if (auth.currentUser !== account || !current()) throw Error('Account changed');
      }
      const response = await fetch('/api/event-social', {
        method: 'POST', headers, body: JSON.stringify(liveSignal ? { ...payload, live: true } : payload),
        signal: liveSignal ?? controller.signal, keepalive: payload.action === 'share',
      });
      if (liveSignal) return response;
      if (response.ok) return await response.json();
      if (!reading || attempt >= delays.length || ![408, 502, 503, 504, 500].includes(response.status)) {
        throw Error('Event request failed: ' + response.status);
      }
    } catch (error) {
      const transient = error instanceof TypeError || controller.signal.aborted ||
        (error as { code?: string })?.code === 'auth/network-request-failed';
      if (liveSignal || !reading || !transient || attempt >= delays.length) throw error;
    } finally {
      clearTimeout(timeout);
    }
    await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
}
