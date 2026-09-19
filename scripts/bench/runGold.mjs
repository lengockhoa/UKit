#!/usr/bin/env node
// Gold-task benchmark harness skeleton (SPEC §10).
// Loads a corpus of {id, prompt, expectedMode, expectedAnchors[], maxTokens}
// cases, runs routeTask + compileContext per case, prints a scorecard, and
// exits 0 only when every case passes. CI-3xx adds score aggregation.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_CORPUS = path.join(REPO_ROOT, 'scripts', 'bench', 'goldTasks.json');

function parseArgs(argv) {
  let corpusPath = DEFAULT_CORPUS;
  let projectRoot = REPO_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--corpus') {
      corpusPath = path.resolve(argv[i + 1] ?? corpusPath);
      i += 1;
    } else if (argv[i] === '--project') {
      projectRoot = path.resolve(argv[i + 1] ?? projectRoot);
      i += 1;
    }
  }
  return { corpusPath, projectRoot };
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
  for (const expected of expectedAnchors) {
    if (!anchorPaths.has(expected)) {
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
  const passed = results.filter((r) => r.pass).length;
  console.log(`scorecard: ${passed}/${results.length} passed`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { corpusPath, projectRoot } = parseArgs(process.argv.slice(2));
  try {
    const { results, pass } = await runGold({ projectRoot, corpusPath });
    printScorecard(results);
    if (!pass) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`[bench] ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}
