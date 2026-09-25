/**
 * perturbation.js (TASK-002, SPEC §2 G5-FR06/G5-FR07) — synthetic mutation harness.
 *
 *   mutateSummaries(summaries, { seed, plan? }) → { summaries, manifest }
 *   detectPerturbations(mutatedSummaries, baselineSummaries, manifest)
 *     → { injected, detected, missed[], details[] }
 *
 * Pure module: no fs, no clock, no unseeded randomness (mulberry32, same
 * construction as the bench corpus generator). Mutations edit TraceSummary
 * structures so the downstream pipeline sees a genuinely different trace;
 * detection is measured through the REAL computeFingerprint /
 * detectOpportunities path — never from the manifest alone.
 *
 * Mutation kinds (MUTATION_KINDS):
 *   drop_record          — removes a span and raises drops.dropped_count>0
 *   retry_inflation      — adds an attempt_index>1 model span and raises retries
 *   cache_miss_spike     — adds cache misses (cache.observed, hit_rate recomputed)
 *   orphan_span          — rewrites parent_span_id to an absent id
 *   telemetry_incomplete — flips telemetry_complete=false
 *
 * Detection rule (per manifest entry): the mutated trace is detected when its
 * fingerprint kind/count diverges from its own baseline, OR — once the trace
 * is proven changed (hash divergence) — its opportunity cluster reports
 * `inconclusive` (the honesty path telemetry_incomplete relies on) or a
 * non-clean pattern. An unmutated trace claimed in the manifest cannot be
 * detected: hash-identical traces have nothing to report.
 */

import { computeFingerprint } from '../analytics/fingerprints.js';
import { detectOpportunities } from '../analytics/opportunities.js';

export const MUTATION_KINDS = Object.freeze([
  'drop_record',
  'retry_inflation',
  'cache_miss_spike',
  'orphan_span',
  'telemetry_incomplete',
]);

// Deterministic PRNG (mulberry32) — identical construction to the bench corpus.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Candidate indices for a kind — a mutation must produce a genuinely
 * different trace, so kinds with preconditions filter to eligible traces.
 * Prefers traces not already mutated by this call.
 */
function candidateIndices(mutated, kind, used) {
  const eligible = mutated
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => {
      if (!isPlainObject(s) || !Array.isArray(s.spans) || s.spans.length === 0) return false;
      if (kind === 'telemetry_incomplete') return s.telemetry_complete === true;
      return true;
    })
    .map(({ idx }) => idx);
  const fresh = eligible.filter((idx) => !used.has(idx));
  return fresh.length > 0 ? fresh : eligible;
}

function ensureCounters(summary) {
  if (!isPlainObject(summary.retries)) summary.retries = {};
  if (!isPlainObject(summary.drops)) summary.drops = {};
  if (!isPlainObject(summary.drops.by_reason)) summary.drops.by_reason = {};
  if (!isPlainObject(summary.cache)) summary.cache = {};
  if (!isPlainObject(summary.coverage)) summary.coverage = {};
}
const MUTATORS = {
  drop_record(summary) {
    const idx = summary.spans.findIndex(
      (s) => typeof s.parent_span_id === 'string' && s.parent_span_id.length > 0,
    );
    const i = idx >= 0 ? idx : 0;
    const removed = summary.spans.splice(i, 1)[0] || null;
    summary.drops.events = num(summary.drops.events) + 1;
    summary.drops.dropped_count = num(summary.drops.dropped_count) + 1;
    summary.drops.by_reason.synthetic_drop = num(summary.drops.by_reason.synthetic_drop) + 1;
    summary.telemetry_complete = false;
    summary.coverage.spans = summary.spans.length;
    return { removed_span_id: removed ? removed.span_id : null };
  },

  retry_inflation(summary) {
    const model =
      summary.spans.find((s) => s.family === 'model') ||
      summary.spans[summary.spans.length - 1] ||
      null;
    const maxAttempt = summary.spans.reduce(
      (m, s) => (Number.isInteger(s.attempt_index) ? Math.max(m, s.attempt_index) : m),
      0,
    );
    const attemptIndex = Math.max(2, maxAttempt + 1);
    const clone = {
      ...(model || {
        parent_span_id: null,
        family: 'model',
        operation: null,
        status: 'completed',
        duration_ms: 0,
      }),
      span_id: `${model ? model.span_id : 'span'}-retry${attemptIndex}`,
      attempt_index: attemptIndex,
      status: 'completed',
      start_record_id: `rec-${summary.trace_id}-retry${attemptIndex}-start`,
      end_record_id: `rec-${summary.trace_id}-retry${attemptIndex}-end`,
    };
    summary.spans.push(clone);
    summary.retries.retries = num(summary.retries.retries) + 1;
    summary.retries.model_attempts = num(summary.retries.model_attempts) + 1;
    summary.coverage.spans = summary.spans.length;
    return { added_attempt_span: clone.span_id, attempt_index: attemptIndex };
  },

  cache_miss_spike(summary, rand) {
    const added = 2 + Math.floor(rand() * 3); // 2..4 misses
    summary.cache.observed = true;
    summary.cache.hits = num(summary.cache.hits);
    summary.cache.misses = num(summary.cache.misses) + added;
    const lookups = summary.cache.hits + summary.cache.misses;
    summary.cache.hit_rate = lookups > 0 ? summary.cache.hits / lookups : null;
    return { misses_added: added };
  },

  orphan_span(summary) {
    const idx = summary.spans.findIndex(
      (s) => typeof s.parent_span_id === 'string' && s.parent_span_id.length > 0,
    );
    const i = idx >= 0 ? idx : 0;
    const target = summary.spans[i];
    const previous = target.parent_span_id ?? null;
    target.parent_span_id = `absent-${target.span_id}`;
    summary.coverage.orphan_spans = num(summary.coverage.orphan_spans) + 1;
    return { span_id: target.span_id, previous_parent: previous };
  },

  telemetry_incomplete(summary) {
    const previous = summary.telemetry_complete;
    summary.telemetry_complete = false;
    return { previous_telemetry_complete: previous };
  },
};

/**
 * @param {Array<object>} summaries — baseline TraceSummary objects (not mutated).
 * @param {{ seed?: number, plan?: Array<{kind:string}> }} [options]
 *   plan defaults to one mutation per MUTATION_KINDS entry.
 * @returns {{ summaries: Array<object>, manifest: Array<object> }}
 *   manifest entries: { mutation_id, trace_id, kind, detail }.
 */
export function mutateSummaries(summaries, { seed = 42, plan } = {}) {
  if (!Array.isArray(summaries)) {
    throw new TypeError('mutateSummaries: summaries must be an array of TraceSummary');
  }
  const effectivePlan = Array.isArray(plan) ? plan : MUTATION_KINDS.map((kind) => ({ kind }));
  for (const entry of effectivePlan) {
    if (!isPlainObject(entry) || !MUTATION_KINDS.includes(entry.kind)) {
      throw new TypeError(
        `mutateSummaries: plan entries need kind ∈ {${MUTATION_KINDS.join(', ')}}`,
      );
    }
  }

  const rand = mulberry32(seed);
  const mutated = summaries.map((s) => JSON.parse(JSON.stringify(s)));
  const manifest = [];
  const used = new Set();

  effectivePlan.forEach((entry, i) => {
    const pickFrom = candidateIndices(mutated, entry.kind, used);
    if (pickFrom.length === 0) return;
    const targetIdx = pickFrom[Math.floor(rand() * pickFrom.length)];
    used.add(targetIdx);
    const summary = mutated[targetIdx];
    ensureCounters(summary);
    const detail = MUTATORS[entry.kind](summary, rand);
    manifest.push({
      mutation_id: `mut-${String(i + 1).padStart(3, '0')}`,
      trace_id: typeof summary.trace_id === 'string' ? summary.trace_id : `idx-${targetIdx}`,
      kind: entry.kind,
      detail,
    });
  });

  return { summaries: mutated, manifest };
}

/**
 * Measure detection through the real pipeline: computeFingerprint for
 * per-trace divergence vs baseline and detectOpportunities for cluster
 * status over the mutated set.
 *
 * @param {Array<object>} mutatedSummaries
 * @param {Array<object>} baselineSummaries
 * @param {Array<object>} manifest — entries from mutateSummaries.
 * @returns {{ injected:number, detected:number, missed:Array<object>, details:Array<object> }}
 */
export function detectPerturbations(mutatedSummaries, baselineSummaries, manifest) {
  if (!Array.isArray(mutatedSummaries) || !Array.isArray(baselineSummaries) || !Array.isArray(manifest)) {
    throw new TypeError('detectPerturbations: summaries and manifest must be arrays');
  }

  const baselineByTrace = new Map();
  for (const s of baselineSummaries) {
    if (isPlainObject(s) && typeof s.trace_id === 'string') baselineByTrace.set(s.trace_id, s);
  }
  const mutatedByTrace = new Map();
  for (const s of mutatedSummaries) {
    if (isPlainObject(s) && typeof s.trace_id === 'string') mutatedByTrace.set(s.trace_id, s);
  }

  // Real pipeline — never read the manifest as evidence.
  const opportunities = detectOpportunities(mutatedSummaries);
  const oppByTrace = new Map();
  for (const opp of opportunities) {
    for (const ref of opp.trace_refs || []) {
      if (!oppByTrace.has(ref)) oppByTrace.set(ref, opp);
    }
  }

  const details = [];
  for (const entry of manifest) {
    const mutated = mutatedByTrace.get(entry.trace_id);
    const baseline = baselineByTrace.get(entry.trace_id);
    const via = [];
    let opportunity = null;
    if (mutated && baseline) {
      const fm = computeFingerprint(mutated);
      const fb = computeFingerprint(baseline);
      const changed = fm.hash !== fb.hash;
      if (fm.kind !== fb.kind || fm.count !== fb.count) via.push('fingerprint');
      opportunity = oppByTrace.get(entry.trace_id) || null;
      if (changed && opportunity) {
        if (opportunity.status === 'inconclusive') via.push('inconclusive');
        else if (opportunity.fingerprint && opportunity.fingerprint.kind !== 'clean') {
          via.push('opportunity');
        }
      }
    }
    details.push({
      mutation_id: entry.mutation_id,
      trace_id: entry.trace_id,
      kind: entry.kind,
      detected: via.length > 0,
      via,
      opportunity,
    });
  }

  const missed = details.filter((d) => !d.detected);
  return {
    injected: manifest.length,
    detected: details.length - missed.length,
    missed,
    details,
  };
}
