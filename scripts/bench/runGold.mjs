#!/usr/bin/env node
// Gold-task benchmark harness skeleton (SPEC §10).
// Loads a corpus of {id, prompt, expectedMode, expectedAnchors[], maxTokens}
// cases, runs routeTask + compileContext per case, prints a scorecard with a
// totals block, optionally writes an aggregated JSON scorecard (--json <path>),
// and exits 0 only when every case passes. CI-3xx gates on the JSON summary.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_CORPUS = path.join(REPO_ROOT, 'scripts', 'bench', 'goldTasks.json');

const USAGE = 'usage: runGold.mjs [--corpus <path>] [--project <dir>] [--json <path>]';

function parseArgs(argv) {
  let corpusPath = DEFAULT_CORPUS;
  let projectRoot = REPO_ROOT;
  let jsonPath = null;
  const valueFor = (flag, i) => {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`missing value for ${flag}`);
    }
    return next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--corpus') {
      corpusPath = path.resolve(valueFor('--corpus', i));
      i += 1;
    } else if (argv[i] === '--project') {
      projectRoot = path.resolve(valueFor('--project', i));
      i += 1;
    } else if (argv[i] === '--json') {
      jsonPath = path.resolve(valueFor('--json', i));
      i += 1;
    } else {
      throw new Error(`unknown argument: ${argv[i]}`);
    }
  }
  return { corpusPath, projectRoot, jsonPath };
}

async function loadCorpus(corpusPath) {
  const raw = await fs.readFile(corpusPath, 'utf8');
  const cases = JSON.parse(raw);
  if (!Array.isArray(cases)) {
    throw new Error(`bench corpus must be a JSON array: ${corpusPath}`);
  }
  return cases;
}

function anchorPathsOf(packet) {
  const fromAnchors = (packet.anchors ?? []).map((a) => a.path).filter(Boolean);
  const fromEvidence = (packet.evidence ?? []).map((e) => e.path).filter(Boolean);
  return new Set([...fromAnchors, ...fromEvidence]);
}

function normalizeMode(mode) {
  return typeof mode === 'string' && mode.trim() !== '' ? mode.trim() : null;
}

export async function runGoldCase(projectRoot, testCase, { compileContext, routeTask }) {
  const failures = [];
  const expectedMode = normalizeMode(testCase.expectedMode);
  const expectedAnchors = Array.isArray(testCase.expectedAnchors) ? testCase.expectedAnchors : [];
  const maxTokens = typeof testCase.maxTokens === 'number' ? testCase.maxTokens : Infinity;

  const routed = routeTask({
    prompt: testCase.prompt ?? '',
    hasError: testCase.hasError === true,
    filesHinted: Array.isArray(testCase.filesHinted) ? testCase.filesHinted : undefined,
    flags: testCase.flags && typeof testCase.flags === 'object' ? testCase.flags : {},
  });

  const packet = await compileContext(projectRoot, {
    prompt: testCase.prompt ?? '',
    hasError: testCase.hasError === true,
    filesHinted: Array.isArray(testCase.filesHinted) ? testCase.filesHinted : undefined,
    flags: testCase.flags && typeof testCase.flags === 'object' ? testCase.flags : {},
  });

  if (expectedMode && packet.task_type !== expectedMode) {
    failures.push(`mode: expected ${expectedMode}, got ${packet.task_type || '(empty)'}`);
  }

  const anchorPaths = anchorPathsOf(packet);
  const anchorHits = [];
  const anchorMisses = [];
  for (const expected of expectedAnchors) {
    if (anchorPaths.has(expected)) {
      anchorHits.push(expected);
    } else {
      anchorMisses.push(expected);
      failures.push(`anchor missing: ${expected}`);
    }
  }

  if (packet.budget?.used > maxTokens) {
    failures.push(`budget: used ${packet.budget.used} > maxTokens ${maxTokens}`);
  }

  return {
    id: testCase.id ?? '(unnamed)',
    mode: packet.task_type,
    expectedMode,
    anchors: [...anchorPaths],
    expectedAnchors,
    anchorHits,
    anchorMisses,
    budgetUsed: packet.budget?.used ?? 0,
    maxTokens,
    routedMode: routed.mode,
    pass: failures.length === 0,
    failures,
  };
}

export async function runGold({ projectRoot, corpusPath } = {}) {
  const rootDir = projectRoot ?? REPO_ROOT;
  const { compileContext } = await import(path.join(REPO_ROOT, 'src/core/codeintel/compiler.js'));
  const { routeTask } = await import(path.join(REPO_ROOT, 'src/core/codeintel/router.js'));
  const { buildCodeIndex } = await import(path.join(REPO_ROOT, 'src/index/buildIndex.js'));
  const { INDEX_ARTIFACTS, getArtifactPath } = await import(path.join(REPO_ROOT, 'src/index/paths.js'));

  // The bench needs an index to score anchors; build once when missing.
  try {
    await fs.stat(getArtifactPath(rootDir, INDEX_ARTIFACTS.files));
  } catch {
    console.log('[bench] index missing — building code index first');
    await buildCodeIndex({ rootDir });
  }

  const cases = await loadCorpus(corpusPath ?? DEFAULT_CORPUS);
  const results = [];
  for (const testCase of cases) {
    results.push(await runGoldCase(rootDir, testCase, { compileContext, routeTask }));
  }
  return { results, pass: results.every((r) => r.pass) };
}

/**
 * Aggregate per-case results into a machine-readable summary for CI gating.
 * Pooled anchor precision = hits/found, recall = hits/expected; cases with
 * empty expectedAnchors contribute 0 to both denominators (excluded, not 1).
 * @param {Array<object>} results per-case runGoldCase outputs
 * @returns {{total:number, passed:number, passRate:number, modeAccuracy:number|null, anchorPrecision:number|null, anchorRecall:number|null, meanBudgetUsedPct:number|null}}
 */
export function summarizeResults(results) {
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const passRate = total === 0 ? 0 : passed / total;

  const withMode = results.filter((r) => r.expectedMode);
  const modeCorrect = withMode.filter((r) => r.mode === r.expectedMode).length;
  const modeAccuracy = withMode.length === 0 ? null : modeCorrect / withMode.length;

  let hits = 0;
  let found = 0;
  let expected = 0;
  for (const r of results) {
    hits += Array.isArray(r.anchorHits) ? r.anchorHits.length : 0;
    found += Array.isArray(r.anchors) ? r.anchors.length : 0;
    expected += Array.isArray(r.expectedAnchors) ? r.expectedAnchors.length : 0;
  }
  const anchorPrecision = found === 0 ? null : hits / found;
  const anchorRecall = expected === 0 ? null : hits / expected;

  const budgeted = results.filter((r) => typeof r.maxTokens === 'number' && r.maxTokens > 0);
  const meanBudgetUsedPct = budgeted.length === 0
    ? null
    : budgeted.reduce((acc, r) => acc + (r.budgetUsed ?? 0) / r.maxTokens, 0) / budgeted.length;

  return { total, passed, passRate, modeAccuracy, anchorPrecision, anchorRecall, meanBudgetUsedPct };
}

/**
 * Write { generatedAt, results, summary } scorecard JSON to `jsonPath` (pretty-printed).
 * @param {string} jsonPath output file path
 * @param {Array<object>} results per-case runGoldCase outputs
 */
export async function writeScorecardJson(jsonPath, results) {
  const payload = {
    generatedAt: new Date().toISOString(),
    results,
    summary: summarizeResults(results),
  };
  await fs.writeFile(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function fmtPct(value) {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

export function printScorecard(results) {
  console.log('id | mode | expected | anchors | budget | verdict');
  console.log('---|------|----------|---------|--------|--------');
  for (const r of results) {
    console.log(
      `${r.id} | ${r.mode || '-'} | ${r.expectedMode || '-'} | ${r.anchors.length} | ${r.budgetUsed}/${r.maxTokens === Infinity ? '∞' : r.maxTokens} | ${r.pass ? 'PASS' : 'FAIL'}`,
    );
    for (const failure of r.failures) {
      console.log(`  ! ${failure}`);
    }
  }
  const s = summarizeResults(results);
  console.log(`scorecard: ${s.passed}/${s.total} passed`);
  console.log(
    `totals: passRate: ${fmtPct(s.passRate)} | modeAccuracy: ${fmtPct(s.modeAccuracy)} | anchorPrecision: ${fmtPct(s.anchorPrecision)} | anchorRecall: ${fmtPct(s.anchorRecall)} | meanBudgetUsedPct: ${fmtPct(s.meanBudgetUsedPct)}`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${USAGE}\n${error?.message ?? error}`);
    process.exit(2);
  }
  const { corpusPath, projectRoot, jsonPath } = parsed;
  try {
    const { results, pass } = await runGold({ projectRoot, corpusPath });
    printScorecard(results);
    if (jsonPath) {
      await writeScorecardJson(jsonPath, results);
      console.log(`[bench] scorecard JSON written: ${jsonPath}`);
    }
    if (!pass) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`[bench] ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}
