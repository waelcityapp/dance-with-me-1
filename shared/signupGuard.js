export function serializeProfile(profile) {
  return JSON.stringify(profile, (key, value) => key === 'password' ? undefined : value);
}
