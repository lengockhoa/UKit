import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { nativeGrepFiles } from '../../template_project/.claude/ukit/index/lib/native.mjs';

import { withFileLock } from '../core/fileOps.js';

import { getArtifactPath, getIndexDir, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, isLikelyTestFilePath } from './paths.js';
import { embedConfig, looksLikeQuestion, semanticCandidates, fuseSemantic, semanticCacheSignature } from './semanticLane.js';
import { importsNeedAliasContext, loadImportAliasContext, resolveImportSpecifier } from './importResolution.js';
import {
  buildSearchDescriptor,
  boundedDamerauDistance,
  expandIdentifierQueryVariants,
  isCompactCharSubsequence,
  isOrderedTokenSubsequence,
  normalizeIdentifierTokens,
  FUZZY_EDIT_DISTANCE_MIN_LENGTH,
} from './languageTools.js';

const ARTIFACT_CACHE = new Map();
const QUERY_SEARCH_BUNDLE_CACHE = new Map();
const QUERY_SUPPORT_BUNDLE_CACHE = new Map();
const QUERY_RESULT_CACHE = new Map();
const ANALOG_RESULT_CACHE = new Map();
const MAX_CACHE_ENTRIES = 100;
const MAX_IMPORTER_HOPS = 2;

function setBoundedCacheEntry(map, key, value, maxEntries = MAX_CACHE_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxEntries) {
    map.delete(map.keys().next().value);
  }
}

// Returns the artifact's item rows as plain objects, dropping poisoned rows
// (null, undefined, primitives). Hand-corrupted or truncated `.cache/index/*.json`
// files can carry `items: [null]` or `items: "corrupted"` — every consumer that
// dereferences `item.filePath` must see only object rows.
function safeItems(artifact) {
  if (!artifact || typeof artifact !== 'object' || !Array.isArray(artifact.items)) {
    return [];
  }
  return artifact.items.filter((entry) => entry && typeof entry === 'object');
}

// C92-B-03 consumer symmetry: an artifact written under a different
// INDEX_SCHEMA_VERSION (older OR newer — a package downgrade leaves newer
// artifacts on disk) is treated as absent, exactly like getFileOutline's
// schema gate on symbols.json. Without it, queryCodeIndex scores the
// mismatched set and looks healthy while outline: silently disappears.
function safeSchemaArtifact(artifact) {
  const normalized = ensureArtifact(artifact);
  return normalized.schemaVersion === INDEX_SCHEMA_VERSION ? normalized : { items: [] };
}

// contentLane=false skips the error-string content search (context-resolution paths never pay for it).
export async function queryCodeIndex({ rootDir = process.cwd(), query, limit = 5, contentLane = true, semantic = false } = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery) {
    return [];
  }
  if (limit <= 0) {
    return Object.freeze([]);
  }

  const absoluteRoot = path.resolve(rootDir);
  const queryDescriptor = buildSearchDescriptor(normalizedQuery, {
    expandVietnameseAliases: true,
  });
  if (queryDescriptor.tokens.size === 0) {
    return Object.freeze([]);
  }
  const queryCacheKey = JSON.stringify({
    rootDir: absoluteRoot,
    query: normalizedQuery,
    limit,
    contentLane,
    semantic: semantic ? await semanticCacheSignature(absoluteRoot) : 0,
  });
  if (QUERY_RESULT_CACHE.has(queryCacheKey)) {
    return QUERY_RESULT_CACHE.get(queryCacheKey);
  }
  const queryPromise = (async () => {
    // `laneStatus.fellBack`: the lane was asked for (question-shaped, lexical not decisive) and
    // produced nothing (timeout / HTTP error / no vectors). Such a result must not be cached.
    const laneStatus = { fellBack: false };
    const { files, searchDescriptorsByFile, tokenWeights } = await loadQuerySearchBundle(absoluteRoot);
    const preferredArchetypes = inferPreferredArchetypes(queryDescriptor.tokens);
    const includeLikelyTestFiles = shouldIncludeLikelyTestFiles(queryDescriptor);

    const directScores = new Map();

    for (const file of safeItems(files)) {
      const filePath = file.filePath;
      if (typeof filePath !== 'string' || !filePath || (isLikelyTestFilePath(filePath) && !includeLikelyTestFiles)) {
        continue;
      }
      const searchDescriptor = searchDescriptorsByFile.get(filePath) ?? createFileSearchDescriptor({ filePath, symbols: [] });
      const { score, reasons } = scoreDirectFileMatch({
        queryDescriptor,
        rawQuery: normalizedQuery,
        filePath,
        searchDescriptor,
        tokenWeights,
      });

      if (score > 0) {
        directScores.set(filePath, {
          filePath,
          score,
          reasons: dedupe(reasons),
        });
      }
    }

    // Content lane: a message-like query with no confident symbol/path hit also searches
    // file contents through the existing bounded fallback search. It only adds a bounded
    // bonus, so it can never displace a confident hit (those skip the lane entirely).
    let bestDirect = 0;
    let contentLaneRan = false;
    let contentCutShort = [];
    for (const entry of directScores.values()) {
      bestDirect = Math.max(bestDirect, entry.score);
    }
    if (contentLane && bestDirect < CONTENT_LANE_CONFIDENT_SCORE && queryDescriptor.tokens.size >= CONTENT_LANE_MIN_TOKENS && looksLikeLiteralMessage(normalizedQuery)) {
      contentLaneRan = true;
      // A literal message sits on one source line: every query token must share the matched
      // line, otherwise this is a scattered token hit, not the message. The scan order and the
      // count/byte caps are functions of the index and file contents only (never of load or of
      // ripgrep being installed); wall-clock is a safety cap that reports 'time-budget'.
      const messageTokens = [...new Set(normalizeIdentifierTokens(queryDescriptor.rawLower))];
      let lineHits = [];
      try {
        const ordered = rankContentLaneFiles({
          files, searchDescriptorsByFile, tokenWeights, queryTokens: queryDescriptor.tokens, includeLikelyTestFiles,
        });
        const scan = await scanContentLane({ absoluteRoot, ordered, tokens: messageTokens, limit: CONTENT_LANE_LIMIT });
        lineHits = scan.hits;
        contentCutShort = scan.truncated;
      } catch {
        contentCutShort = ['error'];
      }
      lineHits.forEach((row, index) => {
        const existing = directScores.get(row.filePath);
        const reason = `content_match:${row.filePath}${row.line ? `:${row.line}` : ''}`;
        if (existing) {
          existing.score += CONTENT_LANE_BONUS;
          existing.reasons = dedupe([...(existing.reasons ?? []), reason]);
        } else {
          directScores.set(row.filePath, {
            filePath: row.filePath,
            score: CONTENT_LANE_ONLY_SCORE - index * 0.1,
            reasons: [reason],
          });
        }
      });
    }

    if (directScores.size === 0) {
      const onlySemantic = semantic ? await applySemanticLane({ absoluteRoot, query: normalizedQuery, ranked: [], includeLikelyTestFiles, files, laneStatus }) : null;
      if (laneStatus.fellBack) QUERY_RESULT_CACHE.delete(queryCacheKey);
      if (onlySemantic) return withContentLaneStatus(freezeQueryResults(onlySemantic.slice(0, limit)), contentLaneRan, contentCutShort);
      return withContentLaneStatus(Object.freeze([]), contentLaneRan, contentCutShort, laneStatus.fellBack);
    }

    const {
      hotspotScores,
      testsMapBySource,
      resolvedImportsBySource,
      importersByTarget,
      archetypeByFile,
    } = await loadQuerySupportBundle(absoluteRoot);

    const enrichedDirectScores = new Map();
    for (const [filePath, entry] of directScores) {
      let score = entry.score;
      const reasons = [...(entry.reasons ?? [])];
      const archetype = archetypeByFile.get(filePath) ?? 'other';
      if (preferredArchetypes.has(archetype)) {
        score += 4;
        reasons.push(`archetype_hint:${archetype}`);
      }

      enrichedDirectScores.set(filePath, {
        filePath,
        score,
        reasons: dedupe(reasons),
        tests: testsMapBySource.get(filePath) ?? [],
      });
    }

    const relatedScores = applyImportGraphBoosts({
      directScores: enrichedDirectScores,
      resolvedImportsBySource,
      importersByTarget,
      testsMapBySource,
    });
    const finalScores = capBoostLift({
      directScores,
      scores: applyHotspotBoosts({
        scores: relatedScores,
        hotspotScores,
      }),
    });

    const ranked = [...finalScores.values()]
      .map((entry) => ({ ...entry, score: finalizeScore(entry) }))
      .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath));
    const fused = contentLane && ranked.length > 0 && ranked[0].score < FUSION_WEAK_SCORE && queryDescriptor.tokens.size >= FUSION_MIN_TOKENS
      ? await fuseWeakQuery({ absoluteRoot, query: normalizedQuery, ranked, searchDescriptorsByFile, includeLikelyTestFiles })
      : null;
    const semanticMerged = !fused && semantic ? await applySemanticLane({ absoluteRoot, query: normalizedQuery, ranked, includeLikelyTestFiles, files, laneStatus }) : null;
    if (laneStatus.fellBack) QUERY_RESULT_CACHE.delete(queryCacheKey);
    return withContentLaneStatus(freezeQueryResults((fused ?? semanticMerged ?? ranked).slice(0, limit)), contentLaneRan, contentCutShort, laneStatus.fellBack);
  })().catch((error) => {
    QUERY_RESULT_CACHE.delete(queryCacheKey);
    throw error;
  });

  setBoundedCacheEntry(QUERY_RESULT_CACHE, queryCacheKey, queryPromise);
  return queryPromise;
}

// Real-embedding lane: only when the CLI passes semantic:true AND UKIT_INDEX_EMBED_URL is set.
// Applies to question-shaped queries only; any problem returns null (lexical result unchanged).
const SEMANTIC_CONFIDENT_MARGIN = 2;
async function applySemanticLane({ absoluteRoot, query, ranked, includeLikelyTestFiles, files, laneStatus = {} }) {
  try {
    if (!embedConfig() || !looksLikeQuestion(query)) return null;
    // Lexical is already decisive (top-1 clear of top-2): keep it exactly, no network call.
    if (ranked.length > 1 && ranked[0].score - ranked[1].score >= SEMANTIC_CONFIDENT_MARGIN) return null;
    const known = new Set(safeItems(files).map((f) => f?.filePath));
    const candidates = await semanticCandidates({
      rootDir: absoluteRoot,
      query,
      // Vectors can outlive a deleted/renamed file: only paths in the current index qualify.
      accept: (filePath) => known.has(filePath) && (includeLikelyTestFiles || !isLikelyTestFilePath(filePath)),
      weight: mirrorPrior,
    });
    const fused = fuseSemantic({ ranked, candidates });
    if (!fused) laneStatus.fellBack = true;
    return fused;
  } catch {
    laneStatus.fellBack = true;
    return null;
  }
}

// Opt-in lane fusion (default OFF): a weak natural-language query (best score below
// FUSION_WEAK_SCORE, >= FUSION_MIN_TOKENS tokens) is re-ranked by RRF over the scored list
// and a hashed-embedding lane (the retriever.js vector lane). Enabled by
// `.ukit/storage/config.json` -> index.fusion === true or UKIT_INDEX_FUSION=1. The flag is
// read only after the weak gate passes, and contentLane:false callers (hooks/resolveContext)
// never reach it. Never throws; async fs only.
const FUSION_WEAK_SCORE = 6;
const FUSION_MIN_TOKENS = 4;
const FUSION_RRF_K = 5;
const FUSION_VECTOR_WEIGHT = 1;
const FUSION_LANE_LIMIT = 100;
const FUSION_DOC_VECTORS = new WeakMap();

// Inlined copy of src/core/codeintel/vectorProvider.js hashVectorize/cosine (256 dims, FNV-1a
// word + trigram features, L2-normalized) so the shipped index-core.mjs stays dependency-free.
function fusionFnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function hashVectorize(text) {
  const dims = 256;
  const vec = new Array(dims).fill(0);
  for (const token of String(text ?? '').split(/[^A-Za-z0-9_$]+/).map((t) => t.toLowerCase()).filter(Boolean)) {
    vec[fusionFnv1a(`w:${token}`) % dims] += 1;
    const padded = `#${token}#`;
    for (let i = 0; i + 3 <= padded.length; i += 1) vec[fusionFnv1a(`t:${padded.slice(i, i + 3)}`) % dims] += 0.1;
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (norm > 0) for (let i = 0; i < dims; i += 1) vec[i] /= norm;
  return vec;
}

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

async function isFusionEnabled(absoluteRoot) {
  if (process.env.UKIT_INDEX_FUSION === '1') return true;
  if (process.env.UKIT_INDEX_FUSION === '0') return false;
  try {
    const config = JSON.parse(await fs.readFile(path.join(absoluteRoot, '.ukit', 'storage', 'config.json'), 'utf8'));
    return config?.index?.fusion === true;
  } catch {
    return false;
  }
}

async function fuseWeakQuery({ absoluteRoot, query, ranked, searchDescriptorsByFile, includeLikelyTestFiles }) {
  try {
    if (!(await isFusionEnabled(absoluteRoot))) return null;
    let docVectors = FUSION_DOC_VECTORS.get(searchDescriptorsByFile);
    if (!docVectors) {
      docVectors = new Map();
      for (const [filePath, descriptor] of searchDescriptorsByFile) {
        docVectors.set(filePath, hashVectorize(`${filePath} ${(descriptor.symbols ?? []).map((s) => s.name).join(' ')}`));
      }
      FUSION_DOC_VECTORS.set(searchDescriptorsByFile, docVectors);
    }
    const queryVector = hashVectorize(query);
    const vectorLane = [];
    for (const [filePath, vector] of docVectors) {
      if (isLikelyTestFilePath(filePath) && !includeLikelyTestFiles) continue;
      const similarity = cosineSimilarity(queryVector, vector);
      if (similarity > 0) vectorLane.push([filePath, similarity]);
    }
    vectorLane.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const vectorPaths = vectorLane.slice(0, FUSION_LANE_LIMIT).map(([filePath]) => filePath);
    const indexPaths = ranked.slice(0, FUSION_LANE_LIMIT).map((entry) => entry.filePath);
    const rrf = new Map();
    indexPaths.forEach((filePath, i) => rrf.set(filePath, (rrf.get(filePath) ?? 0) + 1 / (FUSION_RRF_K + i + 1)));
    vectorPaths.forEach((filePath, i) => rrf.set(filePath, (rrf.get(filePath) ?? 0) + FUSION_VECTOR_WEIGHT / (FUSION_RRF_K + i + 1)));
    const byPath = new Map(ranked.map((entry) => [entry.filePath, entry]));
    const order = [...rrf.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([filePath]) => filePath);
    const floor = ranked[ranked.length - 1].score;
    const merged = order.map((filePath) => byPath.get(filePath)
      ?? { filePath, score: Math.min(0.01, floor), reasons: ['fusion:vector'], tests: [] });
    await emitFusionTelemetry(absoluteRoot, { query, indexPaths, vectorPaths, mergedPaths: merged.map((e) => e.filePath) });
    return merged;
  } catch {
    return null;
  }
}

// Same event shape and file as retriever.js emitRetrieverLaneTelemetry (query stored as sha256).
async function emitFusionTelemetry(absoluteRoot, { query, indexPaths, vectorPaths, mergedPaths }) {
  try {
    const event = {
      ts: Date.now(),
      query: createHash('sha256').update(String(query ?? '')).digest('hex'),
      mode: 'index-query',
      lanes: {
        index: { hits: indexPaths.length, weightUsed: 1, paths: indexPaths },
        vector: { hits: vectorPaths.length, weightUsed: FUSION_VECTOR_WEIGHT, paths: vectorPaths },
      },
      mergedPaths: mergedPaths.slice(0, 100),
      merge: 'rrf',
    };
    const filePath = path.join(absoluteRoot, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await withFileLock(filePath, async () => {
      try {
        const st = await fs.stat(filePath);
        if (st.size > 256 * 1024) {
          const kept = (await fs.readFile(filePath, 'utf8')).split('\n').filter(Boolean).slice(-2000);
          await fs.writeFile(filePath, kept.length ? `${kept.join('\n')}\n` : '', 'utf8');
        }
      } catch {
        // Missing file is fine; append below recreates it.
      }
      await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, 'utf8');
    });
  } catch {
    // Telemetry is advisory.
  }
}

// The `callable` symbol regex matches any `const x = (`, so it also captures plain
// parenthesised expressions such as `const rows = (items ?? [])`. Harmless for fuzzy
// ranking, misleading in an outline that is read as a map of the file's API. Those rows
// stay in symbols.json and are dropped here instead.
function isFunctionLikeSignature(signature) {
  const normalized = String(signature ?? '');
  // computeSignature only appends `=>` directly after a balanced parameter list, so a
  // trailing arrow is a reliable marker and body text that merely contains one is not.
  if (normalized.endsWith('=>')) {
    return true;
  }
  // `function`/`class` must belong to the declaration head, not to body text the bounded
  // scan happened to include.
  return /\b(?:function|class)\b/.test(normalized.split('(')[0]);
}

// Reads symbols.json through the existing readArtifact cache (no new file reads, no new
// cache). Never throws: an absent file, a missing artifact, or a stale schema all resolve
// to [] so callers can render an outline block unconditionally.
const OUTLINE_WINDOW = 12; // matches OUTLINE_SYMBOLS_LIMIT in the CLI printers

// `focus`: symbol names the query matched (see queryMatchedSymbolNames); they are pinned into
// the first OUTLINE_WINDOW rows even when unexported, so the printed outline shows the hit.
export async function getFileOutline({ rootDir = process.cwd(), filePath, limit = 12, focus = null } = {}) {
  if (!filePath) {
    return Object.freeze([]);
  }

  const absoluteRoot = path.resolve(rootDir);
  const symbolsArtifact = await readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols);
  const safeSymbolsArtifact = ensureArtifact(symbolsArtifact);
  if (safeSymbolsArtifact.schemaVersion !== INDEX_SCHEMA_VERSION) {
    return Object.freeze([]);
  }

  const rows = safeItems(safeSymbolsArtifact)
    .filter((item) => item?.filePath === filePath && item?.line !== null && item?.line !== undefined)
    .filter((item) => item?.type !== 'callable' || isFunctionLikeSignature(item?.signature))
    .sort((a, b) => a.line - b.line);

  const seenNames = new Set();
  const deduped = [];
  for (const item of rows) {
    if (seenNames.has(item.name)) {
      continue;
    }
    seenNames.add(item.name);
    deduped.push(item);
  }
  // The first OUTLINE_WINDOW rows (what the CLI prints) hold exported/top-level symbols
  // first; unexported functions and class methods only take the remaining slots. Each
  // part stays in line order, and rows beyond the window follow in line order.
  const window = Number.isFinite(limit) ? limit : OUTLINE_WINDOW;
  let kept = deduped;
  if (deduped.length > window) {
    const pinned = new Set(focus ?? []);
    const isPinned = (item) => pinned.has(item.name);
    const ranked = [
      ...deduped.filter(isPinned),
      ...deduped.filter((item) => !isPinned(item) && !isLocalOutlineRow(item)),
      ...deduped.filter((item) => !isPinned(item) && isLocalOutlineRow(item)),
    ];
    const head = ranked.slice(0, window).sort((a, b) => a.line - b.line);
    const inHead = new Set(head);
    kept = [...head, ...deduped.filter((item) => !inHead.has(item))];
  }

  return Object.freeze(
    kept.slice(0, limit).map((item) => Object.freeze({
      line: item.line,
      name: item.name,
      type: item.type,
      signature: item.signature ?? null,
    })),
  );
}

async function readArtifact(rootDir, artifactName) {
  const artifactPath = getArtifactPath(path.resolve(rootDir), artifactName);

  if (!ARTIFACT_CACHE.has(artifactPath)) {
    setBoundedCacheEntry(
      ARTIFACT_CACHE,
      artifactPath,
      fs.readFile(artifactPath, 'utf8')
        .then((content) => {
          try {
            return JSON.parse(content);
          } catch {
            ARTIFACT_CACHE.delete(artifactPath);
            return null;
          }
        })
        .catch((error) => {
          ARTIFACT_CACHE.delete(artifactPath);
          return null;
        }),
    );
  }

  return ARTIFACT_CACHE.get(artifactPath);
}

async function loadQuerySearchBundle(rootDir) {
  const absoluteRoot = path.resolve(rootDir);

  if (!QUERY_SEARCH_BUNDLE_CACHE.has(absoluteRoot)) {
    setBoundedCacheEntry(
      QUERY_SEARCH_BUNDLE_CACHE,
      absoluteRoot,
      Promise.all([
        readArtifact(absoluteRoot, INDEX_ARTIFACTS.files),
        readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols),
      ])
        .then(([files, symbols]) => {
          // C92-B-03: same schema contract getFileOutline applies — a mismatched
          // artifact reads as empty instead of feeding ranking.
          const safeFiles = safeSchemaArtifact(files);
          const safeSymbols = safeSchemaArtifact(symbols);
          const symbolMap = groupBy(safeItems(safeSymbols), (item) => item.filePath);
          const searchDescriptorsByFile = buildFileSearchDescriptors(safeItems(safeFiles), symbolMap);
          return {
            files: safeFiles,
            searchDescriptorsByFile,
            tokenWeights: buildTokenWeights(searchDescriptorsByFile),
          };
        })
        .catch((error) => {
          QUERY_SEARCH_BUNDLE_CACHE.delete(absoluteRoot);
          throw error;
        }),
    );
  }

  return QUERY_SEARCH_BUNDLE_CACHE.get(absoluteRoot);
}

async function loadQuerySupportBundle(rootDir) {
  const absoluteRoot = path.resolve(rootDir);

  if (!QUERY_SUPPORT_BUNDLE_CACHE.has(absoluteRoot)) {
    setBoundedCacheEntry(
      QUERY_SUPPORT_BUNDLE_CACHE,
      absoluteRoot,
      loadQuerySearchBundle(absoluteRoot)
        .then(({ files }) => Promise.all([
          Promise.resolve(files),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.imports),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.archetypes),
        ]))
        .then(([files, imports, testsMap, hotspots, archetypes]) => {
          const safeFiles = safeSchemaArtifact(files);
          const safeImports = safeSchemaArtifact(imports);
          const safeTestsMap = safeSchemaArtifact(testsMap);
          const safeHotspots = safeSchemaArtifact(hotspots);
          const safeArchetypes = safeSchemaArtifact(archetypes);
          const indexedFileSet = new Set(safeItems(safeFiles).map((item) => item.filePath));
          const aliasContextPromise = importsNeedAliasContext(safeItems(safeImports))
            ? loadImportAliasContext({ rootDir: absoluteRoot })
            : Promise.resolve(null);
          return aliasContextPromise.then((importAliasContext) => {
            const { resolvedImportsBySource, importersByTarget } = buildResolvedImportGraphs(
              absoluteRoot,
              safeItems(safeImports),
              indexedFileSet,
              importAliasContext,
            );

            return {
              hotspotScores: new Map(safeItems(safeHotspots).map((item) => [item.filePath, item.count])),
              testsMapBySource: new Map(safeItems(safeTestsMap).map((item) => [item.sourceFile, item.tests ?? []])),
              resolvedImportsBySource,
              importersByTarget,
              archetypeByFile: new Map(safeItems(safeArchetypes).map((item) => [item.filePath, item.archetype])),
            };
          });
        })
        .catch((error) => {
          QUERY_SUPPORT_BUNDLE_CACHE.delete(absoluteRoot);
          throw error;
        }),
    );
  }

  return QUERY_SUPPORT_BUNDLE_CACHE.get(absoluteRoot);
}

function dedupe(values) {
  return [...new Set(values)];
}

// ── Ranking constants (kept identical in template index-core.mjs) ──
const PATH_EXACT_SCORE = 60;
const PATH_SUFFIX_SCORE = 48;
const PATH_BASENAME_SCORE = 40;
const SYMBOL_EXACT_SCORE = 40;
const LOCAL_SYMBOL_FACTOR = 0.85; // unexported symbols (local function/class, method, unexported type) rank below an exported symbol of the same name
const SYMBOL_DECAY = 0.35; // k-th best symbol of a file adds score * SYMBOL_DECAY^k
const SYMBOL_REASON_LIMIT = 3;
const MIN_SUBSTRING_TOKEN_LENGTH = 3;
const BOOST_LIFT_RATIO = 0.2; // import/hotspot/archetype boosts may add at most this share of a direct score (+1)
const CONTENT_LANE_CONFIDENT_SCORE = 30; // a best direct score at/above this (exact symbol or path hit) skips the content lane
const CONTENT_LANE_MIN_TOKENS = 3; // shorter queries are names, not messages
const CONTENT_LANE_LIMIT = 40; // candidates only share tokens somewhere in the file; the same-line check below keeps the real ones
const CONTENT_LANE_CODE_EXT = /\.(?:m?js|cjs|jsx?|tsx?|vue|svelte|sql|sh|py|go|java|cs|php|rb|rs)$/i; // docs/data files quote queries verbatim (baselines, logs); only source carries error strings
const CONTENT_LANE_BONUS = 14; // added to a file that already has a direct score
const CONTENT_LANE_ONLY_SCORE = 13; // base for a file found only by content; below CONTENT_LANE_CONFIDENT_SCORE by design
const CONTENT_LANE_MAX_FILES = 1500; // files read per query, in priority order (primary bound)
const CONTENT_LANE_MAX_BYTES = 24 * 1024 * 1024; // characters read per query (primary bound)
const CONTENT_LANE_MAX_FILE_BYTES = 512 * 1024; // larger files are generated/data, never scanned
const CONTENT_LANE_BATCH = 24;
const CONTENT_LANE_NATIVE_CHUNK = 240; // files per native probe request (ten batches)
const CONTENT_LANE_SAFETY_MS = 5000; // safety cap only: hitting it reports 'time-budget', normal runs never do
const BOOST_ONLY_RATIO = 0.3; // files with no direct match stay below this share of the best direct score

// Rarity weight per token in (0,1]: a token present in nearly every file is worth
// ~ln2/ln(1+N), a token unique to one file is worth 1. Computed once per bundle.
function buildTokenWeights(searchDescriptorsByFile) {
  const docFrequency = new Map();
  for (const descriptor of searchDescriptorsByFile.values()) {
    const seen = new Set(descriptor.path.tokens);
    for (const symbol of descriptor.symbols) {
      for (const token of symbol.descriptor.tokens) {
        seen.add(token);
      }
    }
    for (const token of seen) {
      docFrequency.set(token, (docFrequency.get(token) ?? 0) + 1);
    }
  }
  const total = searchDescriptorsByFile.size;
  const denominator = Math.log(1 + total) || 1;
  const weights = new Map();
  for (const [token, count] of docFrequency) {
    weights.set(token, Math.max(0.05, Math.log(1 + total / count) / denominator));
  }
  return weights;
}

// Prior applied after scoring so an original beats its mirror copy on ties without
// hiding the mirror: root installed copies < template_project < everything else.
function mirrorPrior(filePath) {
  if (/^\.(?:claude|codex|omp)\//.test(filePath)) {
    return 0.8;
  }
  if (filePath.startsWith('template_project/')) {
    return 0.85;
  }
  return 1;
}

function normalizePathQuery(rawQuery) {
  const value = String(rawQuery ?? '').trim().toLowerCase().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  return value.length >= 3 && !/\s/.test(value) ? value : '';
}

// Exact path / path-suffix (whole segments) / basename match for single-term queries.
function scorePathQuery(pathQuery, filePath) {
  if (!pathQuery) {
    return null;
  }
  const lower = filePath.toLowerCase();
  const noExt = lower.replace(/\.[a-z0-9]+$/, '');
  if (pathQuery === lower) {
    return { score: PATH_EXACT_SCORE, reason: `path_exact:${filePath}` };
  }
  if (pathQuery.includes('/')) {
    if (noExt === pathQuery || lower.endsWith(`/${pathQuery}`) || noExt.endsWith(`/${pathQuery}`)) {
      return { score: PATH_SUFFIX_SCORE, reason: `path_suffix:${pathQuery}` };
    }
    return null;
  }
  const base = lower.slice(lower.lastIndexOf('/') + 1);
  if (pathQuery === base || pathQuery === base.replace(/\.[a-z0-9]+$/, '')) {
    return { score: PATH_BASENAME_SCORE, reason: `path_basename:${pathQuery}` };
  }
  return null;
}

function scoreDirectFileMatch({ queryDescriptor, rawQuery = '', filePath, searchDescriptor, tokenWeights = null }) {
  let score = 0;
  const reasons = [];
  const weightOf = (token) => tokenWeights?.get(token) ?? 1;

  const pathHit = scorePathQuery(normalizePathQuery(rawQuery), filePath);
  if (pathHit) {
    score += pathHit.score;
    reasons.push(pathHit.reason);
  }

  if (
    queryDescriptor.compact.length >= 6
    && searchDescriptor.path.compact.includes(queryDescriptor.compact)
  ) {
    score += 6;
    reasons.push(`path_compact:${queryDescriptor.compact}`);
  }

  for (const token of queryDescriptor.tokens) {
    if (searchDescriptor.path.tokens.has(token)) {
      score += 3 * weightOf(token);
      reasons.push(`path_token:${token}`);
    } else if (token.length >= MIN_SUBSTRING_TOKEN_LENGTH && searchDescriptor.path.rawLower.includes(token)) {
      score += weightOf(token);
      reasons.push(`path_contains:${token}`);
    }
  }

  const symbolHits = [];
  for (const symbolDescriptor of searchDescriptor.symbols) {
    if (
      queryDescriptor.compact.length >= 4
      && symbolDescriptor.descriptor.compact === queryDescriptor.compact
    ) {
      symbolHits.push({ score: SYMBOL_EXACT_SCORE * (symbolDescriptor.local ? LOCAL_SYMBOL_FACTOR : 1), reasons: [`symbol_exact:${symbolDescriptor.name}`] });
      continue;
    }

    let symbolScore = 0;
    const symbolReasons = [];
    if (
      queryDescriptor.compact.length >= 6
      && symbolDescriptor.descriptor.compact.includes(queryDescriptor.compact)
    ) {
      symbolScore += 5;
      symbolReasons.push(`symbol_compact:${symbolDescriptor.name}`);
    }

    let symbolContributed = false;

    for (const token of queryDescriptor.tokens) {
      if (symbolDescriptor.descriptor.tokens.has(token)) {
        symbolScore += 3 * weightOf(token);
        symbolContributed = true;
        symbolReasons.push(`symbol_token:${symbolDescriptor.name}:${token}`);
      } else if (token.length >= MIN_SUBSTRING_TOKEN_LENGTH && symbolDescriptor.descriptor.rawLower.includes(token)) {
        symbolScore += weightOf(token);
        symbolContributed = true;
        symbolReasons.push(`symbol_contains:${symbolDescriptor.name}`);
      }
    }

    // Fuzzy floor for misspelt or compacted symbol queries ('custmer_code' →
    // 'customer_code'): subsequence or bounded edit-distance match on the
    // already-precomputed compacts. Only fires when the symbol earned nothing
    // from the stronger tiers above.
    if (!symbolContributed && queryDescriptor.compact.length >= 6) {
      if (symbolFuzzyMatches(queryDescriptor.compact, symbolDescriptor.descriptor.compact)) {
        symbolScore += 3;
        symbolReasons.push(`symbol_fuzzy:${symbolDescriptor.name}`);
      }
    }

    if (symbolScore > 0) {
      symbolHits.push({ score: symbolScore * (symbolDescriptor.local ? LOCAL_SYMBOL_FACTOR : 1), reasons: symbolReasons });
    }
  }

  // Best symbol dominates; further symbols add with sharp diminishing returns so
  // file size (symbol count) cannot outvote match quality.
  symbolHits.sort((a, b) => b.score - a.score);
  let decay = 1;
  symbolHits.forEach((hit, index) => {
    score += hit.score * decay;
    decay *= SYMBOL_DECAY;
    if (index < SYMBOL_REASON_LIMIT) {
      reasons.push(...hit.reasons);
    }
  });

  return {
    score,
    reasons: dedupe(reasons),
    filePath,
  };
}

// Import-graph, hotspot and archetype boosts are context, not evidence: they may
// reorder near-equal direct matches but never lift a weak match over a strong one,
// and files with no direct match stay below the best direct match.
function capBoostLift({ directScores, scores }) {
  let maxDirect = 0;
  for (const entry of directScores.values()) {
    maxDirect = Math.max(maxDirect, entry.score);
  }
  for (const [filePath, entry] of scores) {
    const base = directScores.get(filePath)?.score;
    if (base === undefined) {
      entry.score = Math.min(entry.score, BOOST_ONLY_RATIO * maxDirect);
    } else {
      entry.score = base + Math.min(Math.max(entry.score - base, 0), BOOST_LIFT_RATIO * base + 1);
    }
  }
  return scores;
}

function finalizeScore(entry) {
  return Number((entry.score * mirrorPrior(entry.filePath)).toFixed(2));
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(item);
  }
  return map;
}

// Fuzzy predicate shared by scoreDirectFileMatch and resolveSymbolCandidates:
// ordered containment (either direction, on tokens or compacts) or a bounded
// Damerau distance. Cheap length gates run first so the common non-fuzzy case
// never builds a distance matrix.
function symbolFuzzyMatches(queryCompact, symbolCompact) {
  if (!queryCompact || !symbolCompact) {
    return false;
  }
  if (Math.abs(queryCompact.length - symbolCompact.length) > 2) {
    return false;
  }
  if (isCompactCharSubsequence(queryCompact, symbolCompact) || isCompactCharSubsequence(symbolCompact, queryCompact)) {
    return true;
  }
  if (
    queryCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
    && symbolCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
    && boundedDamerauDistance(queryCompact, symbolCompact, 2) <= 2
  ) {
    return true;
  }
  return false;
}

// ── Symbol-level resolution ──
// Ranks symbol rows against a (possibly misspelt or phrase-form) query:
// exact > normalized (case/underscore/hyphen/camel-insensitive) > ordered
// token/compact subsequence > bounded edit distance. Fuzzy-only results never
// auto-substitute: they carry confidence 'fuzzy' and needsConfirmation, and any
// tie inside `scoreMargin` marks the whole leading band ambiguous.
export function resolveSymbolCandidates(query, symbols, { limit = 8, scoreMargin = 5 } = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery || !Array.isArray(symbols)) {
    return [];
  }

  const baseTokens = normalizeIdentifierTokens(normalizedQuery);
  if (baseTokens.length === 0) {
    return [];
  }
  const baseCompact = baseTokens.join('');
  const variants = expandIdentifierQueryVariants(normalizedQuery);

  const rows = [];
  const seen = new Set();
  for (const symbol of symbols) {
    if (!symbol || typeof symbol?.name !== 'string') {
      continue;
    }
    const symbolTokens = normalizeIdentifierTokens(symbol.name);
    if (symbolTokens.length === 0) {
      continue;
    }
    const dedupeKey = `${symbol.name}\u0000${symbol.filePath ?? ''}\u0000${symbol.parent ?? ''}\u0000${symbol.schema ?? ''}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    const match = scoreSymbolCandidate({
      query: normalizedQuery,
      baseTokens,
      baseCompact,
      variants,
      symbol,
      symbolTokens,
      symbolCompact: symbolTokens.join(''),
    });
    if (match) {
      rows.push(match);
    }
  }

  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || String(a.filePath ?? '').localeCompare(String(b.filePath ?? '')));

  const top = rows.slice(0, Math.max(limit, 0));
  const topScore = top[0]?.score ?? 0;
  const ambiguousBand = top.filter((candidate) => topScore - candidate.score <= scoreMargin);
  const ambiguous = ambiguousBand.length > 1;

  return top.map((candidate) => ({
    ...candidate,
    needsConfirmation: candidate.confidence === 'fuzzy' || ambiguous,
  }));
}

function scoreSymbolCandidate({ query, baseTokens, baseCompact, variants, symbol, symbolTokens, symbolCompact }) {
  const row = {
    name: symbol.name,
    filePath: symbol.filePath ?? null,
    line: Number.isFinite(symbol.line) ? symbol.line : null,
    kind: symbol.type ?? 'symbol',
    parent: symbol.parent ?? null,
    schema: symbol.schema ?? null,
  };

  if (symbol.name === query) {
    return { ...row, score: 100, reason: 'exact', confidence: 'exact' };
  }
  if (symbolCompact === baseCompact) {
    return { ...row, score: 90, reason: 'normalized', confidence: 'high' };
  }

  let best = null;
  for (const variantTokens of variants) {
    const variantCompact = variantTokens.join('');
    if (isOrderedTokenSubsequence(variantTokens, symbolTokens)) {
      const candidate = { score: 70, reason: 'token-subsequence' };
      if (!best || candidate.score > best.score) {
        best = candidate;
      }
    }
    if (isCompactCharSubsequence(variantCompact, symbolCompact)) {
      const candidate = { score: 65, reason: 'compact-subsequence' };
      if (!best || candidate.score > best.score) {
        best = candidate;
      }
    }
    if (
      variantCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
      && symbolCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
    ) {
      const distance = boundedDamerauDistance(variantCompact, symbolCompact, 2);
      if (distance <= 2) {
        const candidate = { score: 60 - distance * 10, reason: `edit-distance:${distance}` };
        if (!best || candidate.score > best.score) {
          best = candidate;
        }
      }
    }
  }

  if (!best) {
    return null;
  }
  return { ...row, ...best, confidence: 'fuzzy' };
}

// Loads symbols.json (schema-gated, poisoned rows dropped) and resolves the
// query against every indexed symbol row, including SQL columns and
// global-registered frontend functions.
export async function querySymbolCandidates({ rootDir = process.cwd(), query, limit = 8, scoreMargin = 5 } = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery) {
    return [];
  }

  const absoluteRoot = path.resolve(rootDir);
  const symbolsArtifact = await readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols);
  const safeSymbolsArtifact = safeSchemaArtifact(symbolsArtifact);
  return resolveSymbolCandidates(normalizedQuery, safeItems(safeSymbolsArtifact), { limit, scoreMargin });
}

// ── Fallback source search (index unavailable) ──
// Bounded ripgrep-first text search so query-index / impact-context can answer
// from source when the index is missing or its rebuild fails. `rg` runs via
// child_process when present; otherwise (or on rg failure) a bounded node
// directory walk honors the same ignore-dir set as the index builder. Rows are
// { filePath, line } and require EVERY query token to appear in the file.
export const FALLBACK_SEARCH_IGNORE_DIRS = [
  'node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel',
  '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp',
  'vendor', '.venv', 'venv',
];
const FALLBACK_SEARCH_IGNORE_DIR_SET = new Set(FALLBACK_SEARCH_IGNORE_DIRS);
const FALLBACK_SEARCH_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.sql', '.json',
  '.md', '.yaml', '.yml', '.sh', '.css', '.scss', '.sass', '.less', '.html',
]);
const FALLBACK_SEARCH_DEFAULTS = {
  maxFiles: 2000,
  maxFileBytes: 512 * 1024,
  rgTimeoutMs: 5000,
  // Traversal bounds: maxFiles caps MATCHED candidates only, so the walk also needs a cap on
  // everything it merely visits (huge SQL/data trees, generated dirs not in the ignore set).
  maxEntries: 20000,
  maxDepth: 12,
  maxVerify: 400,
  walkBudgetMs: 3000,
};

export async function boundedSourceSearch({
  rootDir = process.cwd(),
  query,
  limit = 8,
  maxFiles = FALLBACK_SEARCH_DEFAULTS.maxFiles,
  maxFileBytes = FALLBACK_SEARCH_DEFAULTS.maxFileBytes,
  engine = 'auto',
  maxEntries = FALLBACK_SEARCH_DEFAULTS.maxEntries,
  maxDepth = FALLBACK_SEARCH_DEFAULTS.maxDepth,
  maxVerify = FALLBACK_SEARCH_DEFAULTS.maxVerify,
  walkBudgetMs = FALLBACK_SEARCH_DEFAULTS.walkBudgetMs,
} = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery) {
    return [];
  }
  const truncation = new Set();
  const foldedQuery = buildSearchDescriptor(normalizedQuery).rawLower;
  const tokens = [...new Set(normalizeIdentifierTokens(foldedQuery))];
  if (tokens.length === 0) {
    return [];
  }

  const absoluteRoot = path.resolve(rootDir);
  let candidatePaths = null;
  if (engine === 'auto') {
    candidatePaths = await ripgrepCandidatePaths({ absoluteRoot, tokens, maxFileBytes });
  }
  if (candidatePaths === null) {
    candidatePaths = await walkCandidatePaths({
      absoluteRoot, maxFiles, maxFileBytes, maxEntries, maxDepth, walkBudgetMs, truncation,
    });
  }

  const rows = [];
  let verified = 0;
  for (const relativePath of candidatePaths) {
    if (verified >= maxVerify) {
      truncation.add('verify-cap');
      break;
    }
    verified += 1;
    const verification = await readMatchingLine(absoluteRoot, relativePath, tokens, maxFileBytes);
    if (!verification) {
      continue;
    }
    rows.push({ filePath: relativePath, line: verification.line, reason: 'fallback-search' });
    if (rows.length >= Math.max(limit, 0)) {
      break;
    }
  }
  // A partial scan must never read as exhaustive: callers that care read `rows.truncated`
  // (non-enumerable, so array equality and JSON output are unchanged).
  Object.defineProperty(rows, 'truncated', { value: [...truncation], enumerable: false });
  return rows;
}

function execFileRipgrep(args, timeoutMs) {
  return new Promise((resolve) => {
    execFile('rg', args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) {
        // rg exit code 1 = "no matches" (a valid empty answer; error.code is the
        // number 1). A spawn failure (code 'ENOENT'), a timeout, or exit ≥2
        // means rg is unusable and the walk must take over.
        resolve(error.code === 1 ? [] : null);
        return;
      }
      resolve(String(stdout ?? ''));
    });
  });
}

async function ripgrepCandidatePaths({ absoluteRoot, tokens, maxFileBytes }) {
  const stdout = await execFileRipgrep(
    [
      '-i', '--no-heading', '--line-number', '--max-count', '3',
      '--max-filesize', String(Math.round(maxFileBytes / 1024)) + 'K',
      ...FALLBACK_SEARCH_IGNORE_DIRS.flatMap((dir) => ['--glob', `!${dir}/**`]),
      '--glob', '!**/*.min.*',
      ...tokens.flatMap((token) => ['-e', token]),
      absoluteRoot,
    ],
    FALLBACK_SEARCH_DEFAULTS.rgTimeoutMs,
  );
  if (stdout === null) {
    return null;
  }

  const paths = [];
  const seen = new Set();
  for (const line of stdout.split('\n')) {
    const separator = line.indexOf(':');
    if (separator <= 0) {
      continue;
    }
    const matchedPath = line.slice(0, separator);
    if (!matchedPath || seen.has(matchedPath)) {
      continue;
    }
    seen.add(matchedPath);
    const relativePath = path.relative(absoluteRoot, matchedPath).replace(/\\/g, '/');
    if (relativePath && !relativePath.startsWith('..')) {
      paths.push(relativePath);
    }
  }
  return paths;
}

// Depth-first walk collecting candidate text files (size- and count-bounded).
// Token verification happens once in boundedSourceSearch, so the walk only
// filters by ignore-set, extension, and size.
async function walkCandidatePaths({
  absoluteRoot, maxFiles, maxFileBytes, maxEntries, maxDepth, walkBudgetMs, truncation = new Set(),
}) {
  const results = [];
  let visited = 0;
  const deadline = Date.now() + walkBudgetMs;
  const exhausted = () => {
    if (results.length >= maxFiles) { truncation.add('max-files'); return true; }
    if (visited >= maxEntries) { truncation.add('max-entries'); return true; }
    if (Date.now() > deadline) { truncation.add('time-budget'); return true; }
    return false;
  };

  const walk = async (dir, depth) => {
    if (exhausted()) {
      return;
    }
    if (depth > maxDepth) {
      truncation.add('max-depth');
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (exhausted()) {
        return;
      }
      visited += 1;
      if (entry.isSymbolicLink()) {
        continue; // never follow links out of the tree (cycles, escapes)
      }
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (FALLBACK_SEARCH_IGNORE_DIR_SET.has(entry.name) || entry.name.startsWith('.')) {
          continue;
        }
        await walk(entryPath, depth + 1);
        continue;
      }
      if (!entry.isFile() || !FALLBACK_SEARCH_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }
      try {
        const stat = await fs.stat(entryPath);
        if (stat.size > maxFileBytes) {
          continue;
        }
      } catch {
        continue;
      }
      results.push(path.relative(absoluteRoot, entryPath).replace(/\\/g, '/'));
    }
  };

  await walk(absoluteRoot, 0);
  return results;
}

async function readMatchingLine(absoluteRoot, relativePath, tokens, maxFileBytes) {
  if (!relativePath) {
    return null;
  }
  let content;
  try {
    content = await fs.readFile(path.join(absoluteRoot, relativePath), 'utf8');
  } catch {
    return null;
  }
  if (content.length > maxFileBytes) {
    return null;
  }
  const foldedContent = buildSearchDescriptor(content.slice(0, 64 * 1024)).rawLower;
  if (!tokens.every((token) => foldedContent.includes(token))) {
    return null;
  }
  const rawLines = content.split('\n');
  const foldedLines = foldedContent.split('\n');
  for (const [index, rawLine] of rawLines.entries()) {
    const foldedLine = foldedLines[index] ?? '';
    if (tokens.every((token) => foldedLine.includes(token))) {
      return { line: index + 1 };
    }
  }
  // All tokens present in the file but never on one line — still a hit; point
  // at the first line containing any token.
  for (const [index, rawLine] of rawLines.entries()) {
    const foldedLine = foldedLines[index] ?? '';
    if (tokens.some((token) => foldedLine.includes(token))) {
      return { line: index + 1 };
    }
  }
  return { line: null };
}

function buildFileSearchDescriptors(files, symbolMap) {
  const descriptors = new Map();

  for (const file of files) {
    const filePath = file.filePath;
    descriptors.set(
      filePath,
      createFileSearchDescriptor({
        filePath,
        symbols: symbolMap.get(filePath) ?? [],
      }),
    );
  }

  return descriptors;
}

// Rows whose declaration is not exported. 'callable' keeps its pre-3.5.4 weight.
// Outline-only: a 'callable' const without `export` is also unexported.
function isLocalOutlineRow(item) {
  return isLocalSymbolRow(item) || (item?.type === 'callable' && !/^\s*export\b/.test(item?.signature ?? ''));
}

function isLocalSymbolRow(symbol) {
  const type = symbol?.type;
  if (type === 'local-function' || type === 'local-class' || type === 'method') {
    return true;
  }
  return type === 'type' && !/^\s*export\b/.test(symbol?.signature ?? '');
}

// Single identifiers, questions and non-ASCII (Vietnamese) prose are descriptions of behaviour, not strings
// that appear in source, so they never pay for a content search.
function looksLikeLiteralMessage(query) {
  return /^[\x20-\x7e]+$/.test(query)
    && query.split(/\s+/).length >= CONTENT_LANE_MIN_TOKENS // identifiers and short phrases are symbol queries, never a message
    && !/^(?:how|where|what|why|which|when|who|does|do|is|are|can|find|show|list)\b/i.test(query);
}

// Stable verify order: index evidence first (rarity-weighted overlap of the query tokens with
// each file's path and symbol tokens), originals before mirrors, then path order.
function rankContentLaneFiles({ files, searchDescriptorsByFile, tokenWeights, queryTokens, includeLikelyTestFiles }) {
  const rows = [];
  for (const file of safeItems(files)) {
    const filePath = file?.filePath;
    if (typeof filePath !== 'string' || !CONTENT_LANE_CODE_EXT.test(filePath)) {
      continue;
    }
    if (isLikelyTestFilePath(filePath) && !includeLikelyTestFiles) {
      continue;
    }
    let overlap = 0;
    const descriptor = searchDescriptorsByFile.get(filePath);
    if (descriptor) {
      const seen = new Set(descriptor.path.tokens);
      for (const symbol of descriptor.symbols) {
        for (const token of symbol.descriptor.tokens) {
          seen.add(token);
        }
      }
      for (const token of queryTokens) {
        if (seen.has(token)) {
          overlap += tokenWeights?.get(token) ?? 1;
        }
      }
    }
    rows.push({ filePath, overlap, mirror: mirrorPrior(filePath) < 1 ? 1 : 0, size: Number.isFinite(Number(file.size)) && Number(file.size) >= 0 ? Number(file.size) : null });
  }
  rows.sort((a, b) => (b.overlap - a.overlap) || (a.mirror - b.mirror) || (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0));
  return rows;
}

// Reads files in priority order (batched for speed, consumed in order) until the hit limit or a
// count/byte cap. Caps are checked at batch boundaries on counts and byte totals only, so the
// same tree yields the same hits regardless of machine load.
async function scanContentLane({ absoluteRoot, ordered, tokens, limit }) {
  const hits = [];
  const truncated = new Set();
  if (tokens.length === 0) {
    return { hits, truncated: [] };
  }
  let scanned = 0;
  let bytes = 0;
  const deadline = Date.now() + CONTENT_LANE_SAFETY_MS;
  // Optional native probe (one request per NATIVE_CHUNK files, fetched lazily). The loop below
  // is the single reference: native only supplies a file's `{size, line}` where it is
  // authoritative; every other file, and any native failure, takes the JS read.
  const nativeProbes = new Map();
  let nativeFetched = 0;
  let nativeUsable = true;
  const ensureNativeProbes = async (end) => {
    while (nativeUsable && nativeFetched < Math.min(end, ordered.length)) {
      const chunk = ordered.slice(nativeFetched, nativeFetched + CONTENT_LANE_NATIVE_CHUNK);
      const probes = await nativeGrepFiles(absoluteRoot, chunk.map((row) => row.filePath), tokens, {
        maxBytes: CONTENT_LANE_MAX_FILE_BYTES,
        timeoutMs: Math.max(1, deadline - Date.now()),
      });
      if (!probes) {
        nativeUsable = false;
        return;
      }
      probes.forEach((probe, offset) => {
        if (probe) nativeProbes.set(nativeFetched + offset, probe);
      });
      nativeFetched += chunk.length;
    }
  };
  for (let start = 0; start < ordered.length && hits.length < limit; start += CONTENT_LANE_BATCH) {
    if (scanned >= CONTENT_LANE_MAX_FILES) { truncated.add('max-files'); break; }
    if (bytes >= CONTENT_LANE_MAX_BYTES) { truncated.add('max-bytes'); break; }
    if (Date.now() > deadline) { truncated.add('time-budget'); break; }
    const batch = ordered.slice(start, start + Math.min(CONTENT_LANE_BATCH, CONTENT_LANE_MAX_FILES - scanned));
    await ensureNativeProbes(start + batch.length);
    // Size comes from the index entry, else a stat; an oversized file is skipped before any read.
    const texts = await Promise.all(batch.map(async (row, offset) => {
      if (row.size !== null && row.size > CONTENT_LANE_MAX_FILE_BYTES) {
        return { text: '', size: 0 };
      }
      const probe = nativeProbes.get(start + offset);
      if (probe) {
        return { probe, size: probe.size };
      }
      try {
        const absolute = path.join(absoluteRoot, row.filePath);
        const size = row.size ?? (await fs.stat(absolute)).size;
        if (size > CONTENT_LANE_MAX_FILE_BYTES) {
          return { text: '', size: 0 };
        }
        const text = await fs.readFile(absolute, 'utf8');
        return { text, size: Buffer.byteLength(text, 'utf8') };
      } catch {
        return { text: '', size: 0 };
      }
    }));
    for (const [index, { text, probe, size }] of texts.entries()) {
      scanned += 1;
      bytes += size;
      let line = 0;
      if (probe) {
        line = size > 0 && size <= CONTENT_LANE_MAX_FILE_BYTES ? (probe.lines[0] ?? 0) : 0;
      } else {
        if (text.length === 0 || size > CONTENT_LANE_MAX_FILE_BYTES) {
          continue;
        }
        const lower = text.toLowerCase();
        if (!tokens.every((token) => lower.includes(token))) {
          continue;
        }
        const lineIndex = lower.split('\n').findIndex((candidate) => tokens.every((token) => candidate.includes(token)));
        line = lineIndex >= 0 ? lineIndex + 1 : 0;
      }
      if (line > 0) {
        hits.push({ filePath: batch[index].filePath, line });
        if (hits.length >= limit) {
          break;
        }
      }
    }
  }
  if (scanned >= CONTENT_LANE_MAX_FILES && scanned < ordered.length && hits.length < limit) {
    truncated.add('max-files');
  }
  return { hits, truncated: [...truncated] };
}

function createFileSearchDescriptor({ filePath, symbols }) {
  return {
    path: buildTextSearchDescriptor(filePath),
    symbols: symbols.map((symbol) => ({
      name: symbol.name,
      local: isLocalSymbolRow(symbol),
      descriptor: buildTextSearchDescriptor(symbol.name),
    })),
  };
}

function buildTextSearchDescriptor(value) {
  return buildSearchDescriptor(value);
}

function inferPreferredArchetypes(tokens) {
  const preferred = new Set();

  const addIfAny = (signals, archetypes) => {
    if (!signals.some((signal) => tokens.has(signal))) {
      return;
    }
    for (const archetype of archetypes) {
      preferred.add(archetype);
    }
  };

  addIfAny(['page', 'screen', 'view', 'route'], ['page', 'detail-page', 'form-page', 'list-page']);
  addIfAny(['list'], ['list-page', 'grid']);
  addIfAny(['detail'], ['detail-page', 'page']);
  addIfAny(['form', 'edit', 'create', 'add'], ['form-page']);
  addIfAny(['component', 'widget', 'card', 'button'], ['component']);
  addIfAny(['modal', 'dialog', 'popup'], ['modal']);
  addIfAny(['grid', 'table'], ['grid']);
  addIfAny(['hook', 'composable', 'use'], ['hook', 'composable']);
  addIfAny(['service', 'api', 'client', 'request', 'fetch'], ['api']);
  addIfAny(['store', 'state'], ['store']);
  addIfAny(['util', 'helper', 'format'], ['util']);
  addIfAny(['test', 'spec'], ['test']);

  return preferred;
}

function shouldIncludeLikelyTestFiles(queryDescriptor) {
  return queryDescriptor.tokens.has('test')
    || queryDescriptor.tokens.has('tests')
    || queryDescriptor.tokens.has('spec')
    || queryDescriptor.tokens.has('specs')
    || queryDescriptor.rawLower.includes('.test')
    || queryDescriptor.rawLower.includes('.spec');
}

function applyImportGraphBoosts({
  directScores,
  resolvedImportsBySource,
  importersByTarget,
  testsMapBySource,
}) {
  const scores = cloneScoreMap(directScores);

  for (const [sourceFilePath] of directScores) {
    for (const targetFilePath of resolvedImportsBySource.get(sourceFilePath) ?? []) {
      const target = ensureScoreEntry(scores, targetFilePath, testsMapBySource);
      target.score += 1;
      target.reasons = dedupe([...target.reasons, `imported_by_match:${sourceFilePath}`]);
    }
  }

  for (const [matchedFilePath] of directScores) {
    propagateImporterMatches({
      startFilePath: matchedFilePath,
      scores,
      importersByTarget,
      testsMapBySource,
    });
  }

  return scores;
}

function applyHotspotBoosts({ scores, hotspotScores }) {
  const boostedScores = cloneScoreMap(scores);

  for (const [filePath, entry] of boostedScores) {
    const hotspotCount = hotspotScores.get(filePath) ?? 0;
    if (hotspotCount <= 0) {
      continue;
    }

    entry.score += Math.min(hotspotCount * 2, 8);
    entry.reasons = dedupe([...entry.reasons, `hotspot:${hotspotCount}`]);
  }

  return boostedScores;
}

function cloneScoreMap(scores) {
  const clone = new Map();

  for (const [filePath, entry] of scores) {
    clone.set(filePath, {
      filePath,
      score: entry.score,
      reasons: [...(entry.reasons ?? [])],
      tests: [...(entry.tests ?? [])],
    });
  }

  return clone;
}

function ensureScoreEntry(scores, filePath, testsMapBySource) {
  if (!scores.has(filePath)) {
    scores.set(filePath, {
      filePath,
      score: 0,
      reasons: [],
      tests: testsMapBySource.get(filePath) ?? [],
    });
  }

  return scores.get(filePath);
}

function propagateImporterMatches({
  startFilePath,
  scores,
  importersByTarget,
  testsMapBySource,
}) {
  const visited = new Set([startFilePath]);
  const queue = [{ filePath: startFilePath, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();

    if (current.depth >= MAX_IMPORTER_HOPS) {
      continue;
    }

    for (const importerFilePath of importersByTarget.get(current.filePath) ?? []) {
      if (visited.has(importerFilePath)) {
        continue;
      }
      visited.add(importerFilePath);

      if (isLikelyTestFilePath(importerFilePath)) {
        continue;
      }

      const importer = ensureScoreEntry(scores, importerFilePath, testsMapBySource);
      const scoreDelta = current.depth === 0 ? 2 : 1;
      const reason = current.depth === 0
        ? `imports_match:${startFilePath}`
        : `imports_match_via:${current.filePath}->${startFilePath}`;

      importer.score += scoreDelta;
      importer.reasons = dedupe([...importer.reasons, reason]);
      queue.push({
        filePath: importerFilePath,
        depth: current.depth + 1,
      });
    }
  }
}

function buildResolvedImportGraphs(rootDir, imports, indexedFileSet, importAliasContext) {
  const resolvedImportsBySource = new Map();
  const importersByTarget = new Map();

  for (const edge of imports) {
    if (typeof edge?.from !== 'string' || typeof edge?.to !== 'string' || !edge.from || !edge.to) {
      continue;
    }

    const target = resolveImportSpecifier({
      rootDir,
      fromFilePath: edge.from,
      specifier: edge.to,
      indexedFileSet,
      aliasContext: importAliasContext,
    });
    if (!target) {
      continue;
    }

    if (!resolvedImportsBySource.has(edge.from)) {
      resolvedImportsBySource.set(edge.from, new Set());
    }
    resolvedImportsBySource.get(edge.from).add(target);

    if (!importersByTarget.has(target)) {
      importersByTarget.set(target, new Set());
    }
    importersByTarget.get(target).add(edge.from);
  }

  return {
    resolvedImportsBySource,
    importersByTarget,
  };
}

// ── Index V2: Analog Query ──

export async function queryAnalog({ rootDir = process.cwd(), filePath, limit = 5 } = {}) {
  const normalizedFilePath = String(filePath ?? '').trim();
  if (!normalizedFilePath) {
    return [];
  }

  const absoluteRoot = path.resolve(rootDir);
  const analogCacheKey = JSON.stringify({
    rootDir: absoluteRoot,
    filePath: normalizedFilePath,
    limit,
  });
  if (ANALOG_RESULT_CACHE.has(analogCacheKey)) {
    return ANALOG_RESULT_CACHE.get(analogCacheKey);
  }
  const analogPromise = readArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs)
    .then((analogs) => {
      const safeAnalogs = ensureArtifact(analogs);
      const entry = safeItems(safeAnalogs).find((item) => item.filePath === normalizedFilePath);
      if (!entry) {
        return Object.freeze([]);
      }
      // `entry.analogs` is an item-row field that can be hand-corrupted into a
      // truthy non-array (e.g. analogs: 42) — `?.slice` and `?? []` do not fire
      // on those, so coerce before freezeAnalogResults' .map.
      const entryAnalogs = Array.isArray(entry.analogs) ? entry.analogs : [];
      return freezeAnalogResults(entryAnalogs.slice(0, limit));
    })
    .catch((error) => {
      ANALOG_RESULT_CACHE.delete(analogCacheKey);
      throw error;
    });

  setBoundedCacheEntry(ANALOG_RESULT_CACHE, analogCacheKey, analogPromise);
  return analogPromise;
}

export function clearIndexArtifactCache(rootDir = null) {
  if (!rootDir) {
    ARTIFACT_CACHE.clear();
    QUERY_SEARCH_BUNDLE_CACHE.clear();
    QUERY_SUPPORT_BUNDLE_CACHE.clear();
    QUERY_RESULT_CACHE.clear();
    ANALOG_RESULT_CACHE.clear();
    return;
  }

  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  for (const artifactPath of ARTIFACT_CACHE.keys()) {
    if (artifactPath.startsWith(indexDir)) {
      ARTIFACT_CACHE.delete(artifactPath);
    }
  }

  QUERY_SEARCH_BUNDLE_CACHE.delete(absoluteRoot);
  QUERY_SUPPORT_BUNDLE_CACHE.delete(absoluteRoot);
  for (const cacheKey of QUERY_RESULT_CACHE.keys()) {
    if (cacheKey.includes(`"rootDir":"${escapeJsonString(absoluteRoot)}"`)) {
      QUERY_RESULT_CACHE.delete(cacheKey);
    }
  }
  for (const cacheKey of ANALOG_RESULT_CACHE.keys()) {
    if (cacheKey.includes(`"rootDir":"${escapeJsonString(absoluteRoot)}"`)) {
      ANALOG_RESULT_CACHE.delete(cacheKey);
    }
  }
}

// Names of the symbols a query result matched, parsed from its `symbol_exact:` /
// `symbol_token:` reasons; feed to getFileOutline({ focus }).
export function queryMatchedSymbolNames(result) {
  const names = [];
  for (const reason of result?.reasons ?? []) {
    const match = /^symbol_(?:exact|compact|contains):([^:]+)$/.exec(reason) ?? /^symbol_token:([^:]+):/.exec(reason);
    if (match) {
      names.push(match[1]);
    }
  }
  return names;
}

// Non-enumerable (array equality and JSON stay unchanged), like boundedSourceSearch rows.truncated:
// `contentLane` is true when the content search ran; `contentLaneTruncated` lists why it was cut
// short ('verify-cap', 'time-budget', 'max-files', ...) so a partial scan never reads as "no match".
function withContentLaneStatus(results, ran, truncated, semanticFellBack = false) {
  // results arrive frozen, so copy before attaching the status and freeze again.
  const out = [...results];
  // true when the embedding lane was asked for and returned nothing: callers must not persist this result.
  Object.defineProperty(out, 'semanticFellBack', { value: Boolean(semanticFellBack), enumerable: false });
  Object.defineProperty(out, 'contentLane', { value: ran, enumerable: false });
  Object.defineProperty(out, 'contentLaneTruncated', { value: Object.freeze([...truncated]), enumerable: false });
  return Object.freeze(out);
}

function freezeQueryResults(results) {
  return Object.freeze(
    results.map((item) => Object.freeze({
      ...item,
      reasons: Object.freeze([...(item.reasons ?? [])]),
      tests: Object.freeze([...(item.tests ?? [])]),
    })),
  );
}

function freezeAnalogResults(results) {
  return Object.freeze(results.map((item) => Object.freeze({ ...item })));
}

function ensureArtifact(artifact) {
  if (!artifact || typeof artifact !== 'object') {
    return { items: [] };
  }
  // A schema-current artifact whose `items` is not an array (truncated or
  // hand-corrupted JSON) must degrade to an empty item list — callers iterate
  // `items` unconditionally and a non-array value crashes the query path. Rows
  // that are not objects (null entries from partial writes) are dropped too.
  return {
    ...artifact,
    items: Array.isArray(artifact.items)
      ? artifact.items.filter((entry) => entry && typeof entry === 'object')
      : [],
  };
}

// The cache keys matched against this escaped value are produced by
// JSON.stringify, which escapes control characters (\n, \b, \u00XX, lone
// surrogates) on top of backslash/quote. Hand-escaping only \\ and \" means a
// rootDir containing control characters never matches its own cache keys, so
// clearIndexArtifactCache leaves stale results behind. Reuse JSON.stringify
// itself and strip the surrounding quotes to stay in lockstep.
function escapeJsonString(value) {
  return JSON.stringify(String(value)).slice(1, -1);
}
