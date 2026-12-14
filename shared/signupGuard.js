const day = 86400000;
export function reserveAttempt(storage, now = Date.now()) {
  const key = 'cityeve.signup.attempts.v1';
  let times;
  try { times = JSON.parse(storage.getItem(key) || '[]'); } catch { times = []; }
  const recent = (Array.isArray(times) ? times : [])
    .filter(t => Number.isFinite(t) && t <= now && now - t < day).sort((a,b) => a-b);
  if (recent.length >= 3) return Math.ceil((recent[0] + day - now) / 60000);
  storage.setItem(key, JSON.stringify([...recent, now]));
  return 0;
}

export function serializeProfile(profile) {
  return JSON.stringify(profile, (key, value) => key === 'password' ? undefined : value);
}
