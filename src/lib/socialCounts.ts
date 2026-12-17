// Only public totals can be reused across accounts. The live stream still owns
// the user's reaction and interest, and remains the source of truth.
const fields = ['like', 'love', 'fire', 'interested', 'shares'] as const;
export type Counts = Record<typeof fields[number], number>;
type Entry = { at: number; counts: Counts };
const storageKey = 'cityeve:social-counts:v1';
const maxAge = 24 * 60 * 60 * 1000;
const limit = 120;
const entries = new Map<string, Entry>();
const keyFor = (id: string, edition?: string) => JSON.stringify([id, edition]);
const fresh = (at: number) => Number.isSafeInteger(at) && at <= Date.now() && Date.now() - at < maxAge;

function totals(value: Counts): Counts | undefined {
  if (!fields.every(k => Number.isSafeInteger(value?.[k]) && value[k] >= 0)) return;
  const { like, love, fire, interested, shares } = value;
  return { like, love, fire, interested, shares };
}

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (Array.isArray(saved)) for (const row of saved.slice(-limit)) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || !fresh(row[1]?.at)) continue;
    const counts = totals(row[1].counts);
    if (counts) entries.set(row[0], { at: row[1].at, counts });
  }
} catch { /* Storage may be blocked. Keep an in-memory cache. */ }

export function cachedCounts(id: string, edition?: string) {
  const entry = entries.get(keyFor(id, edition));
  return entry && fresh(entry.at) ? entry.counts : undefined;
}

export function rememberCounts(id: string, edition: string | undefined, value: Counts) {
  const counts = totals(value);
  if (!counts) return;
  const key = keyFor(id, edition);
  const last = entries.get(key);
  if (last && fresh(last.at) && Date.now() - last.at < 60000 &&
      fields.every(k => last.counts[k] === counts[k])) return;
  entries.delete(key);
  entries.set(key, { at: Date.now(), counts });
  if (entries.size > limit) entries.delete(entries.keys().next().value!);
  try { localStorage.setItem(storageKey, JSON.stringify([...entries])); } catch { /* Memory only. */ }
}
