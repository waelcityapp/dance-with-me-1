// Event-driven only. Returning to a tab can fire visibilitychange and focus together.
export function watchAdminInbox(refresh: () => Promise<void>) {
  let closed = false;
  let running = false;
  let pendingPush = false;
  let lastSuccess = -Infinity;

  async function request() {
    if (closed || document.hidden || running) return;
    if (!pendingPush && performance.now() - lastSuccess < 1500) return;
    running = true;
    pendingPush = false;
    try {
      await refresh();
      lastSuccess = performance.now();
    } catch {
      // The caller handles auth and UI errors. Allow the next user action to retry.
      lastSuccess = -Infinity;
    } finally {
      running = false;
      // A push can arrive after the server has already taken its snapshot.
      if (pendingPush && !closed && !document.hidden) void request();
    }
  }

  function onMessage(event: MessageEvent) {
    if (event.data?.type !== 'ADMIN_INBOX') return;
    pendingPush = true;
    void request();
  }

  window.addEventListener('focus', request);
  document.addEventListener('visibilitychange', request);
  navigator.serviceWorker?.addEventListener('message', onMessage);
  // Avoid a duplicate mount request during React Strict Mode's setup/cleanup cycle.
  queueMicrotask(request);
  return {
    openBell: request,
    stop() {
      closed = true;
      window.removeEventListener('focus', request);
      document.removeEventListener('visibilitychange', request);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    },
  };
}
