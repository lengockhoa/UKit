import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS } from './paths.js';
import { classifyImpactRisk, findMirrorCounterparts } from './impactCatalog.js';
import { inferRelatedTestsFromArtifacts, loadRelatedTestArtifacts } from './relatedTests.js';
import { importsNeedAliasContext, loadImportAliasContext, resolveImportSpecifier } from './importResolution.js';

const DEFAULT_IMPACT_LIMITS = {
  maxCallers: 8,
  maxCallees: 8,
  maxImporters: 8,
  maxTests: 8,
  maxMirrors: 4,
};

const RISK_TEST_RECOMMENDATIONS = {
  'shared-index-runtime': ['tests/index/indexing.test.js', 'tests/index/taskRouting.test.js'],
  'shared-install-runtime': ['tests/integration/installPipeline.test.js'],
  'installed-hook-runtime': ['tests/hooks/skillRouterHook.test.js', 'tests/integration/installPipeline.test.js'],
  'published-template-surface': ['tests/integration/packageArtifact.test.js', 'tests/integration/installPipeline.test.js'],
  'install-manifest': ['tests/integration/packageArtifact.test.js', 'tests/integration/installPipeline.test.js'],
};

async function readArtifact(rootDir, artifactName) {
  try {
    const raw = await fs.readFile(getArtifactPath(path.resolve(rootDir), artifactName), 'utf8');
    return JSON.parse(raw);
  } catch {
    return { items: [] };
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

function normalizePath(filePath) {
  return String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function unique(values = []) {
  return [...new Set(values.filter(Boolean))];
}

function dedupeCallers(callers = []) {
  const byKey = new Map();
  for (const caller of callers) {
    const key = `${caller.filePath}\0${caller.symbol}`;
    if (!byKey.has(key)) {
      byKey.set(key, caller);
    }
  }
  return [...byKey.values()];
}

function resolveImportTarget(fromFilePath, specifier) {
  const from = normalizePath(fromFilePath);
  const to = String(specifier ?? '').trim();
  if (!from || !to || !to.startsWith('.')) {
    return null;
  }

  const fromDir = path.posix.dirname(from);
  const base = path.posix.normalize(path.posix.join(fromDir, to));
  const candidates = [
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.cjs`,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.jsx`,
    `${base}.vue`,
    path.posix.join(base, 'index.js'),
    path.posix.join(base, 'index.ts'),
    path.posix.join(base, 'index.mjs'),
  ];

  return unique(candidates);
}

export async function resolveImpactContext({
  rootDir = process.cwd(),
  changedFiles = [],
  changedSymbols = [],
  limits = {},
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const budget = { ...DEFAULT_IMPACT_LIMITS, ...(limits ?? {}) };
  const normalizedChangedFiles = unique(changedFiles.map(normalizePath));
  const normalizedChangedSymbols = unique(changedSymbols.map((symbol) => String(symbol ?? '').trim()));

  const [callsArtifact, importsArtifact, filesArtifact, relatedArtifacts] = await Promise.all([
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.calls),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.imports),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.files),
    loadRelatedTestArtifacts({ rootDir: absoluteRoot }),
  ]);
  const callItems = safeItems(callsArtifact);
  const importItems = safeItems(importsArtifact);
  const risk = classifyImpactRisk(normalizedChangedFiles);
  const mirrorCounterparts = findMirrorCounterparts(normalizedChangedFiles).slice(0, budget.maxMirrors);

  const changedFileSet = new Set(normalizedChangedFiles);
  const changedSymbolSet = new Set(normalizedChangedSymbols);

  const changedRecords = callItems.filter((item) => {
    const fileMatched = changedFileSet.has(normalizePath(item.filePath));
    if (!fileMatched) {
      return false;
    }
    if (changedSymbolSet.size === 0) {
      return true;
    }
    return changedSymbolSet.has(item.symbol);
  });

  const callees = [];
  for (const record of changedRecords) {
    for (const symbol of record.calls ?? []) {
      callees.push({ filePath: record.filePath, fromSymbol: record.symbol, symbol });
    }
  }

  const callers = [];
  const callerTargets = new Set([
    ...normalizedChangedSymbols,
    ...changedRecords.map((record) => record.symbol),
  ]);
  if (callerTargets.size > 0) {
    for (const record of callItems) {
      const matchedSymbol = (record.calls ?? []).find((name) => callerTargets.has(name));
      if (!matchedSymbol) {
        continue;
      }

      if (changedFileSet.has(normalizePath(record.filePath))) {
        continue;
      }

      callers.push({ filePath: record.filePath, symbol: record.symbol, reason: `calls ${matchedSymbol}` });
    }
  }

  const importers = [];
  const dependencies = [];
  // Non-relative specifiers (aliases like `@/x`, `~/x`, tsconfig paths) resolve
  // through the same machinery the index builder uses; relative specifiers keep
  // the candidate-list match so a changed file absent from files.json (e.g. a
  const indexedFileSet = new Set(safeItems(filesArtifact).map((item) => item.filePath));
  const importAliasContext = importsNeedAliasContext(importItems)
    ? await loadImportAliasContext({ rootDir: absoluteRoot }).catch(() => null)
    : null;
  for (const imp of importItems) {
    const from = normalizePath(imp.from);
    const specifier = String(imp.to ?? '').trim();
    const targets = specifier.startsWith('.')
      ? resolveImportTarget(from, specifier)
      : [resolveImportSpecifier({
          rootDir: absoluteRoot,
          fromFilePath: from,
          specifier,
          indexedFileSet,
          aliasContext: importAliasContext,
        })].filter(Boolean);
    const matched = targets.find((candidate) => changedFileSet.has(normalizePath(candidate)));

    if (matched) {
      importers.push(from);
      dependencies.push(matched);
    }
  }

  const candidateFiles = unique([
    ...normalizedChangedFiles,
    ...importers,
    ...callers.map((item) => item.filePath),
    ...mirrorCounterparts.map((item) => item.filePath),
  ]);
  const relatedTests = inferRelatedTestsFromArtifacts({
    candidateFiles,
    analogsMap: relatedArtifacts.analogsMap,
    relationsMap: relatedArtifacts.relationsMap,
    limit: budget.maxTests,
  }).map((entry) => entry.filePath);

  const recommendedTestFiles = unique([
    ...relatedTests,
    ...risk.riskLabels.flatMap((label) => RISK_TEST_RECOMMENDATIONS[label] ?? []),
  ]);

  const dedupedCallers = dedupeCallers(callers).slice(0, budget.maxCallers);

  return {
    changedFiles: normalizedChangedFiles,
    changedSymbols: normalizedChangedSymbols,
    riskLabels: risk.riskLabels,
    requiresImpactCheck: risk.requiresImpactCheck,
    callees: unique(callees.map((item) => JSON.stringify(item))).map((value) => JSON.parse(value)).slice(0, budget.maxCallees),
    callers: dedupedCallers,
    importers: unique(importers).slice(0, budget.maxImporters),
    dependencies: unique(dependencies).slice(0, budget.maxImporters),
    mirrorCounterparts,
    relatedTests,
    recommendedTestFiles,
    explanations: {
      callees: changedRecords.map((record) => `${record.filePath}:${record.symbol}`),
      callers: dedupedCallers.map((entry) => `${entry.filePath}:${entry.symbol}`),
      importers,
      relatedTests,
      mirrorCounterparts: mirrorCounterparts.map((entry) => `${entry.source} -> ${entry.filePath}`),
    },
  };
}

export function formatImpactConfidenceSummary(impact = {}) {
  const lines = ['Impact checked:'];

  if ((impact.changedFiles ?? []).length > 0) {
    lines.push(`- Changed: ${(impact.changedFiles ?? []).slice(0, 3).join(', ')}`);
  }
  if ((impact.changedSymbols ?? []).length > 0) {
    lines.push(`- Symbols: ${(impact.changedSymbols ?? []).slice(0, 5).join(', ')}`);
  }
  if ((impact.riskLabels ?? []).length > 0) {
    lines.push(`- Risk: ${(impact.riskLabels ?? []).join(', ')}`);
  }

  const calleeSymbols = (impact.callees ?? []).map((item) => item?.symbol).filter(Boolean).slice(0, 5);
  if (calleeSymbols.length > 0) {
    lines.push(`- Callees: ${calleeSymbols.join(', ')}`);
  }

  const callerFiles = (impact.callers ?? []).map((item) => item?.filePath).filter(Boolean).slice(0, 5);
  if (callerFiles.length > 0) {
    lines.push(`- Callers: ${callerFiles.join(', ')}`);
  }

  const importers = (impact.importers ?? []).slice(0, 5);
  if (importers.length > 0) {
    lines.push(`- Importers: ${importers.join(', ')}`);
  }

  const mirrors = (impact.mirrorCounterparts ?? []).map((item) => item?.filePath).filter(Boolean).slice(0, 3);
  if (mirrors.length > 0) {
    lines.push(`- Mirrors: ${mirrors.join(', ')}`);
  }

  const relatedTests = (impact.relatedTests ?? []).slice(0, 4);
  if (relatedTests.length > 0) {
    lines.push(`- Related tests: ${relatedTests.join(', ')}`);
  }

  const recommendedTests = (impact.recommendedTestFiles ?? []).slice(0, 4);
  if (recommendedTests.length > 0) {
    lines.push(`- Recommended tests: ${recommendedTests.join(', ')}`);
  }

  return lines.join('\n');
}

export { DEFAULT_IMPACT_LIMITS };
