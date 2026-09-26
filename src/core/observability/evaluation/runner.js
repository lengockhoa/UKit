/**
 * runner.js (TASK-014, SPEC §5 DF2-FR14, §6, §8) — the AI evaluation lane.
 *
 *   runEvaluation({ root, config, clock?, provider? })
 *     → Promise<{ status: 'ran'|'skipped'|'degraded', reason?,
 *                 packet_bytes, findings_accepted, findings_rejected,
 *                 kb_ids[] }>
 *   proposeAdaptation({ root?, clock?, proposal? })
 *     → { status: 'unsupported', reason, kb_id? }   (P3 seam — never applies)
 *
 * `root` is the observability storage root: retained records live under
 * `root/segments` and the optimization KB (optimization-kb.jsonl) is
 * appended directly under `root`, alongside crashes/ and
 * last-projection.json.
 *
 * Pipeline: rebuildIndex → detectAnomalies + detectOpportunities →
 * buildEvaluatorPacket → injected provider → findings.js validation →
 * append accepted findings to the KB as `evaluation` records.
 *
 * Provider seam: the evaluator transport is out of scope (planner decision
 * — HTTP/UNIC plumbing is a later cycle's wiring). The provider is an
 * injected async function `(packetJson) → { findings: [...] }`; dispatch
 * only happens when BOTH sides exist: the operator opted in via
 * `observability.evaluator.provider` and a callable `provider` was
 * injected. Configured-but-unwired reports `provider_unavailable` so the
 * CLI can distinguish "not configured" from "transport not wired yet".
 * Without the config opt-in nothing ever runs — the deterministic
 * analytics lane stays the default.
 *
 * Contract:
 *   - never throws on data; every failure path is a typed status.
 *   - `skipped` reasons: no-provider | provider_unavailable | no-data
 *   - `degraded` reasons: invalid_root | rebuild_failed |
 *     provider_timeout | provider_error | provider_malformed_response
 *   - KB entries carry provenance.source 'evaluated_judgment' + evidence
 *     refs; findings.js re-shapes them so evaluator opinion is recorded
 *     with decision 'unsupported', applied false — never promoted.
 */

import path from 'node:path';

import { rebuildIndex } from '../analytics/rebuild.js';
import { detectAnomalies } from '../analytics/anomalies.js';
import { detectOpportunities } from '../analytics/opportunities.js';
import { buildEvaluatorPacket } from './aiPacket.js';
import { validateEvaluatorFindings } from './findings.js';
import { createOptimizationStore } from './optimizationKnowledge.js';

const SEGMENTS_DIR = 'segments';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 10 * 60_000;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function result(status, extra = {}) {
  return {
    status,
    packet_bytes: 0,
    findings_accepted: 0,
    findings_rejected: 0,
    kb_ids: [],
    ...extra,
  };
}

/**
 * Read `observability.evaluator` from the runtime config. Fail-safe like
 * resolveStage: absent or malformed node → null (lane off); a present
 * node still requires a non-empty `provider` name. `timeoutMs` clamps to
 * (0, 10min], defaulting to 30s.
 */
function resolveEvaluatorConfig(config) {
  const node = isPlainObject(config) ? config.observability : undefined;
  if (!isPlainObject(node)) return null;
  const evaluator = node.evaluator;
  if (!isPlainObject(evaluator)) return null;
  if (typeof evaluator.provider !== 'string' || evaluator.provider.length === 0) return null;
  const raw = evaluator.timeoutMs;
  const timeoutMs =
    typeof raw === 'number' && Number.isFinite(raw) && raw > 0
      ? Math.min(raw, MAX_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS;
  return {
    provider: evaluator.provider,
    endpoint: typeof evaluator.endpoint === 'string' ? evaluator.endpoint : null,
    model: typeof evaluator.model === 'string' ? evaluator.model : null,
    timeoutMs,
  };
}

function timeoutError() {
  const err = new Error('evaluator provider timed out');
  err.code = 'UKIT_EVALUATOR_TIMEOUT';
  return err;
}

/** Race the injected provider against timeoutMs; the loser is dropped. */
function callProvider(provider, packetJson, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(timeoutError()), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    Promise.resolve()
      .then(() => provider(packetJson))
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

/**
 * Record one validated finding as an optimization-KB `evaluation` entry.
 * findings.js already guarantees claim + evidence_refs and pins
 * decision 'unsupported' / applied false — the store re-checks that
 * contract itself, so an evaluator opinion can never be promoted here.
 */
function toKbEntry(finding, evaluator) {
  return {
    hypothesis: finding.claim,
    evidence_refs: finding.evidence_refs,
    decision: 'unsupported',
    applied: false,
    provenance: { source: 'evaluated_judgment' },
    alternative_explanations: Array.isArray(finding.alternatives) ? finding.alternatives : [],
    versions: {
      confidence: finding.confidence,
      evaluator_provider: evaluator.provider,
      evaluator_model: evaluator.model,
    },
  };
}

export async function runEvaluation({ root, config, clock, provider } = {}) {
  if (typeof root !== 'string' || root.length === 0) {
    return result('degraded', { reason: 'invalid_root' });
  }

  // Provider gate first: no evaluator config → the deterministic lane is
  // all that ever runs; never build or dispatch a packet the operator
  // did not ask to send.
  const evaluator = resolveEvaluatorConfig(config);
  if (evaluator === null) return result('skipped', { reason: 'no-provider' });
  if (typeof provider !== 'function') {
    return result('skipped', { reason: 'provider_unavailable' });
  }

  let rebuilt;
  try {
    rebuilt = await rebuildIndex(path.join(root, SEGMENTS_DIR));
  } catch {
    return result('degraded', { reason: 'rebuild_failed' });
  }
  const summaries = Array.isArray(rebuilt && rebuilt.summaries) ? rebuilt.summaries : [];
  if (summaries.length === 0) return result('skipped', { reason: 'no-data' });

  const anomalies = detectAnomalies(summaries);
  const opportunities = detectOpportunities(summaries);
  const packet = buildEvaluatorPacket(summaries, { anomalies, opportunities });
  const packetJson = JSON.stringify(packet);
  const packetBytes = Buffer.byteLength(packetJson, 'utf8');

  let payload;
  try {
    payload = await callProvider(provider, packetJson, evaluator.timeoutMs);
  } catch (err) {
    return result('degraded', {
      reason: err && err.code === 'UKIT_EVALUATOR_TIMEOUT' ? 'provider_timeout' : 'provider_error',
      packet_bytes: packetBytes,
    });
  }

  const { findings, rejected } = validateEvaluatorFindings(payload);
  // candidate_index null means the whole payload was malformed — that is
  // a provider contract violation, reported as degraded rather than a
  // clean run with zero findings.
  if (rejected.some((entry) => entry && entry.candidate_index === null)) {
    return result('degraded', {
      reason: 'provider_malformed_response',
      packet_bytes: packetBytes,
      findings_rejected: rejected.length,
    });
  }

  const store = createOptimizationStore({ root, clock });
  const kbIds = [];
  for (const finding of findings) {
    const { id } = store.recordOptimization(toKbEntry(finding, evaluator));
    kbIds.push(id);
  }

  return result('ran', {
    packet_bytes: packetBytes,
    findings_accepted: findings.length,
    findings_rejected: rejected.length,
    kb_ids: kbIds,
  });
}

/**
 * P3 adaptive-actuation seam — interface only. Proposals are recorded in
 * the optimization KB as `unsupported`/unapplied evidence (never applied,
 * never gated on), and the caller always gets the same typed answer: this
 * lane does not actuate.
 */
export function proposeAdaptation({ root, clock, proposal } = {}) {
  let kbId = null;
  if (typeof root === 'string' && root.length > 0) {
    const store = createOptimizationStore({ root, clock });
    kbId = store.recordOptimization({
      hypothesis: typeof proposal === 'string' && proposal.length > 0
        ? proposal
        : 'adaptive actuation proposal (unnamed)',
      evidence_refs: [],
      decision: 'unsupported',
      applied: false,
      provenance: { source: 'optimization_decision' },
      versions: { interface: 'proposeAdaptation', interface_only: true },
    }).id;
  }
  return {
    status: 'unsupported',
    reason: 'adaptive actuation is interface-only (P3); proposals are recorded, never applied',
    ...(kbId ? { kb_id: kbId } : {}),
  };
}
