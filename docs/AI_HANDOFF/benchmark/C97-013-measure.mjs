#!/usr/bin/env node
// TASK-C97-013 measurement harness (SPEC-MODULE05 §6).
//
// Matched before/after samples for the decision-log append operation. "Before" is the
// pre-fix execution-ledger.mjs blob (read with `git show <baseSha>:…`) staged into a
// throwaway copy of the runtime dir so its `./async-lock.mjs` import resolves; "after"
// is the working-tree template runtime. Each side is dynamically imported INTO THIS
// process and timed around the real `appendDecision` call, so the delta reflects the
// append path itself — the lock's mkdir/stat/owner write/rm — not Node startup, which
// would drown a few-millisecond lock cost in ~24ms of interpreter boot. Every recorded
// sample appends one row to a FRESH disposable root (the canonical FR-M5-003 happy
// path: header + row under the lock). stdout/stderr are not produced by an in-process
// call, so byte counts are recorded as 0/0 (the spec's stdout/stderr lane is exercised
// by the spawned end-to-end lane below). One unrecorded warmup per side precedes the
// five recorded samples.
//
// Disposable fixtures only: a unique scratch dir under gitignored os.tmpdir(), removed
// in a finally block. No tracked file, the real project or any shared state is touched.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const BASE_SHA = 'c7f60dfb';
const SAMPLES = 5;

// End-to-end worker: a real child process appends one row and reports its verdict on
// stdout, so the spawned lane records real stdout/stderr byte counts alongside elapsed.
const CHILD = `
const [root, ledgerUrl] = process.argv.slice(1);
(async () => {
  const mod = await import(ledgerUrl);
  const result = await mod.appendDecision(root, {
    phase: 'bench', decision: 'sample', why: 'measure', evidence: 'x', result: 'ok',
    now: Date.parse('2026-09-23T02:00:00Z'),
  });
  process.stdout.write(JSON.stringify(result));
})().catch((error) => {
  process.stderr.write(String(error && error.stack || error));
  process.exit(3);
});
`;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-c97-013-measure-'));

try {
  // Stage the baseline runtime: a full copy of the template runtime dir with the ledger
  // replaced by the pre-fix blob, so relative imports (async-lock.mjs) still resolve.
  const baselineDir = path.join(scratch, 'baseline-runtime');
  fs.mkdirSync(baselineDir, { recursive: true });
  const runtimeDir = path.join(repoRoot, 'template_project/.claude/ukit/runtime');
  for (const name of fs.readdirSync(runtimeDir)) {
    if (name === 'execution-ledger.mjs') continue;
    fs.copyFileSync(path.join(runtimeDir, name), path.join(baselineDir, name));
  }
  const baselineLedger = execFileSync('git', ['show', `${BASE_SHA}:template_project/.claude/ukit/runtime/execution-ledger.mjs`], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  fs.writeFileSync(path.join(baselineDir, 'execution-ledger.mjs'), baselineLedger, 'utf8');

  const modules = {
    before: await import(pathToFileURL(path.join(baselineDir, 'execution-ledger.mjs')).href),
    after: await import(pathToFileURL(path.join(runtimeDir, 'execution-ledger.mjs')).href),
  };

  async function runOnce(mode) {
    const root = fs.mkdtempSync(path.join(scratch, `root-${mode}-`));
    const startedAt = performance.now();
    const result = await modules[mode].appendDecision(root, {
      phase: 'bench', decision: 'sample', why: 'measure', evidence: 'x', result: 'ok',
      now: Date.parse('2026-09-23T02:00:00Z'),
    });
    const elapsedMs = performance.now() - startedAt;
    if (result.appended !== true) {
      throw new Error(`${mode} appendDecision failed: ${JSON.stringify(result)}`);
    }
    return {
      elapsedMs: Number(elapsedMs.toFixed(3)),
      stdoutBytes: 0,
      stderrBytes: 0,
      verdict: 'appended:true',
    };
  }

  const recorded = {};
  for (const mode of ['before', 'after']) {
    await runOnce(mode); // unrecorded warmup
    const samples = [];
    for (let index = 0; index < SAMPLES; index += 1) samples.push(await runOnce(mode));
    recorded[mode] = samples;
  }

  // Spawned end-to-end lane: same append, but through a real child process so stdout
  // (the verdict JSON) and stderr byte counts are meaningful. Elapsed includes Node
  // startup, which both sides pay equally.
  const sidePaths = {
    before: path.join(baselineDir, 'execution-ledger.mjs'),
    after: path.join(runtimeDir, 'execution-ledger.mjs'),
  };
  function runSpawnOnce(mode) {
    const root = fs.mkdtempSync(path.join(scratch, `spawn-${mode}-`));
    const startedAt = performance.now();
    const result = spawnSync(process.execPath, ['-e', CHILD, root, sidePaths[mode]], { encoding: 'buffer' });
    const elapsedMs = performance.now() - startedAt;
    if (result.status !== 0) {
      throw new Error(`${mode} child exited ${result.status}: ${String(result.stderr)}`);
    }
    const verdict = JSON.parse(String(result.stdout));
    return {
      elapsedMs: Number(elapsedMs.toFixed(3)),
      stdoutBytes: result.stdout.length,
      stderrBytes: result.stderr.length,
      verdict: verdict.appended === true ? 'appended:true' : `appended:false:${verdict.reason}`,
    };
  }
  const recordedSpawn = {};
  for (const mode of ['before', 'after']) {
    runSpawnOnce(mode); // unrecorded warmup
    const samples = [];
    for (let index = 0; index < SAMPLES; index += 1) samples.push(runSpawnOnce(mode));
    recordedSpawn[mode] = samples;
  }

  const collapse = (samples, key) => samples.map((sample) => sample[key]);
  const forgeOp = (source) => {
    const op = {
      before: {
        elapsedMs: collapse(source.before, 'elapsedMs'),
        stdoutBytes: collapse(source.before, 'stdoutBytes'),
        stderrBytes: collapse(source.before, 'stderrBytes'),
        verdict: source.before[0].verdict,
      },
      after: {
        elapsedMs: collapse(source.after, 'elapsedMs'),
        stdoutBytes: collapse(source.after, 'stdoutBytes'),
        stderrBytes: collapse(source.after, 'stderrBytes'),
        verdict: source.after[0].verdict,
      },
    };
    op.beforeMedianMs = Number(median(op.before.elapsedMs).toFixed(3));
    op.afterMedianMs = Number(median(op.after.elapsedMs).toFixed(3));
    return op;
  };
  const op = forgeOp(recorded);
  const opSpawn = forgeOp(recordedSpawn);

  const deltaMs = Number((op.afterMedianMs - op.beforeMedianMs).toFixed(3));
  const deltaPct = op.beforeMedianMs > 0
    ? Number(((deltaMs / op.beforeMedianMs) * 100).toFixed(2))
    : 0;
  const spawnDeltaMs = Number((opSpawn.afterMedianMs - opSpawn.beforeMedianMs).toFixed(3));
  const spawnDeltaPct = opSpawn.beforeMedianMs > 0
    ? Number(((spawnDeltaMs / opSpawn.beforeMedianMs) * 100).toFixed(2))
    : 0;
  const triggered = (deltaPct > 10 && deltaMs > 20) || (spawnDeltaPct > 10 && spawnDeltaMs > 20);
  const summary = {
    worstMedianDeltaMs: Math.max(deltaMs, spawnDeltaMs),
    worstMedianDeltaPct: Math.max(deltaPct, spawnDeltaPct),
    inProcessDeltaMs: deltaMs,
    inProcessDeltaPct: deltaPct,
    spawnedDeltaMs: spawnDeltaMs,
    spawnedDeltaPct: spawnDeltaPct,
    fr003Trigger: triggered
      ? 'triggered (>10% AND >20ms median growth — reviewer explanation required)'
      : 'not triggered (>10% AND >20ms median growth not met on either lane; no reviewer explanation required)',
  };

  const environment = { platform: process.platform, osRelease: os.release(), node: process.version };
  const operations = {
    'append-one-row-fresh-root-in-process': op,
    'append-one-row-fresh-root-spawned': opSpawn,
  };
  const rawSamples = JSON.stringify({
    environment,
    baseSha: BASE_SHA,
    protocol: 'in-process appendDecision call lane (isolates the lock cost) plus a spawned child-process lane (real stdout/stderr bytes, startup included); before = pre-fix blob staged into a runtime copy; one warmup + five recorded samples per side per lane',
    operations,
    summary,
  }, null, 2);
  fs.writeFileSync(path.join(repoRoot, 'docs/AI_HANDOFF/benchmark/C97-013-samples.json'), `${rawSamples}\n`, 'utf8');

  const text = [
    `environment: ${JSON.stringify(environment)}`,
    `baseSha: ${BASE_SHA}`,
    '',
    `operation: append-one-row-fresh-root-in-process`,
    `  before median ms: ${op.beforeMedianMs}`,
    `  after  median ms: ${op.afterMedianMs}`,
    `  delta ms: ${deltaMs}  delta %: ${deltaPct}`,
    `  before elapsedMs: ${JSON.stringify(op.before.elapsedMs)}`,
    `  after  elapsedMs: ${JSON.stringify(op.after.elapsedMs)}`,
    `  before stdout/stderr bytes: ${op.before.stdoutBytes[0]}/${op.before.stderrBytes[0]}  after: ${op.after.stdoutBytes[0]}/${op.after.stderrBytes[0]}`,
    `  before verdict: ${op.before.verdict}  after verdict: ${op.after.verdict}`,
    '',
    `operation: append-one-row-fresh-root-spawned`,
    `  before median ms: ${opSpawn.beforeMedianMs}`,
    `  after  median ms: ${opSpawn.afterMedianMs}`,
    `  delta ms: ${spawnDeltaMs}  delta %: ${spawnDeltaPct}`,
    `  before elapsedMs: ${JSON.stringify(opSpawn.before.elapsedMs)}`,
    `  after  elapsedMs: ${JSON.stringify(opSpawn.after.elapsedMs)}`,
    `  before stdout/stderr bytes: ${opSpawn.before.stdoutBytes[0]}/${opSpawn.before.stderrBytes[0]}  after: ${opSpawn.after.stdoutBytes[0]}/${opSpawn.after.stderrBytes[0]}`,
    `  before verdict: ${opSpawn.before.verdict}  after verdict: ${opSpawn.after.verdict}`,
    '',
    `fr003: ${summary.fr003Trigger}`,
  ].join('\n');
  fs.writeFileSync(path.join(repoRoot, 'docs/AI_HANDOFF/benchmark/C97-013-measure-output.txt'), `${text}\n`, 'utf8');

  process.stdout.write(`${text}\n`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
