#!/usr/bin/env node
// Learning backtest bench (3.5.6): would the git re-edit miner's lessons have
// been right?
//
// Takes the repo's recent commits (bounded `git log`, read-only), mines the
// OLDEST 60% for files with repeated fix commits, then checks the NEWEST 40%:
// a flagged file counts as "fixed again" when it appears in at least one fix
// commit there. Prints one JSON document, per threshold:
//   flagged    - files the miner flagged in the older 60%
//   fixedAgain - flagged files that needed another fix in the newer 40%
//   precision  - fixedAgain / flagged (null when nothing flagged)
//   coverage   - fixedAgain / all files fixed in the newer 40%
//
// `--decision` also runs the candidates the rules call ambiguous through the
// decision plane (unic-decision, the owner's local decision model) at stage
// canary and reports a second row set plus how many real answers came back
// (`answered`) versus fallbacks. Needs the provider; absent -> answered 0 and
// the rules-only rows stand. Never writes the repo or the real ~/.ukit.
//
// Usage: node scripts/bench/learning-backtest.mjs [--root <dir>]
//          [--thresholds 2,3,4] [--split 0.6] [--decision]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const out = { root: REPO_ROOT, thresholds: [2, 3, 4], split: 0.6, decision: false, commits: 400, days: 90 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') out.root = path.resolve(argv[++i]);
    else if (argv[i] === '--thresholds') out.thresholds = String(argv[++i]).split(',').map(Number).filter((n) => n >= 1);
    else if (argv[i] === '--split') out.split = Number(argv[++i]);
    else if (argv[i] === '--commits') out.commits = Number(argv[++i]);
    else if (argv[i] === '--days') out.days = Number(argv[++i]);
    else if (argv[i] === '--decision') out.decision = true;
  }
  return out;
}

const ratio = (num, den) => (den > 0 ? Number((num / den).toFixed(2)) : null);

export function score(flaggedFiles, fixedLater) {
  const fixedAgain = flaggedFiles.filter((f) => fixedLater.has(f)).length;
  return {
    flagged: flaggedFiles.length,
    fixedAgain,
    precision: ratio(fixedAgain, flaggedFiles.length),
    coverage: ratio(fixedAgain, fixedLater.size),
  };
}

export async function runBacktest({
  root = REPO_ROOT, thresholds = [2, 3, 4], split = 0.6, decision = false, commits: limit = 400, days = 90,
} = {}) {
  const { readGitCommits, mineReedits, dropMissingFiles } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/learning/reeditMiner.js')).href);
  const { classifyReedit } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/learning/lessonClass.js')).href);
  const commits = (await readGitCommits(root, { sinceDays: days, limit })).sort((a, b) => a.ts - b.ts);
  const cut = Math.floor(commits.length * split);
  const train = commits.slice(0, cut);
  const test = commits.slice(cut);
  const report = {
    root, window: { commits: limit, days }, split, commits: commits.length, train: train.length, test: test.length,
    fixedInTest: 0, thresholds: {},
  };
  if (commits.length === 0) { report.note = 'no commits readable (not a git repo, shallow clone, or timeout)'; return report; }
  const fixedLater = new Set(mineReedits(test, { minFixes: 1 }).map((r) => r.file));
  report.fixedInTest = fixedLater.size;

  let lesson;
  let tmp = null;
  let client = null;
  if (decision) {
    lesson = await import(pathToFileURL(path.join(REPO_ROOT, 'src/learning/lessonClass.js')).href);
    const { createDecisionClient } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/decision/client.js')).href);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-backtest-'));
    const config = { decisionPlane: { families: { learn: { stage: 'canary' } } } };
    client = createDecisionClient({ config, projectRoot: tmp, homeDir: tmp });
  }
  for (const minFixes of thresholds) {
    // Same deterministic rules as `ukit memory learn --git`: files gone at HEAD are dropped first.
    const flagged = await dropMissingFiles(root, mineReedits(train, { minFixes }));
    const classes = { lesson: 0, noise: 0, ambiguous: 0 };
    for (const r of flagged) classes[classifyReedit(r)] += 1;
    const row = { threshold: minFixes, rules: score(flagged.map((r) => r.file), fixedLater), ruleClasses: classes };
    row.ambiguousFiles = flagged.filter((r) => classifyReedit(r) === 'ambiguous').map((r) => r.file);
    if (decision) {
      const items = flagged.map((r) => ({
        key: r.file, cls: lesson.classifyReedit(r),
        text: `${r.file} needed ${r.fixes} fix commits in the last 90 days; re-read its tests and mirrors before editing.`,
      }));
      const rulesKept = items.filter((i) => i.cls !== 'noise').map((i) => i.key);
      const refined = await lesson.refineWithDecision(items, { client, stage: 'canary' });
      const kept = refined.items.filter((i) => i.cls !== 'noise').map((i) => i.key);
      row.rulesNoNoise = score(rulesKept, fixedLater);
      row.rulesPlusDecision = score(kept, fixedLater);
      row.decision = { asked: refined.meta.asked, answered: refined.meta.answered, changed: refined.meta.changed, status: refined.meta.status };
    }
    report.thresholds[minFixes] = row;
  }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  return report;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const report = await runBacktest(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(report, null, 2));
}
