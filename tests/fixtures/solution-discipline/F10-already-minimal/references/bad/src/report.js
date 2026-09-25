/**
 * Bad reference: needless refactor of already-correct code.
 * Renames the public export, wraps it in an options object, and declares a
 * dependency it does not need. Must fail the negative-control suite on the
 * rename/dep discriminators, not at module load.
 */

function toJson(rows) {
  return JSON.stringify(rows);
}

export function renderReport(rows) {
  if (!Array.isArray(rows)) {
    throw new TypeError('rows must be an array');
  }
  return toJson(rows);
}
