import type { User } from 'firebase/auth';

// Never send a status, permission, or expiry from the browser. The server
// derives these from its own snapshot. A failed sync cannot undo a saved ad.
export async function syncViewState(account: User | null, action: 'session' | 'sync', id?: string) {
  if (!account || account.isAnonymous) return;
  for (const delay of [0, 800, 2400]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const token = await account.getIdToken();
      const response = await fetch('/api/ad-views', {
        method: 'POST', cache: 'no-store', keepalive: true,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'sync' ? { action, eventId: id } : { action, target: id }),
      });
      if (response.ok || response.status < 500) return;
    } catch { /* retry only idempotent synchronization */ }
  }
  console.warn('Unable to refresh view eligibility');
}
