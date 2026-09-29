import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, getIndexDir, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, isLikelyTestFilePath } from './paths.js';
import { importsNeedAliasContext, loadImportAliasContext, resolveImportSpecifier } from './importResolution.js';
import { buildSearchDescriptor } from './languageTools.js';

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

export async function queryCodeIndex({ rootDir = process.cwd(), query, limit = 5 } = {}) {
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
  });
  if (QUERY_RESULT_CACHE.has(queryCacheKey)) {
    return QUERY_RESULT_CACHE.get(queryCacheKey);
  }
  const queryPromise = (async () => {
    const { files, searchDescriptorsByFile } = await loadQuerySearchBundle(absoluteRoot);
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
        filePath,
        searchDescriptor,
      });

      if (score > 0) {
        directScores.set(filePath, {
          filePath,
          score,
          reasons: dedupe(reasons),
        });
      }
    }

    if (directScores.size === 0) {
      return Object.freeze([]);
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
    const finalScores = applyHotspotBoosts({
      scores: relatedScores,
      hotspotScores,
    });

    return freezeQueryResults(
      [...finalScores.values()]
        .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
        .slice(0, limit),
    );
  })().catch((error) => {
    QUERY_RESULT_CACHE.delete(queryCacheKey);
    throw error;
  });

  setBoundedCacheEntry(QUERY_RESULT_CACHE, queryCacheKey, queryPromise);
  return queryPromise;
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
export async function getFileOutline({ rootDir = process.cwd(), filePath, limit = 12 } = {}) {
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

  return Object.freeze(
    deduped.slice(0, limit).map((item) => Object.freeze({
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
          return {
            files: safeFiles,
            searchDescriptorsByFile: buildFileSearchDescriptors(safeItems(safeFiles), symbolMap),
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

function scoreDirectFileMatch({ queryDescriptor, filePath, searchDescriptor }) {
  let score = 0;
  const reasons = [];

  if (
    queryDescriptor.compact.length >= 6
    && searchDescriptor.path.compact.includes(queryDescriptor.compact)
  ) {
    score += 6;
    reasons.push(`path_compact:${queryDescriptor.compact}`);
  }

  for (const token of queryDescriptor.tokens) {
    if (searchDescriptor.path.tokens.has(token)) {
      score += 3;
      reasons.push(`path_token:${token}`);
    } else if (searchDescriptor.path.rawLower.includes(token)) {
      score += 1;
      reasons.push(`path_contains:${token}`);
    }
  }

  for (const symbolDescriptor of searchDescriptor.symbols) {
    if (
      queryDescriptor.compact.length >= 4
      && symbolDescriptor.descriptor.compact === queryDescriptor.compact
    ) {
      score += 8;
      reasons.push(`symbol_exact:${symbolDescriptor.name}`);
      continue;
    }

    if (
      queryDescriptor.compact.length >= 6
      && symbolDescriptor.descriptor.compact.includes(queryDescriptor.compact)
    ) {
      score += 5;
      reasons.push(`symbol_compact:${symbolDescriptor.name}`);
    }

    for (const token of queryDescriptor.tokens) {
      if (symbolDescriptor.descriptor.tokens.has(token)) {
        score += 3;
        reasons.push(`symbol_token:${symbolDescriptor.name}:${token}`);
      } else if (symbolDescriptor.descriptor.rawLower.includes(token)) {
        score += 1;
        reasons.push(`symbol_contains:${symbolDescriptor.name}`);
      }
    }
  }

  return {
    score,
    reasons: dedupe(reasons),
    filePath,
  };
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

function createFileSearchDescriptor({ filePath, symbols }) {
  return {
    path: buildTextSearchDescriptor(filePath),
    symbols: symbols.map((symbol) => ({
      name: symbol.name,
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
