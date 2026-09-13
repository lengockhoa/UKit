/**
 * Existing text helpers. Reuse these; do not re-implement normalization.
 */

/** Unicode NFC + trim + collapse internal whitespace. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ');
}

/** True when the value is null-ish or normalizes to an empty string. */
export function isEmptyText(value) {
  return normalizeText(value) === '';
}
