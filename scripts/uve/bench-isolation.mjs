#!/usr/bin/env node
// Isolation benchmark on REAL UKit tests: fresh process per file vs one process per batch vs persistent reuse.
// Usage: node scripts/uve/bench-isolation.mjs [--files 20] [--out docs/release/evidence/uve-isolation-bench.json]
// Evidence only: measured wall times and per-test outcome comparisons; the policy lives in test-batches.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(arg('files', 20));
const out = path.resolve(root, arg('out', 'docs/release/evidence/uve-isolation-bench.json'));
const vitest = path.join(root, 'node_modules', 'vitest', 'vitest.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-bench-'));

// Smallest real test files of tests/index (excluding the protocol suite itself), deterministic by size then name.
const files = fs.readdirSync(path.join(root, 'tests', 'index')).filter((f) => f.endsWith('.test.js') && !f.startsWith('uve'))
  .map((f) => ({ f: `tests/index/${f}`, size: fs.statSync(path.join(root, 'tests', 'index', f)).size }))
  .sort((a, b) => a.size - b.size || (a.f < b.f ? -1 : 1)).slice(0, N).map((x) => x.f);

let seq = 0;
function runVitest(list, extra = []) {
  const report = path.join(tmp, `r${seq += 1}.json`);
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [vitest, 'run', ...list, '--reporter=json', `--outputFile=${report}`, ...extra], { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20, timeout: 170_000 });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  let json = null; try { json = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { /* crashed */ }
  const outcomes = {};
  for (const s of json?.testResults ?? []) {
    const file = path.relative(root, s.name).split(path.sep).join('/');
    if (!(s.assertionResults ?? []).length) outcomes[`${file} > <file>`] = s.status;
    for (const a of s.assertionResults ?? []) outcomes[`${file} > ${[...(a.ancestorTitles ?? []), a.title].join(' > ')}`] = a.status;
  }
  return { ms: Math.round(ms), code: r.status, outcomes, tests: Object.keys(outcomes).length };
}
const merge = (runs) => ({ ms: runs.reduce((a, r) => a + r.ms, 0), outcomes: Object.assign({}, ...runs.map((r) => r.outcomes)), codes: runs.map((r) => r.code) });
const diff = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]).map((k) => ({ id: k, a: a[k] ?? null, b: b[k] ?? null }));
const failing = (o) => Object.entries(o).filter(([, v]) => v !== 'passed' && v !== 'skipped' && v !== 'pending' && v !== 'todo').length;
const REUSE = ['--pool=forks', '--poolOptions.forks.singleFork', '--poolOptions.forks.isolate=false', '--no-file-parallelism'];
const BATCH = ['--no-file-parallelism'];

const ev = { generatedAt: new Date().toISOString(), node: process.version, platform: `${process.platform}-${process.arch}`, cpus: os.cpus().length, vitest: JSON.parse(fs.readFileSync(path.join(root, 'node_modules/vitest/package.json'), 'utf8')).version, files, notes: [] };

// Warm the transform cache once so (a)/(b)/(c) are compared warm; a separate cold figure is reported below.
const cold = runVitest(files.slice(0, 1), BATCH);
ev.coldFirstProcessMs = cold.ms;

// Full warm-up pass of every file (discarded, recorded): the first run pays vite transform cost for all modes.
ev.warmupAllFilesMs = runVitest(files, BATCH).ms;

const fresh = merge(files.map((f) => runVitest([f], BATCH)));
const batch = runVitest(files, BATCH);
const reuseA = runVitest(files, REUSE);
const reuseB = runVitest([...files].reverse(), REUSE);
const batchB = runVitest([...files].reverse(), BATCH);
ev.modes = {
  freshProcessPerFile: { ms: fresh.ms, processes: files.length, tests: Object.keys(fresh.outcomes).length, failing: failing(fresh.outcomes) },
  oneProcessPerBatch: { ms: batch.ms, processes: 1, tests: batch.tests, failing: failing(batch.outcomes), code: batch.code },
  persistentReuse: { ms: reuseA.ms, processes: 1, flags: REUSE.join(' '), tests: reuseA.tests, failing: failing(reuseA.outcomes), code: reuseA.code },
  persistentReuseReversed: { ms: reuseB.ms, tests: reuseB.tests, failing: failing(reuseB.outcomes), code: reuseB.code },
  oneProcessPerBatchReversed: { ms: batchB.ms, tests: batchB.tests, failing: failing(batchB.outcomes), code: batchB.code },
};
ev.orderDependence = {
  reuseVsFresh: diff(fresh.outcomes, reuseA.outcomes),
  reuseForwardVsReversed: diff(reuseA.outcomes, reuseB.outcomes),
  batchVsFresh: diff(fresh.outcomes, batch.outcomes),
  batchForwardVsReversed: diff(batch.outcomes, batchB.outcomes),
};

// Small vs large batches, and the cost of invalidating one file (re-run the batch that contains it).
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const small = chunk(files, 4);
const smallRun = () => small.map((b) => runVitest(b, BATCH));
const smallCold = smallRun(); const smallWarm = smallRun();
const largeWarm = runVitest(files, BATCH);
const changed = files[Math.floor(files.length / 2)];
const smallOfChanged = small.find((b) => b.includes(changed));
const reSmall = runVitest(smallOfChanged, BATCH);
const reLarge = runVitest(files, BATCH);
ev.batchSizing = {
  smallBatchFiles: 4, smallBatches: small.length,
  smallBatchesTotalMsFirstPass: smallCold.reduce((a, r) => a + r.ms, 0), smallBatchesTotalMsSecondPass: smallWarm.reduce((a, r) => a + r.ms, 0),
  largeBatchMsFirst: batch.ms, largeBatchMsSecond: largeWarm.ms,
  invalidation: { changedFile: changed, rerunSmallBatchFiles: smallOfChanged.length, rerunSmallBatchMs: reSmall.ms, rerunLargeBatchFiles: files.length, rerunLargeBatchMs: reLarge.ms, extraMsForLarge: reLarge.ms - reSmall.ms },
  note: 'cold = first pass after the 1-file transform warm-up; vitest/vite transform cache makes later passes warm. Invalidation = re-running the cached batch that contains the changed file.',
};

const bestBatch = Math.min(batch.ms, batchB.ms, largeWarm.ms, reLarge.ms); // same mode, same files: the fastest observation is the fair baseline
const bestReuse = Math.min(reuseA.ms, reuseB.ms);
const faster = bestReuse < bestBatch * 0.8; // require a clear (>=20%) win, not noise
const orderDep = ev.orderDependence.reuseVsFresh.length > 0 || ev.orderDependence.reuseForwardVsReversed.length > 0 || reuseA.code !== batch.code || reuseB.code !== batch.code;
const reasons = [];
if (!faster) reasons.push(`best reuse ${bestReuse} ms is not >=20% faster than best per-batch ${bestBatch} ms`);
if (orderDep) reasons.push(`order/isolation dependence observed (${ev.orderDependence.reuseVsFresh.length} outcome differences vs fresh, ${ev.orderDependence.reuseForwardVsReversed.length} between orders, exit codes ${reuseA.code}/${reuseB.code} vs ${batch.code})`);
ev.decision = { persistentReuse: faster && !orderDep && reasons.length === 0, bestBatchMs: bestBatch, bestReuseMs: bestReuse, speedupVsBatch: Number((bestBatch / bestReuse).toFixed(2)), batchMsObservations: [batch.ms, batchB.ms, largeWarm.ms, reLarge.ms], reason: reasons.join('; ') || 'faster and order-independent in this sample', policy: 'persistent reuse only if measurably faster AND no order dependence; manifest reuseSafe must also be true' };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(ev, null, 2)}\n`);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify({ modes: ev.modes, batchSizing: ev.batchSizing, decision: ev.decision, diffs: Object.fromEntries(Object.entries(ev.orderDependence).map(([k, v]) => [k, v.length])) }, null, 1));
