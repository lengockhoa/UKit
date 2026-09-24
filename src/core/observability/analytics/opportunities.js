/**
 * opportunities.js (TASK-012, SPEC §5 DF-FR09/DF-FR12, §8) — hypothesis backlog.
 *
 *   detectOpportunities(summaries): Opportunity[]
 *
 * Groups TraceSummaries by structural fingerprint, stratifies each cluster
 * into cohorts, and ranks optimization CANDIDATES by measured critical-path
 * impact — never by largest standalone duration. Output is a hypothesis
 * backlog for human/evaluator review (TASK-013 persists it); nothing here
 * may auto-modify router, memory, or runtime config.
 *
 * Opportunity = {
 *   id, fingerprint, frequency, cohorts[],
 *   estimated_savings: { value, method },
 *   quality_risk, coverage, evidence_refs[], trace_refs[],
 *   confounded, status: 'hypothesis' | 'inconclusive'
 * }
 *
 * Honesty rules (SPEC §7/§12):
 *   - Savings are measured, not asserted: only the critical-path-attributable
 *     duration of pattern spans is claimed, and the `method` field says how.
 *   - A cluster below MIN_COHORT_TRACES or containing any trace with
 *     telemetry_complete=false is `inconclusive`: no improvement claim is
 *     populated and it never ranks above a conclusive item.
 *   - A cluster mixing cohort keys (model/version) is `confounded: true` —
 *     Simpson's-paradox guard: only per-cohort numbers are trustworthy, the
 *     aggregate is flagged, and it ranks below unconfounded items.
 *   - Every evidence ref must resolve to a real record ID carried by the
 *     input summaries; a pattern span with no resolvable refs is a contract
 *     violation → TypeError, never a dangling citation.
 */

import { computeFingerprint } from './fingerprints.js';

export const MIN_COHORT_TRACES = 3;

const QUALITY_RISK = Object.freeze({
  dropped: 'high',
  failure: 'high',
  retry: 'medium',
  'cache-miss': 'medium',
  clean: 'low',
});

const SAVINGS_METHOD = 'critical_path_attributed_ms';
const NO_CLAIM_METHOD = 'none — insufficient coverage';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Recompute the causal critical path over a summary's spans (same rules as
 * summarizeTrace) and return the set of span_ids that lie on it. A node is
 * on the path when its own measured duration is the winning contribution,
 * or when the winning contribution flows through one of its children.
 */
function criticalPathSpanIds(summary) {
  const spans = summary.spans.filter(isPlainObject);
  const byId = new Map(spans.map((s) => [s.span_id, s]));
  const children = new Map();
  const roots = [];
  for (const span of spans) {
    if (typeof span.parent_span_id === 'string' && byId.has(span.parent_span_id)) {
      const list = children.get(span.parent_span_id) || [];
      list.push(span);
      children.set(span.parent_span_id, list);
    } else {
      roots.push(span);
    }
  }

  const memo = new Map();
  function pathOf(span) {
    if (memo.has(span.span_id)) return memo.get(span.span_id);
    let best = typeof span.duration_ms === 'number' ? span.duration_ms : null;
    let minStart = Infinity;
    let maxEnd = -Infinity;
    for (const kid of children.get(span.span_id) || []) {
      const kidPath = pathOf(kid);
      if (kidPath !== null && (best === null || kidPath > best)) best = kidPath;
      if (typeof kid.start_ns === 'number' && typeof kid.end_ns === 'number') {
        if (kid.start_ns < minStart) minStart = kid.start_ns;
        if (kid.end_ns > maxEnd) maxEnd = kid.end_ns;
      }
    }
    if (maxEnd >= minStart) {
      const extent = (maxEnd - minStart) / 1e6;
      if (best === null || extent > best) best = extent;
    }
    memo.set(span.span_id, best);
    return best;
  }

  const onPath = new Set();
  function mark(span) {
    const kids = children.get(span.span_id) || [];
    const own = typeof span.duration_ms === 'number' ? span.duration_ms : null;
    let bestKid = null;
    let bestKidPath = null;
    let minStart = Infinity;
    let maxEnd = -Infinity;
    for (const kid of kids) {
      const kidPath = pathOf(kid);
      if (kidPath !== null && (bestKidPath === null || kidPath > bestKidPath)) {
        bestKidPath = kidPath;
        bestKid = kid;
      }
      if (typeof kid.start_ns === 'number' && typeof kid.end_ns === 'number') {
        if (kid.start_ns < minStart) minStart = kid.start_ns;
        if (kid.end_ns > maxEnd) maxEnd = kid.end_ns;
      }
    }
    const extent = maxEnd >= minStart ? (maxEnd - minStart) / 1e6 : null;
    const winner = pathOf(span);
    if (winner === null) return;
    onPath.add(span.span_id);
    // Deterministic precedence on ties: own duration, then child path,
    // then wall-clock extent (which marks every measured child).
    if (own !== null && own === winner) return;
    if (bestKid !== null && bestKidPath === winner) {
      mark(bestKid);
      return;
    }
    if (extent !== null && extent === winner) {
      for (const kid of kids) {
        if (typeof kid.start_ns === 'number' && typeof kid.end_ns === 'number') mark(kid);
      }
    }
  }

  for (const root of roots) mark(root);
  return onPath;
}

/** The single largest measured NON-ROOT span — the candidate for patterns
 *  that are not attributable to a specific span kind (clean, cache-miss,
 *  dropped). A root span's duration is the trace's own denominator: claiming
 *  it as savings would double-count its children and assert the whole
 *  episode is waste. Falls back to the dominant root only when the trace
 *  has no measured child spans at all. */
function dominantSpan(summary) {
  let best = null;
  let bestRoot = null;
  for (const span of summary.spans) {
    if (!isPlainObject(span) || typeof span.duration_ms !== 'number') continue;
    if (typeof span.parent_span_id === 'string' && span.parent_span_id.length > 0) {
      if (best === null || span.duration_ms > best.duration_ms) best = span;
    } else if (bestRoot === null || span.duration_ms > bestRoot.duration_ms) {
      bestRoot = span;
    }
  }
  return best || bestRoot;
}


/**
 * Spans that embody the fingerprint's pattern. Savings are claimed only for
 * pattern spans that also lie on the critical path — an expensive parallel
 * branch contributes zero.
 */
function patternSpans(summary, kind) {
  const spans = summary.spans.filter(isPlainObject);
  switch (kind) {
    case 'retry':
      return spans.filter((s) => Number.isInteger(s.attempt_index) && s.attempt_index > 1);
    case 'failure':
      return spans.filter((s) => s.status === 'failed');
    default: {
      const dominant = dominantSpan(summary);
      return dominant ? [dominant] : [];
    }
  }
}

function recordRefsOf(span) {
  const refs = [];
  if (typeof span.start_record_id === 'string' && span.start_record_id.length > 0) {
    refs.push(span.start_record_id);
  }
  if (typeof span.end_record_id === 'string' && span.end_record_id.length > 0) {
    refs.push(span.end_record_id);
  }
  return refs;
}

/** Cohort key: model-span operation (the version axis adapters emit) plus
 *  the metric version that produced the summary. */
function cohortKeyOf(summary) {
  const modelOps = new Set();
  for (const span of summary.spans) {
    if (isPlainObject(span) && span.family === 'model' && typeof span.operation === 'string') {
      modelOps.add(span.operation);
    }
  }
  const model = modelOps.size === 1 ? [...modelOps][0] : modelOps.size === 0 ? 'unknown' : 'mixed';
  const version = typeof summary.metric_version === 'string' ? summary.metric_version : 'unknown';
  return `${model}|${version}`;
}

function savingsOf(summary, kind, onPath) {
  let total = 0;
  for (const span of patternSpans(summary, kind)) {
    if (onPath.has(span.span_id) && typeof span.duration_ms === 'number') {
      total += span.duration_ms;
    }
  }
  return total;
}

export function detectOpportunities(summaries) {
  if (!Array.isArray(summaries)) {
    throw new TypeError('detectOpportunities: summaries must be an array of TraceSummary');
  }
  for (const summary of summaries) {
    if (!isPlainObject(summary) || !Array.isArray(summary.spans)) {
      throw new TypeError('detectOpportunities: each summary must be a TraceSummary object with a spans array');
    }
  }

  // Cluster by structural fingerprint.
  const clusters = new Map();
  for (const summary of summaries) {
    const fingerprint = computeFingerprint(summary);
    let cluster = clusters.get(fingerprint.hash);
    if (!cluster) {
      cluster = { fingerprint, summaries: [] };
      clusters.set(fingerprint.hash, cluster);
    }
    cluster.summaries.push(summary);
  }

  const opportunities = [];
  for (const cluster of clusters.values()) {
    const { fingerprint } = cluster;
    const kind = fingerprint.kind;

    const traceRefs = [];
    const evidenceRefs = [];
    const cohortsByKey = new Map();
    let sampled = 0;
    let totalSavings = 0;

    for (const summary of cluster.summaries) {
      if (typeof summary.trace_id === 'string') traceRefs.push(summary.trace_id);
      if (summary.telemetry_complete !== true) sampled += 1;

      const onPath = criticalPathSpanIds(summary);
      const savings = savingsOf(summary, kind, onPath);
      totalSavings += savings;

      const refs = [];
      for (const span of patternSpans(summary, kind)) {
        refs.push(...recordRefsOf(span));
      }
      if (refs.length === 0) {
        throw new TypeError(
          `detectOpportunities: dangling evidence — pattern spans of trace ` +
            `${summary.trace_id ?? 'unknown'} carry no resolvable record IDs`
        );
      }
      evidenceRefs.push(...refs);

      const key = cohortKeyOf(summary);
      let cohort = cohortsByKey.get(key);
      if (!cohort) {
        cohort = { key, traces: 0, sampled: 0, estimated_savings: { value: 0, method: SAVINGS_METHOD } };
        cohortsByKey.set(key, cohort);
      }
      cohort.traces += 1;
      if (summary.telemetry_complete !== true) cohort.sampled += 1;
      cohort.estimated_savings.value += savings;
    }

    const cohorts = [...cohortsByKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const confounded = cohorts.length > 1;
    const inconclusive = cluster.summaries.length < MIN_COHORT_TRACES || sampled > 0;

    const coverage = {
      traces: cluster.summaries.length,
      telemetry_complete: cluster.summaries.length - sampled,
      sampled,
      min_traces: MIN_COHORT_TRACES,
    };

    const estimated_savings = inconclusive
      ? { value: null, method: NO_CLAIM_METHOD }
      : { value: totalSavings, method: SAVINGS_METHOD };
    if (inconclusive) {
      for (const cohort of cohorts) {
        cohort.estimated_savings = { value: null, method: NO_CLAIM_METHOD };
      }
    }

    opportunities.push({
      id: `opp-${fingerprint.hash}`,
      fingerprint,
      frequency: cluster.summaries.length,
      cohorts,
      estimated_savings,
      quality_risk: QUALITY_RISK[kind] || 'low',
      coverage,
      evidence_refs: [...new Set(evidenceRefs)].sort(),
      trace_refs: traceRefs.sort(),
      confounded,
      status: inconclusive ? 'inconclusive' : 'hypothesis',
      metric_version: fingerprint.metric_version,
    });
  }

  // Rank: conclusive first, then confounded, then inconclusive; within a
  // tier by measured savings (null last), then id for determinism.
  const rank = (opp) => (opp.status === 'inconclusive' ? 2 : opp.confounded ? 1 : 0);
  opportunities.sort((a, b) => {
    const dr = rank(a) - rank(b);
    if (dr !== 0) return dr;
    const av = a.estimated_savings.value;
    const bv = b.estimated_savings.value;
    const ds = (bv === null ? -1 : bv) - (av === null ? -1 : av);
    if (ds !== 0) return ds;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return opportunities;
}
