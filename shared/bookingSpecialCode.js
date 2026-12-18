// Keep leading zeros. Both the admin form and the approval API use this parser.
export function specialCode(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
  return /^[0-9]{0,32}$/.test(normalized) ? normalized : null;
}
