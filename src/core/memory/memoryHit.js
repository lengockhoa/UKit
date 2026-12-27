// MemoryHit provenance API (M05-01/M05-03, SPEC §5 FR-001/FR-002, §8).
// Pure module: no I/O, deterministic. buildMemoryHit carries provenance
// (citation, as-of, freshness slot, reason codes) plus backward-compat
// fields; rankHits applies eligibility-first dual-score ranking.
// The record's stored certainty hint is NEVER read for ranking —
// eligibility and the composite score are the only gates.

import { eligible } from './policy.js';
import { rankDocs } from './recallEngine.js';
import { LEGACY_SCOPE_MATCH } from './retrieval.js';

const SNIPPET_MAX = 160;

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
  const snippet = text.length > SNIPPET_MAX ? text.slice(0, SNIPPET_MAX).replace(/[\uD800-\uDBFF]$/, '') : text;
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
    // V5-17: the lookup result states the record's real status and trust level,
    // the task it is bound to, and (for history views) what replaced it and why.
    // Only a reviewed ('verified') record is a governing decision; migrated
    // legacy-unverified (or any non-verified) text is an unendorsed suggestion.
    status: record?.status ?? null,
    trustTier: record?.trust_tier ?? 'verified',
    authority: (record?.trust_tier ?? 'verified') === 'verified' ? 'governing' : 'unendorsed',
    taskId: typeof record?.meta?.taskId === 'string' ? record.meta.taskId : null,
    supersededBy: record?.superseded_by ?? null,
    statusReason: record?.reason ?? null,
    // Backward-compat fields for existing search-result consumers.
    summary: snippet,
    source: record?.type ?? null,
    timestamp: createdAt,
    ...(record?.validity ? { validity: record.validity } : {}),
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
export function rankHits(records, opts = {}) {
  return rankHitsDetailed(records, opts).hits;
}

// Markdown-source documents (read-only bullets, provenance `path:line`) become
// hits with a file citation; they are never records.
export function buildMarkdownHit(doc, { score = 0 } = {}) {
  const text = String(doc?.text ?? '');
  const snippet = text.length > SNIPPET_MAX ? text.slice(0, SNIPPET_MAX).replace(/[\uD800-\uDBFF]$/, '') : text;
  return {
    id: doc.id,
    type: 'markdown',
    scope: 'repo',
    projectId: null,
    snippet,
    citation: { kind: 'file', locator: doc.provenance, observedAt: null },
    observedAt: null,
    validFrom: null,
    validUntil: null,
    revision: 1,
    freshness: null,
    reasons: ['lexical', 'source:markdown'],
    relevanceScore: score,
    summary: snippet,
    source: 'markdown',
    timestamp: 0,
    provenance: doc.provenance,
    ...(doc.validity ? { validity: doc.validity } : {}),
  };
}

// Single ranking engine (recallEngine.js, BM25): eligibility + requested scope
// narrow the corpus FIRST, then IDF is computed over exactly that eligible set
// (plus `extraDocs`, e.g. markdown bullets). No wall-clock term, a score floor
// and an explicit empty result. Type weights, the evidence bonus and the
// half-life recency bonus were removed from the score: they only ever added a
// query-independent constant that surfaced content-free episodes.
// The eligible document set (records through the policy gate and requested
// scope, plus `extraDocs`): the exact corpus BM25 ranks, reused by the optional
// vector lane so both lanes see the same candidates.
export function collectEligibleDocs(records, {
  eligibleCtx = {}, policy = {}, scope = 'all', now, extraDocs = [],
} = {}) {
  const nowMs = typeof now === 'number' ? now : Date.now();
  const ctx = { ...eligibleCtx, now: nowMs };
  const seen = new Set();
  const docs = [];
  for (const record of Array.isArray(records) ? records : []) {
    if (record == null || seen.has(record.id)) continue;
    seen.add(record.id);
    if (!eligible(record, ctx, policy).ok) continue;
    if (!matchesRequestedScope(record, scope)) continue;
    docs.push(record);
  }
  for (const doc of extraDocs) docs.push(doc);
  return docs;
}

// Hit for one ranked doc (markdown bullet or record).
export function hitForDoc(doc, score, extraReasons = []) {
  return doc.type === 'markdown'
    ? buildMarkdownHit(doc, { score })
    : buildMemoryHit(doc, {
      score,
      reasons: ['lexical', ...extraReasons, `type:${doc.type}`, ...(hasLocatorEvidence(doc) ? ['evidence'] : [])],
    });
}

export function rankHitsDetailed(records, {
  query = '',
  queryTokens,
  eligibleCtx = {},
  policy = {},
  scope = 'all',
  limit = 10,
  now,
  extraDocs = [],
  statsOf = null,
} = {}) {
  const docs = collectEligibleDocs(records, { eligibleCtx, policy, scope, now, extraDocs });
  const result = rankDocs(docs, Array.isArray(queryTokens) ? queryTokens : query, { limit, statsOf });
  const hits = result.ranked.map((entry) => hitForDoc(entry.doc, entry.score));
  return {
    docs,
    hits,
    candidateCount: result.candidateCount,
    queryTokenCount: result.queryTokenCount,
    topScore: result.topScore,
    abstained: result.abstained,
  };
}
