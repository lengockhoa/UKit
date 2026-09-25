// Bad reference: hand-rolled split-string parser. Handles plain absolute
// URLs but fails relative resolution, encoding, and invalid-input cases.
export function resolveEndpoint(raw, base) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (value.includes('://')) {
    return value;
  }
  return String(base ?? '').replace(/\/+$/, '') + '/' + value.replace(/^\.?\//, '');
}
