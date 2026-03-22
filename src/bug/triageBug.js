import { queryCodeIndex } from '../index/queryIndex.js';
import fs from 'node:fs/promises';
import path from 'node:path';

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

  const deepByKeyword = DEEP_KEYWORDS.some((keyword) => signature.toLowerCase().includes(keyword));
  const fastByScore = Boolean(topResult && topResult.score >= 8);
  const hasTestHint = Boolean((topResult?.tests ?? []).length > 0);

  const lane = deepByKeyword ? 'deep' : (fastByScore ? 'fast' : 'deep');
  const confidence = topResult ? Math.min(topResult.score / 20, 1) : 0;

  const recommendedTest = hasTestHint
    ? await buildTestCommand(rootDir, topResult.tests[0])
    : await buildTestCommand(rootDir, '<target-test-file>');

  return {
    signature,
    lane,
    confidence,
    suspectFiles: prioritizedResults.map((item) => item.filePath),
    reasons: topResult?.reasons ?? [],
    recommendedTestCommand: recommendedTest,
    suggestedLoop: [
      'Reproduce exactly once with the failing command',
      'Open only top 1-3 suspect files from index output',
      'Run one 15-minute loop: hypothesis -> patch -> targeted test',
      'If two loops fail, switch to deep debugging lane',
    ],
  };
}

async function buildTestCommand(rootDir, testFile) {
  const packageManager = await detectPackageManager(rootDir);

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

async function detectPackageManager(rootDir) {
  const packageJsonPath = path.join(rootDir, 'package.json');
  try {
    const raw = await fs.readFile(packageJsonPath, 'utf8');
    const pkg = JSON.parse(raw);
    const declared = String(pkg?.packageManager ?? '').toLowerCase();
    if (declared.startsWith('pnpm')) return 'pnpm';
    if (declared.startsWith('yarn')) return 'yarn';
    if (declared.startsWith('bun')) return 'bun';
    if (declared.startsWith('npm')) return 'npm';
  } catch {
    // fall through to lockfile detection
  }

  const checks = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [lockfile, pm] of checks) {
    try {
      await fs.access(path.join(rootDir, lockfile));
      return pm;
    } catch {
      // continue
    }
  }

  return 'npm';
}
