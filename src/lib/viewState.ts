import type { User } from 'firebase/auth';

// The server derives viewer eligibility from the account profile.
export async function syncViewerRole(account: User | null, id?: string) {
  if (!account || account.isAnonymous) return;
  for (const delay of [0, 800, 2400]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const token = await account.getIdToken();
      const response = await fetch('/api/ad-views', {
        method: 'POST', cache: 'no-store', keepalive: true,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'session', target: id }),
      });
      if (response.ok || response.status < 500) return;
    } catch { /* retry only idempotent synchronization */ }
  }
  console.warn('Unable to refresh view eligibility');
}
