import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS } from './paths.js';

export async function queryCodeIndex({ rootDir = process.cwd(), query, limit = 5 } = {}) {
  if (!query || !query.trim()) {
    return [];
  }

  const [files, symbols, imports, testsMap, hotspots] = await Promise.all([
    readArtifact(rootDir, INDEX_ARTIFACTS.files),
    readArtifact(rootDir, INDEX_ARTIFACTS.symbols),
    readArtifact(rootDir, INDEX_ARTIFACTS.imports),
    readArtifact(rootDir, INDEX_ARTIFACTS.testsMap),
    readArtifact(rootDir, INDEX_ARTIFACTS.hotspots),
  ]);

  const hotspotScores = new Map((hotspots.items ?? []).map((item) => [item.filePath, item.count]));
  const symbolMap = groupBy(symbols.items ?? [], (item) => item.filePath);
  const testsMapBySource = new Map((testsMap.items ?? []).map((item) => [item.sourceFile, item.tests ?? []]));
  const indexedFileSet = new Set((files.items ?? []).map((item) => item.filePath));

  const tokens = tokenize(query);
  if (tokens.length === 0) {
    return [];
  }

  const scores = new Map();

  for (const file of files.items ?? []) {
    const filePath = file.filePath;
    const lowerPath = filePath.toLowerCase();
    let score = 0;
    const reasons = [];

    for (const token of tokens) {
      if (lowerPath.includes(token)) {
        score += 5;
        reasons.push(`path:${token}`);
      }
    }

    const symbolsInFile = symbolMap.get(filePath) ?? [];
    for (const symbol of symbolsInFile) {
      const lowerSymbol = symbol.name.toLowerCase();
      for (const token of tokens) {
        if (lowerSymbol === token) {
          score += 8;
          reasons.push(`symbol_exact:${symbol.name}`);
        } else if (lowerSymbol.includes(token)) {
          score += 4;
          reasons.push(`symbol_contains:${symbol.name}`);
        }
      }
    }

    const hotspotCount = hotspotScores.get(filePath) ?? 0;
    if (hotspotCount > 0) {
      score += Math.min(hotspotCount * 2, 8);
      reasons.push(`hotspot:${hotspotCount}`);
    }

    if (score > 0) {
      scores.set(filePath, {
        filePath,
        score,
        reasons: dedupe(reasons),
        tests: testsMapBySource.get(filePath) ?? [],
      });
    }
  }

  const resolvedImports = resolveRelativeImportBoost({
    imports: imports.items ?? [],
    baseScores: scores,
    indexedFileSet,
  });

  return [...resolvedImports.values()]
    .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
    .slice(0, limit);
}

async function readArtifact(rootDir, artifactName) {
  const artifactPath = getArtifactPath(path.resolve(rootDir), artifactName);
  const content = await fs.readFile(artifactPath, 'utf8');
  return JSON.parse(content);
}

function tokenize(query) {
  return query
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

function dedupe(values) {
  return [...new Set(values)];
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

function resolveRelativeImportBoost({ imports, baseScores, indexedFileSet }) {
  const scores = new Map(baseScores);

  for (const edge of imports) {
    if (!edge?.from || !edge?.to) {
      continue;
    }
    if (!edge.to.startsWith('.')) {
      continue;
    }

    const source = scores.get(edge.from);
    if (!source) {
      continue;
    }

    const target = tryResolveRelativeEdge(edge.from, edge.to, indexedFileSet);
    if (!target) {
      continue;
    }

    const existing = scores.get(target) ?? {
      filePath: target,
      score: 0,
      reasons: [],
      tests: [],
    };

    existing.score += 1;
    existing.reasons = dedupe([...existing.reasons, `imported_by:${edge.from}`]);
    scores.set(target, existing);
  }

  return scores;
}

function tryResolveRelativeEdge(fromFilePath, relativeSpecifier, indexedFileSet) {
  const fromDir = path.posix.dirname(fromFilePath);
  const base = path.posix.normalize(path.posix.join(fromDir, relativeSpecifier));

  const attempts = [
    base,
    `${base}.js`,
    `${base}.ts`,
    `${base}.mjs`,
    `${base}.cjs`,
    `${base}/index.js`,
    `${base}/index.ts`,
  ];

  for (const candidate of attempts) {
    if (indexedFileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}
