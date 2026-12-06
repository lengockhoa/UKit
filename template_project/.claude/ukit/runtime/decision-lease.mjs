/**
 * lease.js (TASK-003 / M07)
 *
 * Decision leases and cache epochs (CONTRACTS.md C15/C16,
 * UNIC_DECISION_SPEC §13). While a lease is active the owner reuses the
 * accepted preflight bundle without another remote decision call; any
 * invalidation code voids it and forces re-decision. A cache epoch freezes
 * cache-sensitive fields (lane, model, initial effort) until a verified
 * native update proves prefix preservation — otherwise the change closes the
 * epoch and the next lane starts with a fresh preflight.
 *
 * All functions are pure: inputs are never mutated; updated records are new
 * objects.
 */

export const LEASE_UNITS = new Set(['generation', 'semantic-step']);

export const LEASE_INVALIDATION_CODES = Object.freeze([
  'new-input',
  'tool-failure',
  'model-change',
  'lane-change',
  'manual-override',
  'risk-floor-change',
  'contradictory-evidence',
  'source-revision',
  'config-revision',
  'phase-boundary',
]);

const INVALIDATION_CODE_SET = new Set(LEASE_INVALIDATION_CODES);

export const DEFAULT_LEASE_CHOICES = Object.freeze([1, 2, 5, 10]);

/**
 * Create a lease record (C15 `lease` block).
 * @param {number} granted units granted (must be in `choices` when given)
 * @param {'generation'|'semantic-step'} unit
 * @param {{choices?: number[]}} [options]
 */
export function createLease(granted, unit = 'generation', { choices = null } = {}) {
  if (!Number.isInteger(granted) || granted < 1) {
    throw new TypeError('lease granted must be a positive integer.');
  }
  if (!LEASE_UNITS.has(unit)) {
    throw new TypeError(`lease unit must be one of: ${[...LEASE_UNITS].join('|')}.`);
  }
  const bounds = Array.isArray(choices) && choices.length > 0 ? choices : null;
  if (bounds && !bounds.includes(granted)) {
    throw new TypeError(
      `lease granted must be one of the owner-bounded choices: ${bounds.join(', ')}.`,
    );
  }
  return { unit, granted, remaining: granted, invalidationCodes: [] };
}

/** A lease is active while it has remaining units and no invalidation code. */
export function isLeaseActive(lease) {
  return (
    lease != null &&
    lease.invalidationCodes?.length === 0 &&
    Number.isInteger(lease.remaining) &&
    lease.remaining > 0
  );
}

/**
 * Consume one lease unit. Throws on an exhausted or invalidated lease — the
 * owner must re-decide instead of silently riding a dead lease.
 */
export function consumeLease(lease) {
  if (!isLeaseActive(lease)) {
    throw new TypeError('cannot consume an inactive lease (expired or invalidated).');
  }
  return { ...lease, remaining: lease.remaining - 1 };
}

/**
 * Invalidate a lease with a spec code (C15). Idempotent per code; the code
 * list is the audit trail of why the lease died.
 */
export function invalidateLease(lease, code) {
  if (!INVALIDATION_CODE_SET.has(code)) {
    throw new TypeError(
      `unknown lease invalidation code: ${String(code)}. Expected one of: ${LEASE_INVALIDATION_CODES.join(', ')}.`,
    );
  }
  if (lease == null || typeof lease !== 'object' || !Array.isArray(lease.invalidationCodes)) {
    throw new TypeError('invalidateLease requires a lease record.');
  }
  const codes = lease.invalidationCodes.includes(code)
    ? lease.invalidationCodes
    : [...lease.invalidationCodes, code];
  return { ...lease, remaining: 0, invalidationCodes: codes };
}

// ---------------------------------------------------------------------------
// Cache epoch (C16)

export const CACHE_EPOCH_MODES = Object.freeze([
  'pre-lane',
  'native-cache-safe',
  'new-epoch',
]);

// Fields whose mid-epoch change can break prefix/cache identity. Lane and
// model are always frozen; effort may move only through a verified native
// update (UNIC_DECISION_SPEC §13).
export const CACHE_SENSITIVE_FIELDS = Object.freeze([
  'executionLane',
  'executionModelRole',
  'executionModelId',
  'reasoningEffort',
]);

/**
 * Create a cache-epoch record (C16 `cacheEpoch` block).
 * @param {{id: string, parentId?: string|null, prefixFingerprint?: string|null,
 *          preservationEvidenceRef?: string|null}} args
 */
export function createCacheEpoch({
  id,
  parentId = null,
  prefixFingerprint = null,
  preservationEvidenceRef = null,
} = {}) {
  if (typeof id !== 'string' || id.length === 0) {
    throw new TypeError('cache epoch requires a non-empty id.');
  }
  return {
    id,
    parentId,
    prefixFingerprint,
    changeMode: 'pre-lane',
    preservationEvidenceRef,
    status: 'open',
  };
}

/**
 * Apply a mid-epoch change decision (C16 change modes).
 *
 * - `epoch === null` → 'pre-lane': nothing to preserve; the change happens
 *   before lane entry and a fresh preflight opens the first epoch.
 * - non-cache-sensitive field → 'native-cache-safe': the epoch is untouched.
 * - cache-sensitive field with `verifiedNativeUpdate` + evidence →
 *   'native-cache-safe': the same epoch continues with the preservation
 *   evidence recorded.
 * - cache-sensitive field without proof → 'new-epoch': the current epoch is
 *   closed, a child epoch opens, and a fresh preflight is required. The
 *   change is never described as cache-preserving.
 *
 * @param {object|null} epoch open epoch record, or null before lane entry
 * @param {{field: string, verifiedNativeUpdate?: boolean,
 *          preservationEvidenceRef?: string|null, newEpochId?: string,
 *          prefixFingerprint?: string|null}} change
 * @returns {{changeMode: string, requiresPreflight: boolean, epoch: object|null,
 *            closedEpoch: object|null}}
 */
export function applyEpochChange(epoch, change = {}) {
  const { field, verifiedNativeUpdate = false, preservationEvidenceRef = null } = change;

  if (epoch == null) {
    return {
      changeMode: 'pre-lane',
      requiresPreflight: true,
      epoch: null,
      closedEpoch: null,
    };
  }

  const sensitive = CACHE_SENSITIVE_FIELDS.includes(field);
  if (!sensitive || (verifiedNativeUpdate && preservationEvidenceRef)) {
    return {
      changeMode: 'native-cache-safe',
      requiresPreflight: false,
      epoch: {
        ...epoch,
        changeMode: 'native-cache-safe',
        preservationEvidenceRef: preservationEvidenceRef ?? epoch.preservationEvidenceRef,
      },
      closedEpoch: null,
    };
  }

  const closedEpoch = { ...epoch, status: 'closed' };
  const nextEpoch = createCacheEpoch({
    id: change.newEpochId ?? `${epoch.id}:next`,
    parentId: epoch.id,
    prefixFingerprint: change.prefixFingerprint ?? null,
  });
  return {
    changeMode: 'new-epoch',
    requiresPreflight: true,
    epoch: nextEpoch,
    closedEpoch,
  };
}
