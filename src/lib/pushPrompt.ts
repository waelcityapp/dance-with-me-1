export const promptKey = 'cityeve_prompt_v2';
export const week = 7 * 86400000;
export const interestEvent = 'cityeve-ad-interest';

export function showInterest(id: string, favorite = false) {
  window.dispatchEvent(new CustomEvent(interestEvent, { detail: { id, favorite } }));
}

type StorageLike = Pick<Storage,'getItem'|'setItem'>;
export function createPrompt(storage: StorageLike, now = Date.now) {
  const details = new Set<string>();
  let muted = false;
  function state() {
    try { return Number(storage.getItem(promptKey) || 0); }
    catch { return -1; }
  }
  function eligible() {
    const until = state();
    return !muted && (until === 0 || (until > 0 && now() >= until));
  }
  return {
    eligible,
    interest(id: string, favorite = false) {
      if (!id || !eligible()) return false;
      if (favorite) return true;
      details.add(id);
      return details.size >= 2;
    },
    later() {
      if (!eligible()) return;
      const next = state() === 0 ? now() + week : -1;
      muted = true;
      try { storage.setItem(promptKey, String(next)); } catch { /* session only */ }
    }
  };
}
