// Lazy/defensive bridge to storeV2.js (owned by TASK-002).
// Real storeV2.queryRecords performs ensureMigrated auto-migration internally —
// consumers must never call migration themselves; just call this and treat an
// empty result as "fall back to the legacy memory path".

/**
 * loadV2Records(projectRoot) → record[] | []
 * Returns [] when storeV2 is unavailable, disabled upstream, or the v2 store
 * holds no records yet. Callers decide fallback.
 */
export async function loadV2Records(projectRoot, filter = {}) {
  try {
    const storeV2 = await import('./storeV2.js');
    if (typeof storeV2?.queryRecords !== 'function') {
      return [];
    }
    const records = await storeV2.queryRecords(projectRoot, filter);
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}
