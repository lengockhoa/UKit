// Memory recall engine (release 3.5.1) - the ONE ranking implementation used by
// the CLI (src/core/memory/retrieval.js, memoryHit.js) and, through the
// byte-identical shipped mirror template_project/.claude/ukit/runtime/
// memory-recall.mjs, by the route-task / reinject-context / skill-router hook
// lanes. Parity is enforced by tests/consistency/memoryRecallParity.test.js:
// this file and the mirror must stay byte-identical, so it imports only node:
// builtins and is fully async on the I/O path (hook deadline rule, MEMORY.md
// 2026-09-19).
//
// Ranking: BM25 with IDF computed over the eligible document set the caller
// passes in, length normalisation, a multiplicative type prior, no wall-clock
// term. A hit must clear a
// floor (matched-token count + matched IDF mass relative to the corpus size);
// when nothing clears it the result is explicitly empty (abstention).
// Tokens that come from the pre-3.5.1 episode text template never count.
//
// Markdown source: bullets of configured .md files (default docs/MEMORY.md)
// become read-only documents with provenance `path:line`. They are parsed on
// demand, cached by file size + mtime, and never copied into records.json.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const RECALL_ENGINE_VERSION = 'bm25-2';
// Capped core + every detail file of docs/memory/ (3.5.4). An entry ending in
// `/*.md` names one directory level, expanded by expandMemorySources; a missing
// file or directory contributes nothing.
export const DEFAULT_MEMORY_SOURCES = Object.freeze(['docs/MEMORY.md', 'docs/memory/*.md']);
const DIR_GLOB_RE = /^[^*?[\]{}]+\/\*\.md$/;
const MAX_DIR_FILES = 32;

const K1 = 1.2;
const B = 0.75;
// A document is a hit only when it matches at least this many distinct query
// tokens (or all of them when the query has fewer) ...
const MIN_MATCHED_TOKENS = 2;
const SMALL_CORPUS_DOCS = 8;
// One matched token is enough only for curated records; markdown bullets and
// episodes (the noisy sources) must match two distinct tokens.
const isCuratedDoc = (doc) => doc?.type !== 'markdown' && !isTemplateText(doc);
// ... and the IDF mass of the matched tokens reaches this fraction of the
// largest IDF the corpus can produce (a token present in exactly one doc).
const MIN_IDF_MASS_RATIO = 0.5;
// Episodes only: matched IDF mass must reach this fraction of the whole query's.
const EPISODE_MIN_COVERAGE = 0.5;
// Results scoring below this fraction of the best hit are noise tail.
const RELATIVE_CUTOFF = 0.35;
// Query-dependent type prior: multiplies the lexical score, so it can only
// reorder documents that already match (it never surfaces a non-matching one,
// unlike the additive type/evidence/recency bonuses removed in 3.5.1). A
// curated rule or decision outranks an episode with the same lexical match.
export const TYPE_PRIOR = Object.freeze({
  project_rule: 1.2, procedure: 1.1, derived_fact: 1.1, markdown: 1.1,
});
// Core/detail twins (3.5.4): a capped-core one-liner ends in "Detail: <file>" and
// its verbatim note sits in that file. Both score on the same words, so one fact
// would spend two result slots. collapseTwins keeps one of each pair that is
// present in the same ranked list: `keep` 'detail' (default: the full note) or 'core'.
const DETAIL_POINTER_RE = /\bDetail:\s+(\S+?\.md)\b/;
const TWIN_MIN_OVERLAP = 0.5;
export function collapseTwins(entries, keep = 'detail') {
  if (keep === 'off' || !Array.isArray(entries) || entries.length < 2) return entries;
  const drop = new Set();
  for (const core of entries) {
    const doc = core.doc;
    if (doc?.type !== 'markdown' || drop.has(core)) continue;
    const m = DETAIL_POINTER_RE.exec(doc.text ?? '');
    if (!m) continue;
    const coreTokens = new Set(tokenize(doc.text));
    if (coreTokens.size === 0) continue;
    let best = null;
    let bestOverlap = 0;
    for (const other of entries) {
      if (other === core || drop.has(other) || other.doc?.type !== 'markdown') continue;
      if (!String(other.doc.provenance ?? '').startsWith(`${m[1]}:`)) continue;
      const otherTokens = new Set(tokenize(other.doc.text));
      let shared = 0;
      for (const t of coreTokens) if (otherTokens.has(t)) shared += 1;
      const overlap = shared / coreTokens.size;
      if (overlap > bestOverlap) { bestOverlap = overlap; best = other; }
    }
    if (best && bestOverlap >= TWIN_MIN_OVERLAP) drop.add(keep === 'core' ? best : core);
  }
  return drop.size === 0 ? entries : entries.filter((e) => !drop.has(e));
}
const MAX_SOURCES = 8;
const MAX_SOURCE_BYTES = 512 * 1024;
const MIN_BULLET_CHARS = 12;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'what', 'how', 'why', 'when', 'where', 'which', 'who', 'whom', 'does', 'do', 'did',
  'should', 'would', 'could', 'can', 'may', 'might', 'will', 'shall', 'from', 'at',
  'into', 'than', 'then', 'was', 'were', 'been', 'has', 'have', 'had', 'not', 'no',
  'but', 'if', 'so', 'about', 'after', 'before', 'there', 'their', 'its', 'our',
  'we', 'you', 'your', 'any', 'all', 'each', 'per', 'via', 'up', 'out', 'over',
  'only', 'also', 'just', 'too', 'very', 'us', 'me', 'my', 'he', 'she', 'they',
  'them', 'these', 'those', 'am', 'being', 'both', 'more', 'most', 'some', 'such',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);

// Pre-3.5.1 episode text template ("Session <id>: writeOk, verify=ok, N receipts,
// last command <cmd>") - template words must never produce a match.
const EPISODE_TEMPLATE_TOKENS = new Set([
  'session', 'writeok', 'writefail', 'verify', 'receipts', 'receipt', 'last', 'command',
  'ok', 'fail', 'run', 'n/a',
]);
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g;

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(UUID_RE, ' ')
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STEM_SUFFIXES = ['ations', 'ation', 'ments', 'ment', 'ings', 'ing', 'ied', 'ed', 'ers', 'er', 'es', 's', 'ly'];

// Word forms must meet on one stem: `rule`/`rules`, `file`/`files`,
// `update`/`updated`, `call`/`called`, `add`/`adding`. So every alphabetic token
// gets the same final normalisation (one of a doubled final consonant, then a
// trailing `e`), whether or not a suffix was stripped first.
function finishStem(base) {
  let out = base;
  if (out.length >= 3 && /(ll|tt|pp|dd|gg|nn|mm|rr)$/.test(out)) out = out.slice(0, -1);
  if (out.length >= 4 && out.endsWith('e')) out = out.slice(0, -1);
  return out;
}

// Forms the suffix rules get wrong: `plane` must not meet `plan`, `written` must
// meet `write`/`writer`, and `status` must meet `statuses`.
const STEM_EXCEPTIONS = new Map([
  ['plane', 'plane'], ['planes', 'plane'], ['written', 'writ'], ['status', 'status'],
]);

function stem(token) {
  if (token.length < 3 || !/^[a-z]+$/.test(token)) return token;
  const fixed = STEM_EXCEPTIONS.get(token);
  if (fixed) return fixed;
  if (/ie[sd]$/.test(token) && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.length >= 4) {
    for (const suffix of STEM_SUFFIXES) {
      if (token.endsWith(suffix) && token.length - suffix.length >= 3) {
        if (suffix === 's' && token.endsWith('ss')) break;
        return finishStem(token.slice(0, -suffix.length));
      }
    }
  }
  return finishStem(token);
}

// Tokens of `text`: whole tokens plus their separator-split parts
// (`async-lock` -> async-lock, async, lock), stemmed, stopwords removed.
// A camelCase identifier also yields its words (`deriveDeterministicBucket`
// -> derive, deterministic, bucket); the whole identifier stays a token too.
const CAMEL_RE = /\b[a-z][a-z0-9]*(?:[A-Z][a-z0-9]+)+\b/g;
const splitCamel = (word) => `${word} ${word.replace(/([a-z0-9])([A-Z])/g, '$1 $2')}`;

// Query side only (`{ camel: true }`): in a long note the split words of its many
// identifiers (`postEditReviewPolicy`) would add common-word matches.
export function tokenize(text, { camel = false } = {}) {
  const out = [];
  const source = camel ? String(text ?? '').replace(CAMEL_RE, splitCamel) : text;
  for (const raw of normalize(source).split(/\s+/)) {
    if (!raw) continue;
    let candidates = [raw];
    // Most words hold no separator: splitting each of them is a large part of a recall.
    if (/[./:_-]/.test(raw)) {
      const parts = raw.split(/[./:_-]+/).filter((part) => part.length > 1 && !/^\d+$/.test(part));
      if (parts.length > 1 || (parts.length === 1 && parts[0] !== raw)) candidates = [raw, ...parts];
    }
    for (const candidate of candidates) {
      if (candidate.length < 2 || STOPWORDS.has(candidate)) continue;
      out.push(stem(candidate));
    }
  }
  return out;
}

// File names in a query (`name.ext`): a query that names a file is only
// answered by a note that names it too and covers the rest of the question.
const QUERY_FILE_RE = /[\w-]+\.(?:test\.)?(?:m?js|cjs|tsx?|jsx|sh|md|json|py|ya?ml)\b/gi;
const FILE_EXT_TOKENS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'sh', 'md', 'json', 'py', 'yml', 'yaml', 'test']);
const FILE_REST_COVERAGE = 0.3;
const FILE_REST_MIN_TOKENS = 2;
function queryFileSpec(query) {
  if (typeof query !== 'string') return null;
  const files = query.match(QUERY_FILE_RE);
  if (!files) return null;
  const fileTokens = new Set(files.flatMap((f) => tokenize(f.toLowerCase())).filter((t) => !FILE_EXT_TOKENS.has(t)));
  const restTokens = [...new Set(tokenize(query.replace(QUERY_FILE_RE, ' '), { camel: true }))];
  return fileTokens.size > 0 ? { fileTokens, restTokens } : null;
}

function episodeBody(text) {
  return String(text ?? '')
    .replace(/^\s*Session\s+\S+?:\s*/i, '')
    .replace(/\b(writeOk|writeFail)\b/g, ' ')
    .replace(/\bverify=(ok|fail|not-run)\b/g, ' ')
    .replace(/\b\d+\s+receipts?\b/g, ' ')
    .replace(/\blast command\b/gi, ' ');
}

export function isTemplateText(doc) {
  return doc?.type === 'episode' || doc?.provenance === 'exec-ledger';
}

// Pre-3.5.1 content-free episode shape. Only this shape gets the template-token
// filter: a 3.5.1 episode ("Task: … . Wrote: … . Verify: …") carries the user's
// own words, and dropping `session`/`command`/`run` from it would hide real tasks.
const LEGACY_EPISODE_RE = /^\s*Session\s+\S+?:\s*(?:writeOk|writeFail)\b/;
// Field labels of the 3.5.1 episode text; present in every episode, never content.
const EPISODE_LABEL_RE = /(?:^|\.\s)(?:Task|Wrote|Verify|Unfinished):/g;

// Distinct match tokens of a document.
export function docTokens(doc) {
  if (!isTemplateText(doc)) return tokenize(doc?.text);
  const text = String(doc.text ?? '');
  if (LEGACY_EPISODE_RE.test(text)) {
    return tokenize(episodeBody(text)).filter((token) => !EPISODE_TEMPLATE_TOKENS.has(token));
  }
  return tokenize(text.replace(EPISODE_LABEL_RE, ' '));
}

// Vietnamese is often typed without accents. A plain query word also meets an accented
// document term, under a prefix normalize() cannot produce, so that never counts as an
// exact match. Only Latin words are folded: in other scripts a mark changes the word.
const FOLD_PREFIX = '~';
const FOLDED_MATCH_WEIGHT = 0.8;
const FOLDED_MIN_COVERAGE = 0.2;
const FOLD_MEMO_MAX = 50000;
const foldMemo = new Map();
export function foldAccents(token) {
  if (!/[^\x00-\x7f]/.test(token)) return token;
  let folded = foldMemo.get(token);
  if (folded === undefined) {
    const plain = token.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
    folded = /^[a-z0-9./:_-]+$/.test(plain) ? stem(plain) : token;
    if (foldMemo.size >= FOLD_MEMO_MAX) foldMemo.clear();
    foldMemo.set(token, folded);
  }
  return folded;
}

// The other spelling each query word may match. An accented word meets only the same
// word written plainly, never a differently accented one. A plain word meets accented
// ones unless most of the query is accented: its writer typed the accents, so a plain
// word there is a word without any.
function otherSpellings(tokens, queryTokens) {
  const accented = queryTokens.filter((token) => foldAccents(token) !== token).length;
  const plainQuery = accented * 2 <= queryTokens.length;
  return new Map([...tokens].map((token) => {
    const plain = foldAccents(token);
    if (plain !== token) return [token, plain];
    return [token, plainQuery && /^[a-z]+$/.test(token) ? `${FOLD_PREFIX}${token}` : null];
  }));
}

// Term frequencies + length of one document: the per-doc input BM25 needs.
export function docTermStats(doc) {
  const tokens = docTokens(doc);
  const tf = new Map();
  for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
  return { tf, length: tokens.length };
}

// {'~word' -> frequency} of the document's accented terms that read as a wanted plain word,
// or null. Built per query and only for those words: indexing every term both ways made each
// recall over a large store about twice as slow.
function accentedHits(tf, plainWanted) {
  let hits = null;
  // A cached document's terms are not a Map; they list the foldable ones themselves.
  for (const [token, count] of tf.accented?.() ?? tf) {
    const plain = foldAccents(token);
    if (plain === token || !plainWanted.has(plain)) continue;
    hits ??= new Map();
    hits.set(FOLD_PREFIX + plain, (hits.get(FOLD_PREFIX + plain) ?? 0) + count);
  }
  return hits;
}

function lookupOnce(terms) {
  const seen = new Map();
  const get = (term) => {
    let count = seen.get(term);
    if (count === undefined) {
      count = terms.get(term) ?? 0;
      seen.set(term, count);
    }
    return count || undefined;
  };
  return { get, has: (term) => get(term) !== undefined, accented: terms.accented, keys: terms.keys };
}

// Source-validity marker shown next to an item whose anchored file changed or
// vanished (set on docs as `validity` by memory-validity.mjs).
export const STALE_MARKER = '[source changed since noted — verify]';
export const RRF_K = 60;
export const validityRank = (doc) => (doc?.validity === 'missing' ? 2 : doc?.validity === 'changed' ? 1 : 0);
const bareId = (id) => String(id ?? '').replace(/^record:/, '');

// A doc is superseded when it says so (`superseded_by`) or another candidate
// lists it in `supersedes`: the superseding doc wins even if the old text
// scores higher, so the old one never reaches the ranking.
export function dropSuperseded(docs) {
  const replaced = new Set();
  for (const doc of docs) {
    if (!doc || !Array.isArray(doc.supersedes)) continue;
    for (const id of doc.supersedes) replaced.add(bareId(id));
  }
  return docs.filter((doc) => doc != null && !doc.superseded_by && !replaced.has(bareId(doc.id)));
}

// Reciprocal rank fusion over ordered id lists (best first); lists are lanes.
// Score = sum weight/(k + rank). Ties break on id, never on a timestamp.
export function fuseRanked(lanes, { k = RRF_K, weights = [] } = {}) {
  const scores = new Map();
  (Array.isArray(lanes) ? lanes : []).forEach((lane, idx) => {
    const weight = Number.isFinite(weights[idx]) ? weights[idx] : 1;
    const seen = new Set();
    let rank = 0;
    for (const id of lane ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      rank += 1;
      scores.set(id, (scores.get(id) ?? 0) + weight / (k + rank));
    }
  });
  return [...scores].map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
}

// Validity as one more fusion lane (3.5.3). `changed` (an anchored source was
// edited) is always labelled but only mildly demoted: lane 1 is the incoming
// relevance order, lane 2 the same items valid-first, fused with a small weight,
// so a clearly more relevant changed note still beats a weakly relevant valid
// one. `missing` (file gone) is labelled and ranked last. Nothing is dropped.
// Measurement knob UKIT_MEMORY_VALIDITY_RANK: `hard` (every changed below every
// valid), `label` (marker only, no rank change), `mild[:<weight>]` (default).
export const VALIDITY_WEIGHT = 0.35;
const pad = (i) => String(i).padStart(6, '0');
export function demoteByValidity(items, docOf = (item) => item?.doc ?? item) {
  const list = Array.isArray(items) ? [...items] : [];
  if (!list.some((item) => validityRank(docOf(item)) > 0)) return list;
  const [mode, raw] = String(process.env.UKIT_MEMORY_VALIDITY_RANK ?? 'mild').split(':');
  if (mode === 'label') return list;
  const rank = (item) => validityRank(docOf(item));
  if (mode === 'hard') return list.sort((a, b) => rank(a) - rank(b));
  const weight = Number.isFinite(Number(raw)) && raw !== undefined && raw !== '' ? Number(raw) : VALIDITY_WEIGHT;
  const byIndex = list.map((item, i) => ({ item, i }));
  const lane1 = byIndex.map((e) => pad(e.i));
  const lane2 = [...byIndex].sort((a, b) => rank(a.item) - rank(b.item)).map((e) => pad(e.i));
  return fuseRanked([lane1, lane2], { weights: [1, weight] })
    .map((e) => list[Number(e.id)])
    .sort((a, b) => Number(rank(a) === 2) - Number(rank(b) === 2));
}

function idf(totalDocs, docFreq) {
  return Math.log(1 + (totalDocs - docFreq + 0.5) / (docFreq + 0.5));
}

// rankDocs(docs, query, {limit?}) -> {
//   ranked:[{doc, score, matched}], candidateCount, queryTokenCount, topScore,
//   abstained }
// `docs` is the ELIGIBLE set (IDF is computed over exactly this set);
// `query` is a string or a pre-tokenized array. Never throws.
export function rankDocs(docs, query, { limit = 10, twins = 'detail', statsOf = null } = {}) {
  const queryTokens = [...new Set(Array.isArray(query) ? query : tokenize(query, { camel: true }))];
  const empty = {
    ranked: [], candidateCount: 0, queryTokenCount: queryTokens.length, topScore: 0, abstained: true,
  };
  if (!Array.isArray(docs) || docs.length === 0 || queryTokens.length === 0) return empty;
  docs = dropSuperseded(docs);
  if (docs.length === 0) return empty;

  // Only the tokens this query reads need a document frequency: counting every token
  // of every document costs more than the scoring itself on a large store.
  const fileSpec = docs.length >= SMALL_CORPUS_DOCS ? queryFileSpec(query) : null;
  const wanted = new Set([...queryTokens, ...(fileSpec?.fileTokens ?? []), ...(fileSpec?.restTokens ?? [])]);
  const spellings = otherSpellings(wanted, queryTokens);
  const plainWanted = new Set([...spellings.values()]
    .filter((spelling) => spelling?.startsWith(FOLD_PREFIX))
    .map((spelling) => spelling.slice(FOLD_PREFIX.length)));
  // How often the document holds the other spelling of `token`.
  const otherFreq = (tf, hits, token) => {
    const spelling = spellings.get(token);
    if (spelling == null) return undefined;
    return spelling.startsWith(FOLD_PREFIX) ? hits?.get(spelling) : tf.get(spelling);
  };
  const has = (tf, hits, token) => tf.has(token) || otherFreq(tf, hits, token) !== undefined;
  const stats = [];
  const docFreq = new Map();
  // Documents holding either spelling: weighs a match made only through the other one,
  // so the weight of an exact match stays what it is without folding.
  const anyFreq = new Map();
  let totalLength = 0;
  for (const doc of docs) {
    if (doc == null) continue;
    // `statsOf(doc) -> {tf: Map, length}` is an optional precomputed (persisted)
    // forward index; it must equal docTermStats(doc) - results never change.
    const found = (typeof statsOf === 'function' && statsOf(doc)) || docTermStats(doc);
    const { length } = found;
    // A persisted index answers each lookup by searching the document's terms, and a term is
    // asked for several times below.
    const tf = found.tf instanceof Map ? found.tf : lookupOnce(found.tf);
    const hits = plainWanted.size > 0 ? accentedHits(tf, plainWanted) : null;
    for (const token of wanted) {
      if (tf.has(token)) docFreq.set(token, (docFreq.get(token) ?? 0) + 1);
      if (has(tf, hits, token)) anyFreq.set(token, (anyFreq.get(token) ?? 0) + 1);
    }
    totalLength += length;
    stats.push({ doc, tf, hits, length });
  }
  const total = stats.length;
  if (total === 0) return empty;
  const avgLength = totalLength / total || 1;
  const idfMax = idf(total, 1);
  // IDF cannot discriminate in a tiny corpus, so the multi-token requirement
  // only applies once there are enough documents for it to mean something.
  const wantMatched = total < SMALL_CORPUS_DOCS ? 1 : Math.min(MIN_MATCHED_TOKENS, queryTokens.length);
  // A query typed with accents keeps the answer exact matching gives, in the same order and
  // with the same scores; what only the other spelling reaches comes after it. A query
  // typed without any accent has one tier: both spellings weigh in together.
  const accentedQuery = queryTokens.some((token) => foldAccents(token) !== token);
  const massOf = (tokens, folded) => tokens.reduce(
    (sum, token) => sum + idf(total, docFreq.get(token) ?? (folded ? anyFreq.get(token) : 0) ?? 0), 0);
  const masses = new Map([false, true].map((folded) => [folded, {
    query: massOf(queryTokens, folded),
    rest: fileSpec ? massOf(fileSpec.restTokens, folded) : 0,
  }]));

  // The match of one document, or null. `folded` also accepts the other spelling.
  const judge = ({ doc, tf, hits, length }, folded) => {
    const holds = (token) => (folded ? has(tf, hits, token) : tf.has(token));
    let score = 0;
    let idfMass = 0;
    let matched = 0;
    let viaOther = 0;
    for (const token of queryTokens) {
      const exact = tf.get(token);
      const freq = exact || (folded ? otherFreq(tf, hits, token) : 0);
      if (!freq) continue;
      const weight = idf(total, exact ? docFreq.get(token) : anyFreq.get(token));
      matched += 1;
      if (!exact) viaOther += 1;
      idfMass += weight;
      score += (exact ? 1 : FOLDED_MATCH_WEIGHT) * weight
        * ((freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (length / avgLength))));
    }
    if (matched === 0) return null;
    const { query: queryMass, rest: restMass } = masses.get(folded);
    // One word that agrees only without its accents is no evidence (`ban` is not `bán`),
    // and words matched that way must still carry a part of the question.
    if (viaOther === 1 && matched === 1 && queryTokens.length > 1) return null;
    if (viaOther > 0 && total >= SMALL_CORPUS_DOCS && idfMass < FOLDED_MIN_COVERAGE * queryMass) return null;
    const entry = { doc, score: score * (TYPE_PRIOR[doc.type] ?? 1), matched };
    const dropped = { ...entry, dropped: true };
    if (total >= SMALL_CORPUS_DOCS && idfMass < MIN_IDF_MASS_RATIO * idfMax) return dropped;
    if (total >= SMALL_CORPUS_DOCS && matched < wantMatched && !isCuratedDoc(doc)) return dropped;
    // An episode is a long raw prompt: it holds many common words, so two of them
    // clear the absolute floor above while the query's real subject is absent.
    // It must also cover a fraction of the query's own IDF mass.
    if (total >= SMALL_CORPUS_DOCS && doc?.type === 'episode' && idfMass < EPISODE_MIN_COVERAGE * queryMass) return dropped;
    if (fileSpec) {
      let named = false;
      for (const token of fileSpec.fileTokens) if (holds(token)) { named = true; break; }
      let restHit = 0;
      for (const token of fileSpec.restTokens) if (holds(token)) restHit += idf(total, docFreq.get(token) ?? anyFreq.get(token));
      // One leftover word ("what does X check") is too little to judge coverage by.
      const judgeRest = fileSpec.restTokens.length >= FILE_REST_MIN_TOKENS && restMass > 0;
      if (!named || (judgeRest && restHit < FILE_REST_COVERAGE * restMass)) return dropped;
    }
    return entry;
  };

  const tiers = [[], []];
  const typed = [];
  let candidateCount = 0;
  for (const stat of stats) {
    const asTyped = accentedQuery ? judge(stat, false) : null;
    const best = asTyped && !asTyped.dropped ? asTyped : judge(stat, true);
    if (asTyped || best) candidateCount += 1;
    if (!best || best.dropped) continue;
    if (accentedQuery && best === asTyped) typed.push([best, stat]);
    else tiers[accentedQuery ? 1 : 0].push(best);
  }
  // A document whose exact words alone are too weak for the cutoff below may still be reached
  // through the other spelling: it is judged that way instead of being lost.
  const typedTop = typed.reduce((max, [entry]) => Math.max(max, entry.score), 0);
  for (const [entry, stat] of typed) {
    const other = entry.score < RELATIVE_CUTOFF * typedTop ? judge(stat, true) : null;
    if (other && !other.dropped && other.score > entry.score) tiers[1].push(other);
    else tiers[0].push(entry);
  }
  // Ties break on the stable logical id, never on a timestamp (CTX-01): a re-saved
  // entry must not reorder the injected block and invalidate the prompt cache.
  // Equal scores: a fresh doc precedes one whose anchored source changed/vanished.
  for (const tier of tiers) tier.sort((a, b) => b.score - a.score
    || validityRank(a.doc) - validityRank(b.doc)
    || String(a.doc.id ?? '').localeCompare(String(b.doc.id ?? '')));
  const top = (tiers[0][0] ?? tiers[1][0])?.score ?? 0;
  const scored = tiers.flat();
  // Temporal lane (3.5.3): validity is one more fusion lane over the docs that
  // cleared the floor and cutoff (see demoteByValidity); nothing is dropped.
  const ranked = collapseTwins(
    demoteByValidity(scored.filter((entry) => entry.score >= RELATIVE_CUTOFF * top), (entry) => entry.doc),
    twins,
  ).slice(0, limit);
  return {
    ranked,
    candidateCount,
    queryTokenCount: queryTokens.length,
    topScore: top,
    abstained: ranked.length === 0,
  };
}

// ---- Markdown source ------------------------------------------------------

export function normalizeMemorySources(config) {
  const raw = config?.memory?.sources;
  const list = Array.isArray(raw) ? raw : DEFAULT_MEMORY_SOURCES;
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const spelled = entry.trim().replace(/\\/g, '/');
    if (!spelled || path.isAbsolute(spelled) || spelled.split('/').includes('..')) continue;
    // One spelling per file: `./docs/MEMORY.md`, `docs//MEMORY.md` and `docs/./MEMORY.md`
    // are the same source, so it must not be loaded (and recalled) twice.
    const rel = spelled.split('/').filter((seg) => seg !== '' && seg !== '.').join('/');
    if (!rel) continue;
    if (!/\.md$/i.test(rel) || seen.has(rel)) continue;
    if (rel.includes('*') && !DIR_GLOB_RE.test(rel)) continue;
    seen.add(rel);
    out.push(rel);
    if (out.length >= MAX_SOURCES) break;
  }
  return out;
}

// matchesMemorySource(sources, rel) -> boolean. Sync, no I/O: is `rel` one of the
// (possibly `dir/*.md`) entries? Lets a hook skip the directory listing for edits
// that are nowhere near a memory source.
export function matchesMemorySource(sources, rel) {
  for (const entry of sources) {
    if (entry === rel) return true;
    if (entry.endsWith('/*.md') && DIR_GLOB_RE.test(entry)) {
      const dir = entry.slice(0, -4);
      if (rel.startsWith(dir) && !rel.slice(dir.length).includes('/') && /\.md$/i.test(rel)) return true;
    }
  }
  return false;
}

// expandMemorySources(projectRoot, sources) -> concrete rel .md paths. `dir/*.md`
// lists that one directory level (async, sorted, at most MAX_DIR_FILES, dot-files
// skipped); a missing directory yields nothing. Explicit entries keep their order.
export async function expandMemorySources(projectRoot, sources) {
  const out = [];
  const seen = new Set();
  const push = (rel) => { if (!seen.has(rel)) { seen.add(rel); out.push(rel); } };
  for (const entry of sources) {
    if (!entry.includes('*')) { push(entry); continue; }
    if (!DIR_GLOB_RE.test(entry)) continue;
    const dir = entry.slice(0, -4);
    let names = [];
    try {
      const items = await fsp.readdir(path.resolve(projectRoot, dir), { withFileTypes: true });
      names = items.filter((d) => (d.isFile() || d.isSymbolicLink()) && /\.md$/i.test(d.name) && !d.name.startsWith('.')).map((d) => d.name);
    } catch {
      names = [];
    }
    names.sort();
    for (const name of names.slice(0, MAX_DIR_FILES)) push(`${dir}${name}`);
  }
  return out;
}

function cleanMarkdown(text) {
  return text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\*\*|__/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
}

// `ukit memory promote` renders active project_rule/procedure records into this
// block. Those records are already recall documents, so the block is skipped:
// indexing it too would return the same rule twice (record + bullet).
const LEARNED_START_RE = /^\s*<!--\s*ukit-learned:start\s*-->/;
const LEARNED_END_RE = /^\s*<!--\s*ukit-learned:end\s*-->/;
const MD_ID_TAG_RE = /\[id:\s*([a-z0-9][a-z0-9._-]*)\s*\]/gi;
const MD_SUPERSEDES_TAG_RE = /\[supersedes:\s*([a-z0-9][a-z0-9_.,\s-]*)\]/gi;
// A stored record named by the owner in a note: `[supersedes: mem_<12 hex>]`.
export const RECORD_REF_RE = /^(?:mem_[0-9a-f]{12}|v1-[0-9a-f]{40})$/;

// Resolve slug tags to doc ids across every loaded source: the replacing doc
// gets `supersedes: [md:<rel>:<line>]` so dropSuperseded() removes the old one.
// A record id stands for itself: an owner note then retires that stored record.
// Returns copies only for docs that carry tags; cached docs are never mutated.
function resolveMarkdownSupersession(docs) {
  const bySlug = new Map();
  for (const doc of docs) if (doc.slug && !bySlug.has(doc.slug)) bySlug.set(doc.slug, doc.id);
  return docs.map((doc) => {
    if (!doc.supersedesSlugs) return doc;
    const ids = doc.supersedesSlugs.map((s) => bySlug.get(s) ?? (RECORD_REF_RE.test(s) ? s : null)).filter((id) => id && id !== doc.id);
    return ids.length > 0 ? { ...doc, supersedes: ids } : doc;
  });
}

// Top-level bullets ("- " / "* ") with their indented continuation lines.
export function parseMarkdownBullets(content, relPath) {
  const docs = [];
  const lines = String(content ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  let heading = '';
  let fenced = false;
  let learned = false;
  let current = null;
  let inComment = false;
  const flush = () => {
    if (!current) return;
    // Supersession tags (3.5.4): `[id: slug]` names a bullet, `[supersedes: a, b]`
    // says it replaces the bullets so named. Tags are stripped from the text.
    let slug = null;
    const replacesSlugs = [];
    const raw = current.parts.join(' ')
      .replace(MD_ID_TAG_RE, (_m, s) => { slug ??= s.toLowerCase(); return ' '; })
      .replace(MD_SUPERSEDES_TAG_RE, (_m, list) => {
        for (const s of list.split(/[\s,]+/)) if (s) replacesSlugs.push(s.toLowerCase());
        return ' ';
      });
    const text = cleanMarkdown(raw);
    if (text.length >= MIN_BULLET_CHARS) {
      docs.push({
        ...(slug ? { slug } : {}),
        ...(replacesSlugs.length > 0 ? { supersedesSlugs: replacesSlugs } : {}),
        id: `md:${relPath}:${current.line}`,
        type: 'markdown',
        source: 'markdown',
        text,
        provenance: `${relPath}:${current.line}`,
        line: current.line,
        heading: current.heading,
        created_at: 0,
      });
    }
    current = null;
  };
  lines.forEach((rawLine, idx) => {
    let line = rawLine;
    if (!inComment && /^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      flush();
      return;
    }
    if (fenced) return;
    // A multi-line HTML comment is not memory: commented-out bullets stay out of recall.
    if (inComment) {
      const close = line.indexOf('-->');
      if (close < 0) return;
      inComment = false;
      line = line.slice(close + 3);
      if (line.trim() === '') return;
    }
    const open = line.lastIndexOf('<!--');
    if (open >= 0 && line.indexOf('-->', open) < 0) {
      inComment = true;
      line = line.slice(0, open);
      if (line.trim() === '') { flush(); return; }
    }
    if (LEARNED_START_RE.test(line)) { learned = true; flush(); return; }
    if (LEARNED_END_RE.test(line)) { learned = false; return; }
    if (learned) return;
    const headingMatch = /^#{1,6}\s+(.*)$/.exec(line);
    if (headingMatch) {
      flush();
      heading = headingMatch[1].trim();
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      flush();
      current = { line: idx + 1, heading, parts: [line.replace(/^[-*]\s+/, '')] };
      return;
    }
    if (current && /^\s{2,}\S/.test(line)) {
      current.parts.push(line.trim());
      return;
    }
    flush();
  });
  flush();
  return docs;
}

const markdownCache = new Map(); // abs path -> {size, mtimeMs, docs}

export function resetMarkdownCacheForTests() {
  markdownCache.clear();
}

// redactRecallDocs(docs, config) -> docs[]; a secret value held in a memory item never
// reaches recall output, a vector/rerank lane or the persisted index. It runs on the full
// text, before any snippet cut, because a cut secret no longer matches its pattern. An item
// without a secret is returned as-is. Without the scanner (a sibling in the shipped runtime
// dir) nothing can be cleared, so nothing is recalled.
export async function redactRecallDocs(docs, config = null) {
  if (!Array.isArray(docs) || docs.length === 0) return [];
  let scrub;
  try {
    const scanner = await import('./sensitive-value-scanner.mjs');
    const options = {
      gateEnabled: scanner.isSensitiveDataGateEnabled(config),
      allowlistHashes: scanner.loadSensitiveAllowlist(config),
    };
    scrub = (value) => {
      if (typeof value === 'string') return scanner.redactText(value, options).text;
      if (!value || typeof value !== 'object') return value;
      let copy = null;
      for (const key of Object.keys(value)) {
        const next = scrub(value[key]);
        if (next === value[key]) continue;
        copy ??= Array.isArray(value) ? [...value] : { ...value };
        copy[key] = next;
      }
      return copy ?? value;
    };
    return docs.map(scrub);
  } catch {
    return [];
  }
}

// loadMarkdownDocs(projectRoot, sources, {config}) -> docs[]; a missing/unreadable/oversized
// file contributes nothing and is never an error. Async I/O only.
export async function loadMarkdownDocs(projectRoot, sources = DEFAULT_MEMORY_SOURCES, { config = null } = {}) {
  if (typeof projectRoot !== 'string' || projectRoot === '') return [];
  const root = path.resolve(projectRoot);
  const docs = [];
  let realRoot = null;
  for (const rel of await expandMemorySources(root, sources)) {
    const abs = path.resolve(root, rel);
    if (abs !== root && !abs.startsWith(root + path.sep)) continue;
    try {
      // A symlinked source must still resolve inside the project.
      realRoot ??= await fsp.realpath(root);
      const real = await fsp.realpath(abs);
      if (!real.startsWith(realRoot + path.sep)) continue;
      const st = await fsp.stat(abs);
      if (!st.isFile() || st.size > MAX_SOURCE_BYTES) continue;
      const cached = markdownCache.get(abs);
      if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
        docs.push(...cached.docs);
        continue;
      }
      const parsed = parseMarkdownBullets(await fsp.readFile(abs, 'utf8'), rel);
      markdownCache.set(abs, { size: st.size, mtimeMs: st.mtimeMs, docs: parsed });
      docs.push(...parsed);
    } catch {
      markdownCache.delete(abs);
    }
  }
  return redactRecallDocs(resolveMarkdownSupersession(docs), config);
}

const SNIPPET_CHARS = 160;

// Shared hook lane: score ALL eligible docs (no newest-N pre-filter) together
// with the markdown source bullets, then cut. Async I/O only; never throws.
// `annotate(docs) -> Promise<docs>` is an optional caller-injected async step
// (source validity, 3.5.3); this file stays free of non-node imports. A failing
// or slow-to-throw annotate never affects recall.
export async function recallForHook({
  projectRoot, query, docs = [], config = null, limit = 2, annotate = null,
} = {}) {
  let markdown = [];
  try {
    markdown = await loadMarkdownDocs(projectRoot, normalizeMemorySources(config), { config });
  } catch {
    markdown = [];
  }
  let pool = [...await redactRecallDocs(docs, config), ...markdown];
  if (typeof annotate === 'function') {
    try {
      const annotated = await annotate(pool);
      if (Array.isArray(annotated) && annotated.length === pool.length) pool = annotated;
    } catch {
      // keep the unannotated pool
    }
  }
  let result;
  try {
    result = rankDocs(pool, query, { limit });
  } catch {
    result = rankDocs([], '', { limit });
  }
  await emitRecallTelemetry(projectRoot, config, result);
  return result;
}

// One metadata-only `retrieval.query` event per hook recall, through the
// shared standalone recorder (observability-emit.mjs, a sibling in the shipped
// runtime dir). Counts, abstention, top score and record refs only - never the
// prompt, record text or a raw record/session id. Async, bounded, never throws; the observability stage
// and the memoryV2 rollout stage are honoured (off/kill-switch => no event).
const TELEMETRY_DEADLINE_MS = 120;

async function emitRecallTelemetry(projectRoot, config, result) {
  try {
    const v2 = config?.memoryV2;
    if (v2?.killSwitch === true || v2?.eligibility?.stage === 'off') return;
    const emitter = await import('./observability-emit.mjs');
    await emitter.emitOutcomeObserved({
      projectRoot,
      config,
      deadlineMs: TELEMETRY_DEADLINE_MS,
      record: {
        semantic_name: 'retrieval.query',
        payload: {
          lane: 'hook',
          engine: RECALL_ENGINE_VERSION,
          query_token_count: result.queryTokenCount,
          candidate_count: result.candidateCount,
          returned_count: result.ranked.length,
          abstained: result.abstained,
          top_score: Number(result.topScore.toFixed(4)),
          // Markdown refs are repo paths; record/session/project ids are hashed,
          // as the CLI lane does (memoryEmit.js), because they can identify.
          returned_refs: result.ranked.map((entry) => (entry.doc.provenance && entry.doc.type === 'markdown'
            ? String(entry.doc.provenance).slice(0, 96)
            : crypto.createHash('sha256').update(String(entry.doc.id)).digest('hex'))),
        },
      },
    });
  } catch {
    // Telemetry never affects recall.
  }
}

// Cited-data rendering: provenance first so truncation never drops it.
export function renderMarkdownDoc(doc, maxChars = SNIPPET_CHARS) {
  const text = String(doc?.text ?? '');
  const body = text.length > maxChars ? `${text.slice(0, maxChars - 3).replace(/[\uD800-\uDBFF]$/, '')}...` : text;
  return `[${doc?.provenance ?? 'markdown'}] ${body}${doc?.validity ? ` ${STALE_MARKER}` : ''}`;
}
