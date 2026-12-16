import { queryCodeIndex } from '../index/queryIndex.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { detectPackageManager } from '../core/packageManager.js';
import { readJsonIfExists } from '../core/fileOps.js';
import { inferRelatedTestsFromArtifacts, loadRelatedTestArtifacts } from '../index/relatedTests.js';
import { cargoTestCommandFor } from '../index/verificationPlan.js';

const DEEP_KEYWORDS = ['race', 'flaky', 'intermittent', 'timeout', 'deadlock'];

export async function triageBug({ rootDir = process.cwd(), signature } = {}) {
  if (!signature || !signature.trim()) {
    throw new Error('Bug signature is required. Usage: yarn bug:triage -- "<error signature>"');
  }

  const queryResults = await queryCodeIndex({ rootDir, query: signature, limit: 3 });
  const prioritizedResults = [...queryResults].sort((a, b) => {
    const aIsSource = a.filePath.startsWith('src/') ? 1 : 0;
    const bIsSource = b.filePath.startsWith('src/') ? 1 : 0;
    if (aIsSource !== bIsSource) {
      return bIsSource - aIsSource;
    }
    return b.score - a.score;
  });

  const topResult = prioritizedResults[0] ?? null;

  const deepByKeyword = DEEP_KEYWORDS.some((keyword) => new RegExp(`\\b${keyword}`, 'i').test(signature));
  const fastByScore = Boolean(topResult && topResult.score >= 8);
  const directRecommendedTestFile = prioritizedResults
    .flatMap((item) => item.tests ?? [])
    .find(Boolean);
  // `Boolean(topResult) || !directRecommendedTestFile` is always true (no
  // topResult ⇒ no tests ⇒ no direct file), so artifacts load unconditionally.
  const relatedArtifacts = await loadRelatedTestArtifacts({ rootDir });
  const inferredRecommendedTests = directRecommendedTestFile
    ? []
    : inferRelatedTestsFromArtifacts({
      candidateFiles: prioritizedResults.map((item) => item.filePath),
      analogsMap: relatedArtifacts?.analogsMap,
      relationsMap: relatedArtifacts?.relationsMap,
      limit: 3,
    });
  const recommendedTestFile = directRecommendedTestFile
    ?? inferredRecommendedTests[0]?.filePath
    ?? '<target-test-file>';

  const lane = deepByKeyword ? 'deep' : (fastByScore ? 'fast' : 'deep');
  const confidence = topResult ? Math.min(topResult.score / 20, 1) : 0;

  // V5-16: a Rust test file (or, with none, a Rust top suspect) gets its crate's cargo command.
  // Same contract as index-core's rustTestCommandFor: a throw falls back to the package-manager command.
  let cargoTest = null;
  try {
    cargoTest = await cargoTestCommandFor(rootDir, directRecommendedTestFile ?? inferredRecommendedTests[0]?.filePath ?? topResult?.filePath);
  } catch { /* fall back below */ }
  const recommendedTest = cargoTest ?? await buildTestCommand(rootDir, recommendedTestFile);

  const topAnalogs = topResult ? relatedArtifacts?.analogsMap.get(topResult.filePath) : null;
  const analogFiles = (Array.isArray(topAnalogs) ? topAnalogs : [])
    .filter((analog) => analog && typeof analog.filePath === 'string')
    .slice(0, 2);

  return {
    signature,
    lane,
    confidence,
    suspectFiles: prioritizedResults.map((item) => item.filePath),
    analogFiles: analogFiles.map((a) => a.filePath),
    reasons: topResult?.reasons ?? [],
    recommendedTestCommand: recommendedTest,
    suggestedLoop: [
      'Reproduce exactly once with the failing command',
      'Open only top 1-3 suspect files from index output',
      'If analogs found, open 1 analog file for pattern reference',
      'Run one 15-minute loop: hypothesis -> patch -> targeted test',
      'If two loops fail, switch to deep debugging lane',
    ],
  };
}
async function buildTestCommand(rootDir, testFile) {
  // Pass the parsed package.json so a declared `packageManager` field wins over
  // lockfile/npm defaults — detectPackageManager(rootDir) alone ignored it.
  const packageJson = await readJsonIfExists(path.join(rootDir, 'package.json')).catch(() => null);
  const packageManager = await detectPackageManager(rootDir, packageJson);


  if (packageManager === 'pnpm') {
    return `pnpm test ${testFile}`;
  }

  if (packageManager === 'yarn') {
    return `yarn test ${testFile}`;
  }

  if (packageManager === 'bun') {
    return `bun test ${testFile}`;
  }

  // npm default
  return `npm test -- ${testFile}`;
}
