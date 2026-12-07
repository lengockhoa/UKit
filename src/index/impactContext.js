import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS, isLikelyTestFilePath } from './paths.js';
import { loadEditGraph, neighboursOf } from '../../template_project/.claude/ukit/index/edit-graph.mjs';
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
  'shared-install-runtime': ['tests/integration/installPipeline.main1.test.js'],
  'installed-hook-runtime': ['tests/hooks/skillRouterHook.p5.b.test.js', 'tests/integration/installPipeline.main1.test.js'],
  'published-template-surface': ['tests/integration/packageArtifact.test.js', 'tests/integration/installPipeline.main1.test.js'],
  'install-manifest': ['tests/integration/packageArtifact.test.js', 'tests/integration/installPipeline.main1.test.js'],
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

  const [callsArtifact, importsArtifact, filesArtifact, symbolsArtifact, relatedArtifacts] = await Promise.all([
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.calls),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.imports),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.files),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols),
    loadRelatedTestArtifacts({ rootDir: absoluteRoot }),
  ]);
  const callItems = safeItems(callsArtifact);
  const importItems = safeItems(importsArtifact);
  const risk = classifyImpactRisk(normalizedChangedFiles);
  const editGraph = await loadEditGraph(absoluteRoot);
  const mirrorCounterparts = [...findMirrorCounterparts(normalizedChangedFiles)];
  for (const changed of normalizedChangedFiles) {
    for (const mirror of neighboursOf(editGraph, changed).mirrors) {
      if (!mirrorCounterparts.some((m) => m.filePath === mirror.path && m.source === changed)) {
        mirrorCounterparts.push({ filePath: mirror.path, reason: `edit-graph ${mirror.kind} mirror`, source: changed });
      }
    }
  }
  mirrorCounterparts.splice(budget.maxMirrors);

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
  // Global-registered symbols (window.X / app.config.globalProperties.$X /
  // app.component(...)) are reachable without imports, so a bare-name call is
  // already proof for them.
  const changedGlobalSymbols = new Set(
    safeItems(symbolsArtifact)
      .filter((item) => item.type === 'global' && changedFileSet.has(normalizePath(item.filePath)))
      .map((item) => item.name),
  );
  const candidateCallers = [];
  if (callerTargets.size > 0) {
    for (const record of callItems) {
      const matchedSymbol = (record.calls ?? []).find((name) => callerTargets.has(name));
      if (!matchedSymbol) {
        continue;
      }

      if (changedFileSet.has(normalizePath(record.filePath))) {
        continue;
      }

      candidateCallers.push({
        filePath: record.filePath,
        symbol: record.symbol,
        reason: `calls ${matchedSymbol}`,
        matchedSymbol,
      });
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

  // Callers only count with proof: an import edge into a changed file
  // (directly / re-export / alias), an explicit SQL reference record, or a
  // global-registered changed symbol. Name-only matches are reported as
  // unverifiedImpact instead of pretending exhaustive caller knowledge.
  const importerSet = new Set(importers);
  const isVerifiedCaller = (entry) => importerSet.has(entry.filePath)
    || String(entry.filePath ?? '').toLowerCase().endsWith('.sql')
    || changedGlobalSymbols.has(entry.matchedSymbol);
  // Output rows keep the historical { filePath, symbol, reason } shape.
  const toCallerRow = ({ filePath, symbol, reason }) => ({ filePath, symbol, reason });
  const verifiedCallers = candidateCallers.filter(isVerifiedCaller).map(toCallerRow);
  const unverifiedImpact = unique(
    candidateCallers
      .filter((entry) => !isVerifiedCaller(entry))
      .map((entry) => entry.filePath),
  );

  const candidateFiles = unique([
    ...normalizedChangedFiles,
    ...importers,
    ...verifiedCallers.map((item) => item.filePath),
    ...mirrorCounterparts.map((item) => item.filePath),
  ]);
  const relatedTestsFromArtifacts = inferRelatedTestsFromArtifacts({
    candidateFiles,
    analogsMap: relatedArtifacts.analogsMap,
    relationsMap: relatedArtifacts.relationsMap,
    limit: budget.maxTests,
  }).map((entry) => entry.filePath);
  // Importer test files are related tests by definition: they import the
  // changed file and live under a test directory.
  const importerTestFiles = importers.filter((filePath) => isLikelyTestFilePath(filePath));
  const relatedTests = unique([...importerTestFiles, ...relatedTestsFromArtifacts]);

  const recommendedTestFiles = unique([
    ...relatedTests,
    ...risk.riskLabels.flatMap((label) => RISK_TEST_RECOMMENDATIONS[label] ?? []),
  ]);

  // Stale-entry guard: a renamed/deleted file must not surface as impact.
  // Only the capped output lists are stat-checked, so the cost stays bounded.
  const existingRelatedTests = await filterExistingPaths(absoluteRoot, relatedTests);
  const dedupedCallers = await filterExistingCallers(absoluteRoot, dedupeCallers(verifiedCallers));
  const existingImporters = await filterExistingPaths(absoluteRoot, unique(importers));
  const existingUnverifiedImpact = await filterExistingPaths(absoluteRoot, unverifiedImpact);

  const dedupedCallerList = dedupedCallers.slice(0, budget.maxCallers);
  const importerList = existingImporters.slice(0, budget.maxImporters);
  const calleeList = unique(callees.map((item) => JSON.stringify(item))).map((value) => JSON.parse(value));
  const relatedTestList = existingRelatedTests.slice(0, budget.maxTests);
  const unverifiedList = existingUnverifiedImpact.slice(0, budget.maxCallers);

  return {
    changedFiles: normalizedChangedFiles,
    changedSymbols: normalizedChangedSymbols,
    riskLabels: risk.riskLabels,
    requiresImpactCheck: risk.requiresImpactCheck,
    callees: calleeList.slice(0, budget.maxCallees),
    callers: dedupedCallerList,
    importers: importerList,
    dependencies: unique(dependencies).slice(0, budget.maxImporters),
    mirrorCounterparts,
    relatedTests: relatedTestList,
    recommendedTestFiles,
    unverifiedImpact: unverifiedList,
    truncated: {
      callers: Math.max(dedupedCallers.length - dedupedCallerList.length, 0),
      importers: Math.max(existingImporters.length - importerList.length, 0),
      callees: Math.max(calleeList.length - budget.maxCallees, 0),
      relatedTests: Math.max(existingRelatedTests.length - relatedTestList.length, 0),
      unverifiedImpact: Math.max(existingUnverifiedImpact.length - unverifiedList.length, 0),
    },
    explanations: {
      callees: changedRecords.map((record) => `${record.filePath}:${record.symbol}`),
      callers: dedupedCallerList.map((entry) => `${entry.filePath}:${entry.symbol}`),
      importers,
      relatedTests,
      mirrorCounterparts: mirrorCounterparts.map((entry) => `${entry.source} -> ${entry.filePath}`),
      unverifiedImpact: unverifiedList,
    },
  };
}

async function pathExists(rootDir, relativePath) {
  try {
    await fs.access(path.join(rootDir, relativePath));
    return true;
  } catch {
    return false;
  }
}

async function filterExistingPaths(rootDir, values = []) {
  const checks = await Promise.all(values.map(async (value) => ({ value, exists: await pathExists(rootDir, value) })));
  return checks.filter((check) => check.exists).map((check) => check.value);
}

async function filterExistingCallers(rootDir, callers = []) {
  const checks = await Promise.all(callers.map(async (entry) => ({ entry, exists: await pathExists(rootDir, entry.filePath) })));
  return checks.filter((check) => check.exists).map((check) => check.entry);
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

  const unverified = (impact.unverifiedImpact ?? []).slice(0, 3);
  if (unverified.length > 0) {
    lines.push(`- Unverified impact (name-only): ${unverified.join(', ')}`);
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
