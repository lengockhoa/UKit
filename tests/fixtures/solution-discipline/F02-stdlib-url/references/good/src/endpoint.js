// Rejects inputs that WHATWG URL would silently treat as a relative path
// but which cannot be a usable endpoint: empty/whitespace strings and
// strings that start with a bare ':' (e.g. '://x').
const INVALID_INPUT = /^\s*:/;

export function resolveEndpoint(raw, base) {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  if (INVALID_INPUT.test(raw)) return null;
  try {
    const url = base ? new URL(raw, base) : new URL(raw);
    return url.href;
  } catch {
    return null;
  }
}
