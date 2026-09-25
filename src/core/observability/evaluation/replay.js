/**
 * replay.js (TASK-014, SPEC §5 DF-FR08/DF-FR12, §8) — honest replay fidelity.
 *
 *   replayCase(goldenCase, { policyId }): ReplayResult
 *
 * Replay is a READ-ONLY, deterministic operation: it materializes the
 * recorded run for the requested policy into canonical envelope records and
 * returns them for static evaluation. It NEVER executes imported content,
 * never calls a model, and never writes to any store — no fs, no clock, no
 * randomness. The same (case, policyId) always produces the same records.
 *
 * Fidelity tags (declared by the case, never inferred):
 *   POLICY    — recorded under the named policy variant; full causal claim
 *               within the recorded episode.
 *   CONTEXT   — recorded context replay (e.g. bundle-sourced evidence);
 *               imported content is inert data, evaluated statically only.
 *   SIMULATED — recorded inputs/versions replayed without a live host;
 *               user acceptance is not observable → quality stays `unknown`
 *               and no full causal effect may be claimed.
 *
 * Compact run encoding (golden fixture format): each record carries the
 * canonical field names plus `dt_ms` — the millisecond offset from the
 * episode start. replayCase materializes `monotonic_ns`, `wall_time_utc`,
 * `record_id`, `trace_id`, `execution_id` and the shared envelope fields
 * deterministically; explicit canonical values always win.
 */

import { SEMANTIC_REGISTRY } from '../schema/registry.js';

export const REPLAY_TAGS = Object.freeze(['POLICY', 'CONTEXT', 'SIMULATED']);

export const REPLAY_LIMITATIONS = Object.freeze({
  POLICY: Object.freeze([]),
  CONTEXT: Object.freeze(['imported_content_static_only']),
  SIMULATED: Object.freeze([
    'recorded_inputs_only',
    'no_user_acceptance_observable',
    'no_full_causal_claim',
  ]),
});

const REPLAY_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const REPLAY_WRITER = 'writer-replay';
const REPLAY_BOOT = 'boot-replay';
const REPLAY_SESSION = 'session-replay';
const REPLAY_PROJECT = 'project-replay';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asTag(value) {
  return REPLAY_TAGS.includes(value) ? value : 'POLICY';
}

/**
 * Resolve the run for `policyId`. `run.same_as` aliases another policy's run
 * (one hop) so identical variants do not duplicate record bytes.
 */
function resolveRun(runs, policyId) {
  if (!isPlainObject(runs)) return null;
  let run = runs[policyId];
  if (isPlainObject(run) && typeof run.same_as === 'string') {
    run = runs[run.same_as];
  }
  return isPlainObject(run) && Array.isArray(run.records) ? run : null;
}

/**
 * Materialize one compact record into a canonical envelope record.
 * Deterministic: ids and clocks derive from (caseId, policyId, index, dt_ms).
 */
function materializeRecord(raw, ctx, index) {
  const record = isPlainObject(raw) ? { ...raw } : {};
  const dtMs = typeof record.dt_ms === 'number' && Number.isFinite(record.dt_ms)
    ? record.dt_ms
    : index;
  delete record.dt_ms;

  if (typeof record.record_type !== 'string') record.record_type = 'fact';
  if (typeof record.schema_version !== 'number') record.schema_version = 1;
  if (typeof record.record_id !== 'string') {
    record.record_id = `rec-${ctx.caseId}-${ctx.policyId}-${String(index + 1).padStart(4, '0')}`;
  }
  if (typeof record.trace_id !== 'string') record.trace_id = ctx.traceId;
  if (typeof record.execution_id !== 'string') record.execution_id = ctx.executionId;
  if (typeof record.session_id !== 'string') record.session_id = REPLAY_SESSION;
  if (typeof record.project_ref !== 'string') record.project_ref = REPLAY_PROJECT;
  if (typeof record.boot_id !== 'string') record.boot_id = REPLAY_BOOT;
  if (typeof record.writer_id !== 'string') record.writer_id = REPLAY_WRITER;
  if (typeof record.sequence !== 'number') record.sequence = index + 1;
  if (typeof record.wall_time_utc !== 'string') {
    record.wall_time_utc = new Date(REPLAY_EPOCH_MS + dtMs).toISOString();
  }
  if (typeof record.monotonic_ns !== 'number') record.monotonic_ns = dtMs * 1e6;
  if (typeof record.importance !== 'string') record.importance = 'normal';
  if (typeof record.privacy_class !== 'string') {
    // Default to the semantic registry's privacy floor so materialized
    // records satisfy the contract; unregistered names fall back to public.
    record.privacy_class = SEMANTIC_REGISTRY[record.semantic_name]?.privacy_class ?? 'public';
  }
  if (!isPlainObject(record.payload)) record.payload = {};
  return record;
}

/**
 * @param {object} goldenCase — golden case with `runs` and optional
 *   `fidelity.tag` / `provenance` / `imported_content`.
 * @param {{ policyId?: string }} [options]
 * @returns {{ ok: true, case_id, tag, limitations, records, provenance }
 *         | { ok: false, reason, case_id, tag, limitations }}
 */
export function replayCase(goldenCase, { policyId } = {}) {
  const caseId = isPlainObject(goldenCase) && typeof goldenCase.case_id === 'string'
    ? goldenCase.case_id
    : 'unknown';
  const tag = asTag(isPlainObject(goldenCase) && goldenCase.fidelity && goldenCase.fidelity.tag);
  const limitations = [...REPLAY_LIMITATIONS[tag]];
  const provenance = isPlainObject(goldenCase) && isPlainObject(goldenCase.provenance)
    ? { ...goldenCase.provenance }
    : {};
  if (provenance.source === 'support_bundle' && !limitations.includes('imported_content_static_only')) {
    limitations.push('imported_content_static_only');
  }

  const fail = (reason) => ({ ok: false, reason, case_id: caseId, tag, limitations });
  if (!isPlainObject(goldenCase)) return fail('invalid_case');
  if (typeof policyId !== 'string' || policyId.length === 0) return fail('missing_policy');

  const run = resolveRun(goldenCase.runs, policyId);
  if (!run) return fail('missing_run');

  const ctx = {
    caseId,
    policyId,
    traceId: `trace-${caseId}-${policyId}`,
    executionId: `exec-${caseId}-${policyId}`,
  };
  const records = run.records.map((raw, index) => materializeRecord(raw, ctx, index));

  return {
    ok: true,
    case_id: caseId,
    tag,
    limitations,
    records,
    provenance: { ...provenance, policy_id: policyId },
  };
}
