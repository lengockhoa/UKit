// Project Intelligence status model (single source of truth). Versioned vocabulary for
// components, claims and snapshots. Legacy values emitted before v1 normalize via normalizeStatus.
// Shipped in the template; src/index/piStatusModel.js re-exports it. Pure, no I/O.

export const STATUS_MODEL_VERSION = 'pi-status-1';
export const STATUSES = Object.freeze(['VERIFIED', 'INFERRED', 'UNVERIFIED', 'UNKNOWN', 'STALE', 'REMOVED']);

// Every string the PI tooling emitted or accepted before pi-status-1 (EVIDENCE_STATUSES + snapshot status).
export const LEGACY_STATUS_MAP = Object.freeze({
  'observed-runtime': 'VERIFIED',
  'test-verified': 'VERIFIED',
  'source-confirmed': 'VERIFIED',
  complete: 'VERIFIED',
  inference: 'INFERRED',
  hypothesis: 'INFERRED',
  'partial-verification': 'UNVERIFIED',
  partial: 'UNVERIFIED',
  'documented-only': 'UNVERIFIED',
  'configured-not-connected': 'UNVERIFIED',
  legacy: 'UNVERIFIED',
  'suspected-dead': 'UNVERIFIED',
  inconsistent: 'STALE',
  unknown: 'UNKNOWN',
  'not-applicable': 'UNKNOWN',
});

// Case-insensitive; new values pass through; anything unrecognised or missing is UNKNOWN (never guessed upward).
export function normalizeStatus(value) {
  if (typeof value !== 'string') return 'UNKNOWN';
  const v = value.trim();
  if (STATUSES.includes(v.toUpperCase())) return v.toUpperCase();
  return LEGACY_STATUS_MAP[v.toLowerCase()] || 'UNKNOWN';
}

// A VERIFIED item whose evidence hash no longer matches the current source is STALE.
// Other statuses are unaffected (they claim no evidence); a missing hash on either side cannot prove staleness.
export function applyStaleness(item, currentEvidenceHash) {
  const status = normalizeStatus(item?.status);
  if (status === 'VERIFIED' && item?.evidenceHash && currentEvidenceHash && item.evidenceHash !== currentEvidenceHash) return 'STALE';
  return status;
}

// Transition for one stable component id between snapshots. before/after null = absent.
export function statusTransition(before, after) {
  const from = before == null ? null : normalizeStatus(before.status ?? before);
  const to = after == null ? 'REMOVED' : normalizeStatus(after.status ?? after);
  return { from, to, changed: from !== to };
}
