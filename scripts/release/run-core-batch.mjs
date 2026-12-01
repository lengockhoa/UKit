import { spawn, execFileSync } from 'node:child_process';
import { statSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HEAVY_FIRST } from './heavy-first.mjs';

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

export function partition(files, count, cwd = process.cwd()) {
  const size = (f) => { try { return statSync(path.join(cwd, f)).size; } catch { return 0; } };
  const heavy = (f) => { const i = HEAVY_FIRST.indexOf(f); return i === -1 ? HEAVY_FIRST.length : i; };
  const ordered = [...new Set(files)].sort((a, b) => heavy(a) - heavy(b) || size(b) - size(a) || (a < b ? -1 : 1));
  const batches = Array.from({ length: count }, () => []);
  ordered.forEach((f, i) => batches[i % count].push(f)); // round-robin spreads heavy files
  const union = batches.flat();
  if (union.length !== new Set(files).size || !files.every((f) => union.includes(f))) {
    throw new Error('core batch partition does not cover the full test file list');
  }
  return batches;
}

// Guard: an empty batch would make `vitest run` receive no file filter and run the WHOLE suite;
// a listed path missing on disk would match nothing (vitest filters are substrings) and could
// silently run 0 tests. Both must fail the batch rather than pass or over-run.
export function assertBatchRunnable(batch, cwd = process.cwd()) {
  if (!Array.isArray(batch) || batch.length === 0) throw new Error('core batch is empty (no file filter would run the entire suite)');
  const missing = batch.filter((f) => { try { return !statSync(path.join(cwd, f)).isFile(); } catch { return true; } });
  if (missing.length) throw new Error(`core batch lists file(s) not found on disk (would run 0 tests): ${missing.join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(path.resolve(process.argv[1]))).href) {
  const index = Number(process.argv[2]);
  const count = Number(process.argv[3]);
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 1 || index > count) {
    console.error('usage: run-core-batch.mjs <batch 1..N> <N>');
    process.exit(2);
  }
  const files = listCoreFiles();
  if (files.length === 0) { console.error('[core-batch] no test files listed'); process.exit(1); }
  const batch = partition(files, count)[index - 1];
  try { assertBatchRunnable(batch); } catch (e) { console.error(`[core-batch] ${e.message}`); process.exit(1); }
  console.log(`[core-batch] ${index}/${count}: ${batch.length} of ${files.length} files`);
  const child = spawn('yarn', ['vitest', 'run', ...batch, '--bail', '5'], { stdio: 'inherit' });
  // Backstop watchdog (same budget as the verifier's per-step deadline; the verifier kills the whole tree first).
  const watchdog = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, Number(process.env.UKIT_VERIFY_STEP_TIMEOUT_MS) || 10 * 60 * 1000);
  watchdog.unref();
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
  child.on('error', () => process.exit(1));
}
