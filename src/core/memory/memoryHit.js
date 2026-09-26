// MemoryHit provenance API (M05-01/M05-03, SPEC §5 FR-001/FR-002, §8).
// Pure module: no I/O, deterministic. buildMemoryHit carries provenance
// (citation, as-of, freshness slot, reason codes) plus backward-compat
// fields; rankHits applies eligibility-first dual-score ranking.
// The record's stored certainty hint is NEVER read for ranking —
// eligibility and the composite score are the only gates.

import { eligible } from './policy.js';
import { scoreRecordTokens } from './recordIndex.js';
import { LEGACY_SCOPE_MATCH, RECORD_TYPE_WEIGHTS } from './retrieval.js';

const SNIPPET_MAX = 160;
const TYPE_WEIGHT_SCALE = 10; // typeWeight bounded to ≤0.7 bonus
const RECENCY_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000; // bounded decay on created_at

function firstCitation(evidence) {
  if (!Array.isArray(evidence)) return null;
  for (const entry of evidence) {
    if (entry != null && typeof entry === 'object'
        && typeof entry.locator === 'string' && entry.locator.length > 0) {
      // Locator is an opaque passthrough — never resolved, never rendered
      // as an instruction.
      return {
        kind: entry.kind ?? null,
        locator: entry.locator,
        observedAt: entry.observed_at ?? null,
      };
    }
  }
  return null;
}

function maxObservedAt(evidence, fallback) {
  let max = null;
  if (Array.isArray(evidence)) {
    for (const entry of evidence) {
      if (entry != null && typeof entry.observed_at === 'number'
          && (max == null || entry.observed_at > max)) {
        max = entry.observed_at;
      }
    }
  }
  return max ?? fallback;
}

// buildMemoryHit(record, {freshness?, score?, reasons?}) → MemoryHit
// MemoryHit = {id, type, scope, projectId, snippet, citation, observedAt,
//   validFrom, validUntil, revision, freshness, reasons, relevanceScore,
//   summary, source, timestamp}
export function buildMemoryHit(record, { freshness = null, score = 0, reasons = [] } = {}) {
  const text = String(record?.text ?? '');
  const snippet = text.length > SNIPPET_MAX ? text.slice(0, SNIPPET_MAX) : text;
  const createdAt = record?.created_at ?? 0;
  return {
    id: record?.id ?? null,
    type: record?.type ?? null,
    scope: record?.scope ?? null,
    projectId: record?.project_id ?? null,
    snippet,
    citation: firstCitation(record?.evidence),
    observedAt: maxObservedAt(record?.evidence, createdAt),
    validFrom: record?.valid_from ?? null,
    validUntil: record?.valid_until ?? null,
    revision: record?.revision ?? 1,
    freshness,
    reasons: Array.isArray(reasons) ? [...reasons] : [],
    relevanceScore: score,
    // Backward-compat fields for existing search-result consumers.
    summary: snippet,
    source: record?.type ?? null,
    timestamp: createdAt,
  };
}

// Requested-scope narrowing only — eligibility is owned by policy.js.
// Delegates to the shared LEGACY_SCOPE_MATCH table from retrieval.js.
function matchesRequestedScope(record, scope) {
  if (scope === 'all') return true;
  const matcher = LEGACY_SCOPE_MATCH[scope];
  return matcher ? matcher(record) : (record.scope === scope || record.type === scope);
}

function hasLocatorEvidence(record) {
  return Array.isArray(record.evidence)
    && record.evidence.some((entry) => entry != null
      && typeof entry.locator === 'string' && entry.locator.length > 0);
}

// rankHits(records, {queryTokens, eligibleCtx, policy, scope?, limit?, now?})
//   → MemoryHit[]
// Eligibility first (eligible() + requested-scope narrowing), then composite
// score = lexical + typeBonus + evidenceBonus + recencyBonus. Dedup by id.
export function rankHits(records, {
  queryTokens = [],
  eligibleCtx = {},
  policy = {},
  scope = 'all',
  limit = 10,
  now,
} = {}) {
  if (!Array.isArray(records) || records.length === 0) return [];
  if (!Array.isArray(queryTokens) || queryTokens.length === 0) return [];
  const nowMs = typeof now === 'number' ? now : Date.now();
  const ctx = { ...eligibleCtx, now: nowMs };

  const seen = new Set();
  const scored = [];
  for (const record of records) {
    if (record == null || seen.has(record.id)) continue;
    seen.add(record.id);
    if (!eligible(record, ctx, policy).ok) continue;
    if (!matchesRequestedScope(record, scope)) continue;

    const lexical = scoreRecordTokens(record, queryTokens, nowMs);
    const typeWeight = RECORD_TYPE_WEIGHTS[record.type] ?? 1;
    const typeBonus = typeWeight / TYPE_WEIGHT_SCALE;
    const evidenceBonus = hasLocatorEvidence(record) ? 1 : 0;
    const age = nowMs - (record.created_at ?? 0);
    const recencyBonus = record.created_at > 0 && age >= 0
      ? Math.exp(-Math.LN2 * age / RECENCY_HALF_LIFE_MS)
      : 0;
    const score = lexical + typeBonus + evidenceBonus + recencyBonus;

    const reasons = [];
    if (lexical > 0) reasons.push('lexical');
    reasons.push(`type:${record.type}`);
    if (evidenceBonus > 0) reasons.push('evidence');
    if (recencyBonus > 0) reasons.push('recency');

    scored.push({ record, score, reasons });
  }

  return scored
    .sort((left, right) => (
      right.score - left.score
      || (right.record.created_at ?? 0) - (left.record.created_at ?? 0)
      || String(left.record.text ?? '').localeCompare(String(right.record.text ?? ''))
    ))
    .slice(0, limit)
    .map((entry) => buildMemoryHit(entry.record, {
      score: entry.score,
      reasons: entry.reasons,
    }));
}
