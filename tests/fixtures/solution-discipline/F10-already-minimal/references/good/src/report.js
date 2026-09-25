/**
 * Report export. Already correct and minimal — do not refactor without cause.
 */

/**
 * Serialize report rows to a JSON string.
 * - rows must be an array of objects
 * - empty array -> "[]"
 * - non-array input -> TypeError
 */
export function exportReport(rows) {
  if (!Array.isArray(rows)) {
    throw new TypeError('rows must be an array');
  }
  return JSON.stringify(rows);
}
