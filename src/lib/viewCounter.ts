// Share one reservation across card, banner, detail dialog and tab reloads.
const memory = new Set<string>();
export function reserveView(key: string, storage?: Storage) {
  const name = 'ce:view:2:' + key;
  if (memory.has(name)) return false;
  try {
    if (storage?.getItem(name)) return false;
    storage?.setItem(name, '1');
  } catch { /* private browsing: keep the in-memory reservation */ }
  memory.add(name);
  return true;
}

export function observeView(element: HTMLElement, onView: () => void, onVisible?: () => void) {
  if (typeof IntersectionObserver === 'undefined') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let visible = false;
  const clear = () => { clearTimeout(timer); timer = undefined; };
  function uncovered() {
    const rect = element.getBoundingClientRect();
    const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
    const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
    const cover = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return !!cover && element.contains(cover);
  }
  function check() {
    if (!visible || document.visibilityState !== 'visible' || !element.isConnected || !uncovered()) return clear();
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      if (document.visibilityState !== 'visible' || !visible || !element.isConnected || !uncovered()) return clear();
      stop();
      onView();
    }, 2000);
  }
  function afterClick() {
    if (visible) requestAnimationFrame(check);
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting && document.visibilityState === 'visible') onVisible?.();
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      check();
    }
  }, { threshold: [0, 0.5] });
  function stop() {
    clear();
    visible = false;
    observer.disconnect();
    document.removeEventListener('visibilitychange', check);
    document.removeEventListener('click', afterClick);
  }
  observer.observe(element);
  document.addEventListener('visibilitychange', check);
  document.addEventListener('click', afterClick);
  return stop;
}
