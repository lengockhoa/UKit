import { spawn, execFileSync } from 'node:child_process';
import { statSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { runWithPolicy } from './flaky-policy.mjs';
import { planBatches, parseFocus, readTiming, hashFiles, changedSinceLastTag, newTestFiles, recordPending, sizeReader, buildQueue, publishQueue, claimChunk, markChunkDone, laneMayClaim, splitSerial, serialChunks, markChunkEnded, runningChunks, undoneChunks } from './core-plan.mjs';

// Runs batch <index> of <count> of the release core suite (everything `yarn test:release-core`
// would run). The file list is computed at run time from vitest itself, so new tests are never
// skipped; partitioning is deterministic and every invocation proves the batches cover the list.
export const CORE_EXCLUDE = 'tests/integration/packageArtifact*.test.js'; // run by the Artifact smoke step (split into 3 files)

export function listCoreFiles(cwd = process.cwd()) {
  const env = { ...process.env };
  delete env.UKIT_VERIFY_PROGRESS_FILE; // listing must not emit phase progress
  const out = execFileSync('yarn', ['--silent', 'vitest', 'list', '--filesOnly', '--exclude', CORE_EXCLUDE], {
    cwd, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120_000, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return out.split('\n').map((l) => l.trim().replace(/\\/g, '/')).filter((l) => /\.test\.[cm]?js$/.test(l));
}

// Balanced by recorded per-file duration (see core-plan.mjs); same plan as partitionWithPriority (one planner).
export async function partition(files, count, cwd = process.cwd()) {
  return (await partitionWithPriority(files, count, cwd)).batches;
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

// Runs one planned file list through vitest (shared by the fixed-batch and the work-queue modes).
async function runFiles(batch, priority, label, recordLabel) {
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
  const result = await runWithPolicy(runOnce, { cwd: process.cwd(), label });
  try { // timing evidence only: never affects the verdict
    const entries = {};
    const { hashes } = await hashFiles(process.cwd(), batch);
    for (const r of JSON.parse(readFileSync(report, 'utf8')).testResults ?? []) {
      const rel = path.relative(process.cwd(), r.name).replace(/\\/g, '/');
      if (batch.includes(rel)) entries[rel] = { ms: Math.max(0, Math.round((r.endTime ?? 0) - (r.startTime ?? 0))), failed: r.status === 'failed', hash: hashes[rel] };
    }
    if (Object.keys(entries).length) recordPending(process.cwd(), recordLabel, entries);
  } catch { /* no report (killed/bail before write) */ }
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  return result.ok || result.final.kind === 'pass';
}

// release:verify --suite: the whole suite already ran on GitHub for this commit. The lane checks that evidence instead of running
// the files again; the first lane that finds it complete marks the queue done, any doubt fails the lane.
async function laneFromSuite(index, count, dir, suiteDir) {
  const { checkSuiteEvidence } = await import('./suite-evidence.mjs');
  if (undoneChunks(dir)?.length === 0) { console.log(`[core-batch] lane ${index}/${count}: covered by the suite run an earlier lane checked`); process.exit(0); }
  const files = [...new Set(listCoreFiles())];
  const seen = checkSuiteEvidence({ root: process.cwd(), dir: suiteDir, files });
  if (!seen.ok) { for (const p of seen.problems) console.error(`[core-batch] the suite run does not count: ${p}`); process.exit(1); }
  const queue = publishQueue(dir, [{ files, priority: [] }]);
  queue.forEach((_, i) => markChunkDone(dir, i));
  console.log(`[core-batch] lane ${index}/${count}: ${files.length} core files passed in GitHub run ${seen.run} on this commit (${seen.passed} passed tests in the whole suite, ${seen.skipped} skipped on every machine)`);
  process.exit(0);
}

// Work-queue mode (UKIT_CORE_QUEUE_DIR set by the verifier): this phase is a lane that claims chunks from one shared
// planned order until it is drained, so the suite balances over however many lanes the adaptive cap lets run.
async function runLane(index, count, dir) {
  let queue;
  try { queue = JSON.parse(readFileSync(path.join(dir, 'queue.json'), 'utf8')); } catch { queue = null; }
  if (!queue) {
    const files = listCoreFiles();
    if (files.length === 0) { console.error('[core-batch] no test files listed'); process.exit(1); }
    const unique = [...new Set(files)];
    const { hashes } = await hashFiles(process.cwd(), unique);
    const timing = readTiming(process.cwd());
    const { parallel, serial } = splitSerial(unique);
    const plan = planBatches(parallel, 1, { timing, changed: changedSinceLastTag(process.cwd()), added: newTestFiles(process.cwd(), unique, timing), hashes, sizeOf: sizeReader(process.cwd()), focus: parseFocus(process.env.UKIT_TEST_FOCUS) });
    queue = publishQueue(dir, [...buildQueue(parallel, plan), ...serialChunks(serial)]);
  }
  const total = queue.reduce((n, c) => n + c.files.length, 0);
  let ran = 0; let ok = true;
  // Budgeted claiming (laneMayClaim); the verifier refuses PASS unless every chunk has a done marker.
  const started = Date.now();
  const mayClaim = () => laneMayClaim({ index, count, elapsedMs: Date.now() - started, stepTimeoutMs: process.env.UKIT_VERIFY_STEP_TIMEOUT_MS });
  const runChunk = async (i) => {
    const { files: batch, priority } = queue[i];
    try { assertBatchRunnable(batch); } catch (e) { console.error(`[core-batch] ${e.message}`); ok = false; return; }
    console.log(`[core-batch] lane ${index}/${count}: chunk ${i + 1}/${queue.length} (${batch.length} files; ${total} total in queue)`);
    ran += batch.length;
    if (await runFiles(batch, priority ?? [], `core-batch lane ${index}/${count} chunk ${i + 1}`, `lane${index}of${count}-c${i + 1}`)) markChunkDone(dir, i); else ok = false;
  };
  const firstSerial = queue.findIndex((c) => c.serial); const shared = firstSerial === -1 ? queue.length : firstSerial;
  for (let i = mayClaim() ? claimChunk(dir, shared) : null; i !== null; i = mayClaim() ? claimChunk(dir, shared) : null) {
    try { await runChunk(i); } finally { markChunkEnded(dir, i); }
  }
  if (index === count && shared < queue.length) {
    // Bounded: a lane that was killed never marks its chunk ended (the run is failing then anyway).
    const until = Date.now() + (Number(process.env.UKIT_VERIFY_STEP_TIMEOUT_MS) || 10 * 60 * 1000) / 2;
    while (runningChunks(dir).length && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
    for (let i = claimChunk(dir, queue.length, shared); i !== null; i = claimChunk(dir, queue.length, shared)) await runChunk(i);
  }
  const left = (index === count ? queue.length : shared) - readdirSync(dir).filter((n) => n.startsWith('claim-')).length;
  console.log(`[core-batch] lane ${index}/${count} ran ${ran} file(s); ${left > 0 ? `stopped at its time budget, ${left} chunk(s) left for later lanes` : 'queue drained'}`);
  process.exit(ok ? 0 : 1);
}

async function main() {
  const index = Number(process.argv[2]);
  const count = Number(process.argv[3]);
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 1 || index > count) {
    console.error('usage: run-core-batch.mjs <batch 1..N> <N>');
    process.exit(2);
  }
  if (process.env.UKIT_CORE_QUEUE_DIR && process.env.UKIT_CORE_SUITE_DIR) await laneFromSuite(index, count, process.env.UKIT_CORE_QUEUE_DIR, process.env.UKIT_CORE_SUITE_DIR);
  if (process.env.UKIT_CORE_QUEUE_DIR) await runLane(index, count, process.env.UKIT_CORE_QUEUE_DIR);
  const files = listCoreFiles();
  if (files.length === 0) { console.error('[core-batch] no test files listed'); process.exit(1); }
  const plan = await partitionWithPriority(files, count);
  const batch = plan.batches[index - 1];
  const priority = plan.priorities[index - 1] ?? [];
  if (priority.length) console.log(`[core-batch] fail-first: ${plan.hot.length} hot file(s); ${priority.length} run first in this batch`);
  try { assertBatchRunnable(batch); } catch (e) { console.error(`[core-batch] ${e.message}`); process.exit(1); }
  console.log(`[core-batch] ${index}/${count}: ${batch.length} of ${files.length} files`);
  const ok = await runFiles(batch, priority, `core-batch ${index}/${count}`, `${index}of${count}`);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(path.resolve(process.argv[1]))).href) await main();
