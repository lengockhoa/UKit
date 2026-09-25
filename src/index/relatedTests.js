import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, getIndexDir, INDEX_ARTIFACTS } from './paths.js';

const RELATED_TEST_RELATION_TYPES = [
  { key: 'components', label: 'component' },
  { key: 'composables', label: 'composable' },
  { key: 'services', label: 'service' },
  { key: 'stores', label: 'store' },
  { key: 'utils', label: 'util' },
];
const RELATED_TEST_ARTIFACT_CACHE = new Map();
const RELATED_TEST_LOOKUP_CACHE = new Map();
const MAX_CACHE_ENTRIES = 100;

function setBoundedCacheEntry(map, key, value, maxEntries = MAX_CACHE_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxEntries) {
    map.delete(map.keys().next().value);
  }
}

export async function inferRelatedTests({
  rootDir = process.cwd(),
  candidateFiles = [],
  limit = 5,
  analogsArtifact = null,
  relationsArtifact = null,
} = {}) {
  const {
    analogsArtifact: resolvedAnalogsArtifact,
    relationsArtifact: resolvedRelationsArtifact,
    analogsMap,
    relationsMap,
  } = await loadRelatedTestArtifacts({
    rootDir,
    analogsArtifact,
    relationsArtifact,
  });

  return inferRelatedTestsFromArtifacts({
    candidateFiles,
    limit,
    analogsMap,
    relationsMap,
  });
}

export async function loadRelatedTestArtifacts({
  rootDir = process.cwd(),
  analogsArtifact = null,
  relationsArtifact = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);

  if (!analogsArtifact && !relationsArtifact) {
    if (!RELATED_TEST_LOOKUP_CACHE.has(absoluteRoot)) {
      setBoundedCacheEntry(
        RELATED_TEST_LOOKUP_CACHE,
        absoluteRoot,
        Promise.all([
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.relations),
        ])
          .then(([resolvedAnalogsArtifact, resolvedRelationsArtifact]) => ({
            analogsArtifact: resolvedAnalogsArtifact,
            relationsArtifact: resolvedRelationsArtifact,
            ...buildRelatedTestLookups({
              analogsArtifact: resolvedAnalogsArtifact,
              relationsArtifact: resolvedRelationsArtifact,
            }),
          }))
          .catch((error) => {
            RELATED_TEST_LOOKUP_CACHE.delete(absoluteRoot);
            throw error;
          }),
      );
    }

    return RELATED_TEST_LOOKUP_CACHE.get(absoluteRoot);
  }

  const [resolvedAnalogsArtifact, resolvedRelationsArtifact] = await Promise.all([
    analogsArtifact ?? readArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs),
    relationsArtifact ?? readArtifact(absoluteRoot, INDEX_ARTIFACTS.relations),
  ]);

  return {
    analogsArtifact: resolvedAnalogsArtifact,
    relationsArtifact: resolvedRelationsArtifact,
    ...buildRelatedTestLookups({
      analogsArtifact: resolvedAnalogsArtifact,
      relationsArtifact: resolvedRelationsArtifact,
    }),
  };
}

export function clearRelatedTestArtifactCache(rootDir = null) {
  if (!rootDir) {
    RELATED_TEST_ARTIFACT_CACHE.clear();
    RELATED_TEST_LOOKUP_CACHE.clear();
    return;
  }

  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  for (const artifactPath of RELATED_TEST_ARTIFACT_CACHE.keys()) {
    if (artifactPath.startsWith(indexDir)) {
      RELATED_TEST_ARTIFACT_CACHE.delete(artifactPath);
    }
  }

  RELATED_TEST_LOOKUP_CACHE.delete(absoluteRoot);
}

export function buildRelatedTestLookups({
  analogsArtifact = { items: [] },
  relationsArtifact = { items: [] },
} = {}) {
  return {
    analogsMap: new Map(
      safeItems(analogsArtifact).map((item) => [item.filePath, safeArray(item.analogs)]),
    ),
    relationsMap: new Map(
      safeItems(relationsArtifact).map((item) => [item.filePath, normalizeRelations(item.relations)]),
    ),
  };
}

export function inferRelatedTestsFromArtifacts({
  candidateFiles = [],
  analogsMap = new Map(),
  relationsMap = new Map(),
  limit = 5,
} = {}) {
  const normalizedCandidates = [...new Set(
    candidateFiles
      .map((filePath) => String(filePath ?? '').trim())
      .filter(Boolean),
  )];

  if (normalizedCandidates.length === 0) {
    return [];
  }

  const suggestions = new Map();

  for (const [candidateRank, candidateFile] of normalizedCandidates.entries()) {
    const rankPenalty = candidateRank * 5;
    const relations = normalizeRelations(relationsMap.get(candidateFile));

    addTestsFromSource({
      sourceFilePath: candidateFile,
      relationsMap,
      suggestions,
      score: 120 - rankPenalty,
      reason: `direct test for ${candidateFile}`,
    });

    for (const siblingFile of safeArray(relations.siblings).slice(0, 3)) {
      addTestsFromSource({
        sourceFilePath: siblingFile,
        relationsMap,
        suggestions,
        score: 90 - rankPenalty,
        reason: `sibling test via ${siblingFile}`,
      });
    }

    for (const analog of safeArray(analogsMap.get(candidateFile))
      .filter((analogRow) => analogRow && typeof analogRow.filePath === 'string')
      .slice(0, 3)) {
      addTestsFromSource({
        sourceFilePath: analog.filePath,
        relationsMap,
        suggestions,
        score: 80 + Math.round((Number(analog.score) || 0) * 20) - rankPenalty,
        reason: `analog test via ${analog.filePath}${analog.reason ? `; ${analog.reason}` : ''}`,
      });
    }

    for (const { key, label } of RELATED_TEST_RELATION_TYPES) {
      for (const relatedFile of safeArray(relations[key]).slice(0, 2)) {
        addTestsFromSource({
          sourceFilePath: relatedFile,
          relationsMap,
          suggestions,
          score: 60 - rankPenalty,
          reason: `${label} test via ${relatedFile}`,
        });
      }
    }
  }

  return [...suggestions.values()]
    .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
    .slice(0, Math.max(limit, 0))
    .map((suggestion) => ({
      filePath: suggestion.filePath,
      score: suggestion.score,
      reason: suggestion.reasons.join('; '),
    }));
}

async function readArtifact(rootDir, artifactName) {
  const artifactPath = getArtifactPath(path.resolve(rootDir), artifactName);

  if (!RELATED_TEST_ARTIFACT_CACHE.has(artifactPath)) {
    setBoundedCacheEntry(
      RELATED_TEST_ARTIFACT_CACHE,
      artifactPath,
      fs.readFile(artifactPath, 'utf8')
        .then((content) => ensureArtifact(JSON.parse(content)))
        .catch(() => {
          RELATED_TEST_ARTIFACT_CACHE.delete(artifactPath);
          return { items: [] };
        }),
    );
  }

  return RELATED_TEST_ARTIFACT_CACHE.get(artifactPath);
}

// Mirrors ensureArtifact in queryIndex.js: a shape-corrupt artifact (non-object
// root, non-array `items`, or null item rows) degrades to an empty item list so
// triage/context survive hand-edited or truncated `.cache/index/*.json` files.
function ensureArtifact(artifact) {
  if (!artifact || typeof artifact !== 'object') {
    return { items: [] };
  }
  return { ...artifact, items: safeItems(artifact) };
}

function safeItems(artifact) {
  if (!artifact || typeof artifact !== 'object' || !Array.isArray(artifact.items)) {
    return [];
  }
  return artifact.items.filter((entry) => entry && typeof entry === 'object');
}

// Item-row fields (`analogs`, `relations.*`) can be hand-edited into non-array
// shapes (e.g. analogs: "corrupted"). `?? []` does not fire on truthy
// non-arrays, so coerce when building the lookup maps and again at consumers —
// inferRelatedTestsFromArtifacts also accepts foreign maps.
function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeRelations(relations) {
  if (!relations || typeof relations !== 'object') {
    return {};
  }
  const normalized = { ...relations };
  for (const key of ['tests', 'siblings', 'styles', ...RELATED_TEST_RELATION_TYPES.map(({ key }) => key)]) {
    normalized[key] = safeArray(normalized[key]);
  }
  return normalized;
}

function addTestsFromSource({
  sourceFilePath,
  relationsMap,
  suggestions,
  score,
  reason,
}) {
  if (!sourceFilePath) {
    return;
  }

  const tests = safeArray(relationsMap.get(sourceFilePath)?.tests);
  for (const testFilePath of tests) {
    if (!suggestions.has(testFilePath)) {
      suggestions.set(testFilePath, {
        filePath: testFilePath,
        score,
        reasons: [],
      });
    }

    const suggestion = suggestions.get(testFilePath);
    suggestion.score = Math.max(suggestion.score, score);
    if (!suggestion.reasons.includes(reason)) {
      suggestion.reasons.push(reason);
    }
  }
}
