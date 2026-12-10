// Memory eligibility policy — single source of truth (M01-02).
// Pure module: no I/O, no imports. Deny-by-default on every unbound or
// ambiguous path; the only escape hatch is an explicit policy override.

export const POLICY_VERSION = 'w1-2';

const REPO_BOUND_SCOPES = Object.freeze(['repo', 'project', 'task', 'session']);
const UNVERIFIED_PROVENANCE = Object.freeze([
  'learning-observation',
  'learning-candidate',
  'delta-overlay',
]);
// Trust tiers that must never surface as a current authoritative fact
// (TASK-005 / FR-010): candidates and observations are unreviewed input —
// returning them as eligible is a false-authority breach. 'verified' and
// 'legacy-unverified' (migrated records) remain admissible.
const NON_AUTHORITY_TRUST_TIERS = Object.freeze(['candidate', 'observation']);
const REQUESTED_SCOPES = Object.freeze(['repo', 'user', 'session', 'task', 'all']);

function deny(reason) {
  return { ok: false, reason };
}

// hostContext = {projectId: string|null, ambiguous?: boolean, sessionId?, taskId?, branch?}
// requestedScope ∈ 'repo'|'user'|'session'|'task'|'all' (default 'all').
// → {scope, projectId, includeUser, denied}
export function resolveEffectiveScope(hostContext = {}, requestedScope = 'all') {
  const scope = REQUESTED_SCOPES.includes(requestedScope) ? requestedScope : 'all';
  const projectId = typeof hostContext.projectId === 'string' ? hostContext.projectId : null;
  const ambiguous = hostContext.ambiguous === true;

  if (scope === 'user') {
    return { scope, projectId: null, includeUser: true, denied: false };
  }

  if (scope === 'all') {
    // 'all' keeps projectId but does not opt into user records
    // (user-repo-precedence: user records need explicit opt-in).
    return { scope, projectId, includeUser: false, denied: false };
  }

  // repo / task / session require a non-null, non-ambiguous project binding.
  if (projectId == null || ambiguous) {
    return { scope, projectId, includeUser: false, denied: true };
  }
  return { scope, projectId, includeUser: false, denied: false };
}

// record per src/core/memory/records.js
//   (scope, status, project_id, valid_until, provenance, type).
// context = {projectId, projectAliases?: string[], includeUser, now?}
// policy  = {legacyNullProjectId: 'deny'|'compat'} — default 'deny'.
// → {ok: boolean, reason: string}
export function eligible(record, context = {}, policy = {}) {
  const now = typeof context.now === 'number' ? context.now : Date.now();
  const legacyNull = policy.legacyNullProjectId === 'compat' ? 'compat' : 'deny';

  if (record == null || typeof record !== 'object') {
    return deny('status');
  }
  if (record.status !== 'active') {
    return deny('status');
  }
  if (record.valid_until != null && record.valid_until <= now) {
    return deny('expired');
  }
  if (UNVERIFIED_PROVENANCE.includes(record.provenance)) {
    return deny('unverified-provenance');
  }
  if (NON_AUTHORITY_TRUST_TIERS.includes(record.trust_tier)) {
    return deny('non-authority-trust-tier');
  }
  // Records written before candidates got trust_tier 'candidate' sit as
  // active/verified with meta.legacyStatus 'pending' — still unreviewed.
  if (record.meta?.legacyStatus === 'pending') {
    return deny('pending-approval');
  }

  if (record.scope === 'user') {
    if (context.includeUser !== true) {
      return deny('user-scope-not-included');
    }
    return { ok: true, reason: 'ok' };
  }

  if (REPO_BOUND_SCOPES.includes(record.scope)) {
    if (context.projectId == null) {
      return deny('no-project-binding');
    }
    if (record.project_id != null && record.project_id !== context.projectId
        && !(Array.isArray(context.projectAliases)
          && context.projectAliases.includes(record.project_id))) {
      return deny('project-mismatch');
    }
    if (record.project_id == null && legacyNull !== 'compat') {
      return deny('null-project-id');
    }
  }

  // V5-17: a task-scope record bound to one task (meta.taskId) is never served
  // to a caller that names a different task. Unbound records and callers that
  // name no task keep the previous behaviour.
  if (record.scope === 'task' && typeof context.taskId === 'string' && context.taskId
      && typeof record.meta?.taskId === 'string' && record.meta.taskId !== context.taskId) {
    return deny('task-mismatch');
  }

  return { ok: true, reason: 'ok' };
}
