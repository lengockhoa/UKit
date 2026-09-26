// TASK-003 (M04-J1b) — bounded in-process inverted index for v2 record
// retrieval (SPEC §5 FR-006/FR-007, §8). Token → postings map; the index
// narrows candidates, `eligible()` in policy.js still gates — the index
// accelerates, never decides. In-memory only, never persisted.
//
// createIndex({maxRecords?, maxPostings?}) → {build, query, invalidate, stats}
//   build(records, {generation})  — rebuild postings; records beyond
//                                   maxRecords/maxPostings are evicted,
//                                   lowest base-score first.
//   query(tokens, {limit})        — ranked [{record, id, score}] using the
//                                   same token-overlap semantics as
//                                   retrieval.js scoreRecord; [] when the
//                                   index is empty, stale, or tokens empty.
//   invalidate(generation)        — record a newer store generation; a
//                                   mismatch drops postings so no stale
//                                   hits are served until the next build.
//   stats()                       — {generation, records, postings, evicted}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);

const RECORD_TYPE_WEIGHTS = Object.freeze({
  project_rule: 7, derived_fact: 5, procedure: 5, episode: 3,
});

export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .filter((token) => token && !STOPWORDS.has(token) && token.length > 1);
}

function recordTokens(record) {
  return new Set(tokenize(`${record.text ?? ''} ${record.provenance ?? ''}`));
}

// Identical scoring to retrieval.js scoreRecord — keep in sync (parity test).
// `now` is injectable so callers that pin a clock (parity checks, rankHits)
// get byte-identical lexical scores regardless of wall-clock drift.
export function scoreRecordTokens(record, queryTokens, now) {
  const typeWeight = RECORD_TYPE_WEIGHTS[record.type] ?? 1;
  if (queryTokens.length === 0) {
    return typeWeight * Math.max(0.1, record.confidence ?? 1);
  }
  const tokens = recordTokens(record);
  let matched = 0;
  for (const token of queryTokens) {
    if (tokens.has(token)) matched += 1;
  }
  if (matched === 0) return 0;
  const nowMs = typeof now === 'number' ? now : Date.now();
  const recencyBonus = record.created_at > 0
    ? Math.min(1, record.created_at / nowMs)
    : 0;
  return typeWeight * matched * Math.max(0.1, record.confidence ?? 1) + recencyBonus;
}

// Base score used only for eviction order (lowest evicted first): type
// weight × confidence, then oldest first — mirrors the ranking inputs so
// eviction drops what would rank last anyway.
function evictionKey(record) {
  const typeWeight = RECORD_TYPE_WEIGHTS[record.type] ?? 1;
  return typeWeight * Math.max(0.1, record.confidence ?? 1);
}

export function createIndex({ maxRecords = 10000, maxPostings = 50000 } = {}) {
  let records = [];
  let postings = new Map(); // token → number[] (indexes into records)
  let postingsCount = 0;
  // -1 = "no build observed yet". A fresh index must NOT report generation 0:
  // generation-0 stores (new docs, marker-only fixtures) would compare equal
  // in consumers' "needs rebuild" check and the first query would never build
  // — query() then sees builtGeneration(-1) !== generation(0) and returns [].
  let generation = -1;
  let builtGeneration = -1; // generation the postings actually reflect
  let evicted = 0;

  function stats() {
    return {
      generation,
      records: records.length,
      postings: postingsCount,
      evicted,
    };
  }

  function dropRecord(idx) {
    for (const token of recordTokens(records[idx])) {
      const list = postings.get(token);
      if (!list) continue;
      const pos = list.indexOf(idx);
      if (pos !== -1) {
        list.splice(pos, 1);
        postingsCount -= 1;
      }
      if (list.length === 0) postings.delete(token);
    }
    records[idx] = null;
    evicted += 1;
  }

  function enforceBounds() {
    if (records.length <= maxRecords && postingsCount <= maxPostings) return;
    // Rank survivors by eviction priority; drop lowest until within bounds.
    const order = records
      .map((record, idx) => ({ record, idx }))
      .filter((entry) => entry.record !== null)
      .sort((a, b) => evictionKey(a.record) - evictionKey(b.record)
        || (a.record.created_at ?? 0) - (b.record.created_at ?? 0));
    for (const { idx } of order) {
      if (records.filter(Boolean).length <= maxRecords && postingsCount <= maxPostings) break;
      dropRecord(idx);
    }
    // Compact: rebuild postings against a dense records array.
    records = records.filter(Boolean);
    postings = new Map();
    postingsCount = 0;
    records.forEach((record, idx) => {
      for (const token of recordTokens(record)) {
        let list = postings.get(token);
        if (!list) postings.set(token, (list = []));
        list.push(idx);
        postingsCount += 1;
      }
    });
  }

  function build(input, { generation: gen = 0 } = {}) {
    records = Array.isArray(input) ? [...input] : [];
    postings = new Map();
    postingsCount = 0;
    evicted = 0;
    records.forEach((record, idx) => {
      for (const token of recordTokens(record)) {
        let list = postings.get(token);
        if (!list) postings.set(token, (list = []));
        list.push(idx);
        postingsCount += 1;
      }
    });
    enforceBounds();
    generation = gen;
    builtGeneration = gen;
  }

  function invalidate(newGeneration) {
    generation = Number.isInteger(newGeneration) && newGeneration >= 0 ? newGeneration : generation;
    if (generation !== builtGeneration) {
      // Store moved on — never serve postings built against an older doc.
      postings = new Map();
      postingsCount = 0;
      records = [];
    }
  }

  function query(queryTokens, { limit = 10 } = {}) {
    if (!Array.isArray(queryTokens) || queryTokens.length === 0) return [];
    if (builtGeneration !== generation || records.length === 0) return [];
    const seen = new Set();
    for (const token of queryTokens) {
      for (const idx of postings.get(token) ?? []) seen.add(idx);
    }
    if (seen.size === 0) return [];
    return [...seen]
      .map((idx) => ({ record: records[idx], score: scoreRecordTokens(records[idx], queryTokens) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score
        || (b.record.created_at ?? 0) - (a.record.created_at ?? 0)
        || String(b.record.text ?? '').localeCompare(String(a.record.text ?? '')))
      .slice(0, limit)
      .map((entry) => ({ record: entry.record, id: entry.record.id, score: entry.score }));
  }

  return { build, query, invalidate, stats };
}
