// Lazy/defensive bridge to storeV2.js (owned by TASK-002).
// Real storeV2 performs ensureMigrated auto-migration internally —
// consumers must never call migration themselves; just call this and treat a
// non-'ok' state as "fall back to the legacy memory path".

/**
 * loadV2Records(projectRoot, filter) → { state, records }
 * Typed loader states (M01-03): 'ok'|'empty'|'missing'|'corrupt'|'disabled'|
 * 'migrating'. Dynamic-import failure or a missing storeV2 API → 'missing'.
 * Callers decide fallback on non-'ok' states.
 */
export async function loadV2Records(projectRoot, filter = {}) {
  try {
    const storeV2 = await import('./storeV2.js');
    if (typeof storeV2?.queryRecords !== 'function'
      || typeof storeV2?.loadRecordsDetailed !== 'function') {
      return { state: 'missing', records: [] };
    }
    const { state, records, generation } = await storeV2.loadRecordsDetailed(projectRoot);
    const { type, scope, status, projectId } = filter ?? {};
    const filtered = (Array.isArray(records) ? records : []).filter((r) => (
      (type == null || r.type === type)
      && (scope == null || r.scope === scope)
      && (status == null || r.status === status)
      && (projectId == null || r.project_id === projectId)
    ));
    return { state, records: filtered, generation: generation ?? 0 };
  } catch {
    return { state: 'missing', records: [] };
  }
}
