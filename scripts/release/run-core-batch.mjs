import { spawn, execFileSync } from 'node:child_process';
import { statSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { runWithPolicy } from './flaky-policy.mjs';
import { planBatches, parseFocus, readTiming, hashFiles, changedSinceLastTag, newTestFiles, recordPending, sizeReader } from './core-plan.mjs';

// Runs batch <index> of <count> of the release core suite (everything `yarn test:release-core`
// would run). The file list is computed at run time from vitest itself, so new tests are never
// skipped; partitioning is deterministic and every invocation proves the batches cover the list.
export const CORE_EXCLUDE = 'tests/integration/packageArtifact.test.js'; // run by the Artifact smoke step

export function listCoreFiles(cwd = process.cwd()) {
  const env = { ...process.env };
  delete env.UKIT_VERIFY_PROGRESS_FILE; // listing must not emit phase progress
  const out = execFileSync('yarn', ['--silent', 'vitest', 'list', '--filesOnly', '--exclude', CORE_EXCLUDE], {
    cwd, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120_000, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return out.split('\n').map((l) => l.trim().replace(/\\/g, '/')).filter((l) => /\.test\.[cm]?js$/.test(l));
}

// Balanced by recorded per-file duration (see core-plan.mjs); `plan` carries the history snapshot.
export async function partition(files, count, cwd = process.cwd()) {
  const unique = [...new Set(files)];
  const { hashes } = await hashFiles(cwd, unique);
  return planBatches(unique, count, { timing: readTiming(cwd), changed: changedSinceLastTag(cwd), hashes, sizeOf: sizeReader(cwd) }).batches;
}

// Priority prefix of batch <index> (failed files + area-mates in planned order); empty without failures.
export async function partitionWithPriority(files, count, cwd = process.cwd()) {
  const unique = [...new Set(files)];
  const { hashes } = await hashFiles(cwd, unique);
  const timing = readTiming(cwd);
  const r = planBatches(unique, count, { timing, changed: changedSinceLastTag(cwd), added: newTestFiles(cwd, unique, timing), hashes, sizeOf: sizeReader(cwd), focus: parseFocus(process.env.UKIT_TEST_FOCUS) });
  return { batches: r.batches, priorities: r.priorities, hot: r.hot };
}

// Guard: an empty batch would make `vitest run` receive no file filter and run the WHOLE suite;
// a listed path missing on disk would match nothing (vitest filters are substrings) and could
// silently run 0 tests. Both must fail the batch rather than pass or over-run.
export function assertBatchRunnable(batch, cwd = process.cwd()) {
  if (!Array.isArray(batch) || batch.length === 0) throw new Error('core batch is empty (no file filter would run the entire suite)');
  const missing = batch.filter((f) => { try { return !statSync(path.join(cwd, f)).isFile(); } catch { return true; } });
  if (missing.length) throw new Error(`core batch lists file(s) not found on disk (would run 0 tests): ${missing.join(', ')}`);
}

async function main() {
  const index = Number(process.argv[2]);
  const count = Number(process.argv[3]);
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 1 || index > count) {
    console.error('usage: run-core-batch.mjs <batch 1..N> <N>');
    process.exit(2);
  }
  const files = listCoreFiles();
  if (files.length === 0) { console.error('[core-batch] no test files listed'); process.exit(1); }
  const plan = await partitionWithPriority(files, count);
  const batch = plan.batches[index - 1];
  const priority = plan.priorities[index - 1] ?? [];
  if (priority.length) console.log(`[core-batch] fail-first: ${plan.hot.length} hot file(s); ${priority.length} run first in this batch`);
  try { assertBatchRunnable(batch); } catch (e) { console.error(`[core-batch] ${e.message}`); process.exit(1); }
  console.log(`[core-batch] ${index}/${count}: ${batch.length} of ${files.length} files`);
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ukit-core-batch-'));
  const report = path.join(tmp, 'report.json');
  const runOnce = () => new Promise((resolve) => {
    try { rmSync(report, { force: true }); } catch { /* best effort */ }
    let done = false; let timedOut = false;
    const finish = (a) => { if (done) return; done = true; clearTimeout(watchdog); let text = null; try { text = readFileSync(report, 'utf8'); } catch { /* no report */ } resolve({ ...a, timedOut, report: text }); };
    const child = spawn('yarn', ['vitest', 'run', ...batch, '--bail', '5', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`], { stdio: 'inherit', env: { ...process.env, UKIT_TEST_PRIORITY_FILES: JSON.stringify(priority) } });
    // Backstop watchdog (same budget as the verifier's per-step deadline; the verifier kills the whole tree first).
    const watchdog = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL'); } catch { /* gone */ } }, Number(process.env.UKIT_VERIFY_STEP_TIMEOUT_MS) || 10 * 60 * 1000);
    watchdog.unref();
    child.on('exit', (code, signal) => finish({ code, signal }));
    child.on('error', (spawnError) => finish({ spawnError }));
  });
  const result = await runWithPolicy(runOnce, { cwd: process.cwd(), label: `core-batch ${index}/${count}` });
  try { // timing evidence only: never affects the verdict
    const entries = {};
    const { hashes } = await hashFiles(process.cwd(), batch);
    for (const r of JSON.parse(readFileSync(report, 'utf8')).testResults ?? []) {
      const rel = path.relative(process.cwd(), r.name).replace(/\\/g, '/');
      if (batch.includes(rel)) entries[rel] = { ms: Math.max(0, Math.round((r.endTime ?? 0) - (r.startTime ?? 0))), failed: r.status === 'failed', hash: hashes[rel] };
    }
    if (Object.keys(entries).length) recordPending(process.cwd(), `${index}of${count}`, entries);
  } catch { /* no report (killed/bail before write) */ }
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  process.exit(result.ok ? 0 : (result.final.kind === 'pass' ? 0 : 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(path.resolve(process.argv[1]))).href) await main();
