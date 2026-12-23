#!/usr/bin/env node
// Trains and scores the ranker on failures that really happened. Every commit of a Jest project that changed code and tests is
// replayed: its tests run on its code (they must pass there), then on the code as it was before the commit. A test file that
// passed on the first and failed on the second is a verified outcome; nothing is inferred from names or imports. What the ranker may
// know about a commit is read from its own tree and from the outcomes of earlier commits. Nothing here is loaded by the product.
//   node scripts/bench/uve-verified-outcomes.mjs --repo <clone with node_modules> --from <commit> [--commits 400] [--out <file>]
// The clone is checked out back and forth: use a disposable one.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { graph, snapshot } from './uve-rank-eval.mjs';
import { decide, MODEL, walkForward } from './uve-rank-study.mjs';

const CODE = /^(index\.js|esm\.mjs|(lib|src)\/.*\.(m?js|cjs))$/; const TEST = /\.test\.(m?js|cjs)$/;

/** Verified outcome of one replay: passed with the commit's code, failed with the code before it. */
export const verified = (withCode, before) => Object.keys(withCode).filter((f) => withCode[f] === 'passed' && before[f] === 'failed').sort();

/** Outcomes in time order become samples; the failures a sample may read are those of strictly earlier commits. */
export function samplesOf(outcomes) {
  const seen = {}; const out = [];
  for (const o of [...outcomes].sort((a, b) => a.ts - b.ts)) {
    const failures = Object.fromEntries(Object.entries(seen).map(([f, at]) => [f, at.filter((t) => t < o.ts)]).filter(([, at]) => at.length));
    out.push({ id: o.id, ts: o.ts, tests: o.tests, relevant: o.failed, ctx: { changed: o.changed, imports: o.imports, sizes: o.sizes, failures } });
    for (const f of o.failed) (seen[f] ??= []).push(o.ts);
  }
  return out;
}

/** Runs all tests of the checkout; null when the run gave no result. */
function runTests(repo) {
  const file = path.join(repo, '.git', 'outcome.json'); fs.rmSync(file, { force: true });
  spawnSync(process.execPath, [path.join('node_modules', 'jest', 'bin', 'jest.js'), '--json', `--outputFile=${file}`, '--silent', '--maxWorkers=3', '--testPathIgnorePatterns', '/node_modules/', '\\.ts$'], { cwd: repo, stdio: 'ignore', timeout: 180_000 });
  try { return Object.fromEntries(JSON.parse(fs.readFileSync(file, 'utf8')).testResults.map((r) => [path.relative(fs.realpathSync(repo), r.name).split(path.sep).join('/'), r.status])); } catch { return null; }
}

function main(argv) {
  const opt = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
  const repo = path.resolve(opt('--repo')); const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const log = git('log', '--no-merges', `-${Number(opt('--commits', 400))}`, '--format=%H %ct', opt('--from')).trim().split('\n').map((l) => { const [sha, ts] = l.split(' '); return { sha, ts: Number(ts) * 1000 }; });
  const skipped = { noCodeAndTest: 0, noResult: 0, nothingFailed: 0 }; const outcomes = [];
  for (const c of log.reverse()) {
    const names = git('diff-tree', '--no-commit-id', '--name-only', '-r', c.sha).split('\n').filter(Boolean); const changed = names.filter((f) => CODE.test(f) && !TEST.test(f));
    if (!changed.length || !names.some((f) => TEST.test(f))) { skipped.noCodeAndTest += 1; continue; }
    git('checkout', '-q', '-f', c.sha); const now = runTests(repo); if (!now) { skipped.noResult += 1; continue; }
    const had = changed.filter((f) => { try { git('cat-file', '-e', `${c.sha}^:${f}`); return true; } catch { return false; } });
    for (const f of changed) if (!had.includes(f)) fs.rmSync(path.join(repo, f), { force: true });
    if (had.length) git('checkout', '-q', `${c.sha}^`, '--', ...had);
    const before = runTests(repo); git('checkout', '-q', '-f', c.sha); if (!before) { skipped.noResult += 1; continue; }
    const failed = verified(now, before); if (!failed.length) { skipped.nothingFailed += 1; continue; }
    const snap = snapshot(repo, c.sha); const tests = Object.keys(now).filter((f) => now[f] === 'passed').sort();
    outcomes.push({ id: c.sha.slice(0, 12), ts: c.ts, changed, tests, failed, imports: graph(snap), sizes: snap.sizes });
    console.error(`${outcomes.length} ${c.sha.slice(0, 9)} ${failed.length} of ${tests.length} failed`);
  }
  if (outcomes.length < 9) throw new Error(`only ${outcomes.length} commits gave a verified outcome; at least 9 are needed to train on some and score on the later ones (${JSON.stringify(skipped)})`);
  let last = null; const results = walkForward(samplesOf(outcomes), { onModel: (m) => { last = m; } });
  const doc = { schema: 1, kind: 'uve-verified-outcomes', date: new Date().toISOString(), repository: git('config', '--get', 'remote.origin.url').trim(), from: git('rev-parse', opt('--from')).trim(), commits: log.length, skipped,
    label: 'observed: the test file passed with the code of the commit and failed with the code before it, both runs made for this record', model: { ...MODEL, last }, decision: decide(results),
    outcomes: outcomes.map(({ imports, sizes, tests, ...o }) => ({ ...o, tests: tests.length })), results: results.map(({ trainedOn, ...r }) => ({ ...r, trainedOn: trainedOn.length })) };
  const text = `${JSON.stringify(doc, null, 1)}\n`; if (opt('--out')) fs.writeFileSync(path.resolve(opt('--out')), text);
  console.log(JSON.stringify({ outcomes: outcomes.length, skipped, decision: doc.decision }, null, 1));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
