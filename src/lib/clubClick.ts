import { auth } from './firebase';

export function guestId() {
  const key = 'cityeve:club:guest';
  const id = crypto.randomUUID();
  try {
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    localStorage.setItem(key, id);
  } catch { /* Private browsing may disable storage. */ }
  return id;
}

export async function clubClick(event: React.MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button > 1) return;
  const here = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0;
  const url = event.currentTarget.href.includes('src=') ? event.currentTarget.href : event.currentTarget.href+'&src=cityeve';
  if (here) event.preventDefault();
  else if (!event.currentTarget.href.includes('src=')) event.currentTarget.href=url;
  const send = async () => {
    await auth.authStateReady();
    const user = auth.currentUser;
    const headers = new Headers({ 'X-Club-Action': 'click' });
    if (user && !user.isAnonymous) headers.set('Authorization', 'Bearer ' + await user.getIdToken());
    else headers.set('X-Club-Guest', guestId());
    void fetch('/api/club', { method: 'POST', headers, keepalive: true }).catch(() => {});
  };
  try {
    await Promise.race([send().catch(() => {}), new Promise(resolve => setTimeout(resolve, 350))]);
  } finally {
    if (here) location.assign(url);
  }
}
