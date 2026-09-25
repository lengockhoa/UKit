#!/usr/bin/env node
/**
 * parallel-agents.mjs — TASK-004 harness.
 *
 * Measures the *machine-contention* component of N parallel agents by spawning N concurrent
 * child processes (default `yarn test:release-core`) per level and recording wall-clock.
 * This deliberately does NOT claim to benchmark LLM agent wall-clock (token counts, server
 * load and retries make that irreproducible) — see TASK-004 planner note #1.
 *
 * Usage:
 *   node scripts/bench/parallel-agents.mjs [--levels 1,3,5,10] [--cmd "<test command>"] [--out <path>]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SLOWDOWN_LIMIT = 2.0;

// BUG-C22-21: a level must never wait forever — one wedged `shell:true` child
// used to leave `settled < n` permanently and hang the whole benchmark
// mid-level. A per-level deadline SIGKILLs unsettled children (their whole
// process group — detached:true puts each `sh -c` in its own group so
// grandchildren die too) and resolves the level marked timedOut.
// UKIT_BENCH_LEVEL_TIMEOUT_MS overrides the budget for tests.
const LEVEL_TIMEOUT_MS = Number(process.env.UKIT_BENCH_LEVEL_TIMEOUT_MS) || 30 * 60 * 1000; // 30 min

function parseArgs(argv) {
  const opts = { levels: '1,3,5,10', cmd: 'yarn test:release-core', out: '.cache/bench/parallel-agents.json' };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key !== '--levels' && key !== '--cmd' && key !== '--out') {
      throw new Error(`unknown argument: ${key}`);
    }
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) {
      throw new Error(`missing value for ${key}`);
    }
    opts[key.slice(2)] = val;
    i += 1;
  }
  return opts;
}

function parseLevels(raw) {
  if (!/^\d+(,\d+)*$/.test(raw.trim())) {
    throw new Error(`unparseable --levels value: "${raw}" (expected comma-separated positive integers, e.g. 1,3,5,10)`);
  }
  const levels = raw.split(',').map((s) => parseInt(s, 10));
  if (levels.some((n) => n < 1)) throw new Error(`--levels values must be >= 1, got: ${raw}`);
  return levels;
}

function runLevel(n, cmd) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let live = 0;
    let highWater = 0;
    let failures = 0;
    let settled = 0;
    let timedOut = false;
    let finished = false;
    const children = [];
    // BUG-C22-21: per-level deadline — kill stragglers and resolve marked-failed.
    const deadline = setTimeout(() => {
      timedOut = true;
      for (const child of children) {
        if (!child.ukitSettled) {
          child.ukitSettled = true;
          settled += 1;
          failures += 1;
          try {
            process.kill(-child.pid, 'SIGKILL'); // kill the whole process tree
          } catch {
            try { child.kill('SIGKILL'); } catch { /* already gone */ }
          }
        }
      }
      maybeFinish();
    }, LEVEL_TIMEOUT_MS);
    deadline.unref();
    for (let i = 0; i < n; i += 1) {
      const child = spawn(cmd, { shell: true, stdio: 'ignore', detached: true });
      live += 1;
      highWater = Math.max(highWater, live);
      children.push(child);
      child.on('error', () => {
        if (child.ukitSettled) return;
        child.ukitSettled = true;
        live -= 1;
        settled += 1;
        failures += 1;
        maybeFinish();
      });
      child.on('exit', (code) => {
        if (child.ukitSettled) return;
        child.ukitSettled = true;
        live -= 1;
        settled += 1;
        if (code !== 0) failures += 1;
        maybeFinish();
      });
    }
    function maybeFinish() {
      if (finished) return;
      if (settled === n) {
        finished = true;
        clearTimeout(deadline);
        if (timedOut) {
          console.error(`[bench] level n=${n}: deadline ${LEVEL_TIMEOUT_MS}ms exceeded — unsettled children killed and counted as failures`);
        }
        resolve({ n, wallClockMs: Date.now() - t0, failures, concurrencyHighWaterMark: highWater, timedOut });
      }
    }
  });
}

function fail(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

// BUG-C27-24: `wallClockMs === 0` (a sub-ms --cmd) made the base `base` 0 →
// every slowdownFactor NaN → `eligible` empty → `eligible.reduce(..., eligible[0])`
// dereffed undefined and threw a cryptic TypeError AFTER the whole benchmark ran.
// `wallClockMs === 0` is below Date.now() resolution for a spawned child, so it is
// marked unmeasurable and excluded; an empty `eligible` yields recommended=null so
// main() fails with a clear message, and the reduce is seeded with rows[0] so it can
// never deref undefined.
export function computeRecommendation(rows) {
  const base = rows[0].wallClockMs;
  for (const row of rows) {
    row.unmeasurable = row.wallClockMs === 0 || base === 0;
    row.slowdownFactor = base === 0 ? NaN : row.wallClockMs / base;
    row.perRunCost = row.wallClockMs / row.n;
  }
  const eligible = rows.filter((r) => !r.unmeasurable && r.slowdownFactor <= SLOWDOWN_LIMIT);
  const recommended = eligible.length === 0
    ? null
    : eligible.reduce((best, r) => (r.perRunCost < best.perRunCost ? r : best), rows[0]).n;
  return { recommended, eligible };
}


async function main() {
  const opts = (() => {
    try {
      return parseArgs(process.argv.slice(2));
    } catch (err) {
      fail(err.message);
    }
  })();
  let levels;
  try {
    levels = parseLevels(opts.levels);
  } catch (err) {
    fail(err.message);
  }

  const cpuCount = os.cpus().length;
  const loadAvgStart = os.loadavg();
  const startedAt = new Date().toISOString();

  const rows = [];
  for (const n of levels) {
    // eslint-disable-next-line no-await-in-loop -- levels are measured sequentially on purpose
    rows.push(await runLevel(n, opts.cmd));
  }
  const { recommended } = computeRecommendation(rows);
  if (recommended === null) {
    fail('no level met slowdown limit (base wall clock 0ms?) — benchmark is unmeasurable; rerun with a slower --cmd');
  }

  const loadAvgEnd = os.loadavg();
  const finishedAt = new Date().toISOString();

  const result = {
    cpuCount,
    levels: rows.map(({ n, wallClockMs, slowdownFactor, perRunCost, failures, concurrencyHighWaterMark, timedOut, unmeasurable }) => ({
      n, wallClockMs, slowdownFactor, perRunCost, failures, concurrencyHighWaterMark, timedOut, unmeasurable,
    })),
    recommended,
    measurementConditions: { loadAvgStart, loadAvgEnd, startedAt, finishedAt, cpuCount },
  };

  // Print the human table first so a failed --out write still shows the numbers.
  const header = 'n'.padStart(4) + '  ' + 'wallClockMs'.padStart(12) + '  ' + 'slowdownFactor'.padStart(15) + '  ' + 'perRunCost'.padStart(11) + '  ' + 'failures'.padStart(8) + '  ' + 'concurrencyHighWaterMark'.padStart(23);
  console.log(header);
  for (const r of result.levels) {
    console.log(
      String(r.n).padStart(4)
      + '  ' + String(r.wallClockMs).padStart(12)
      + '  ' + (r.unmeasurable ? 'unmeasurable'.padStart(15) : r.slowdownFactor.toFixed(2).padStart(15))
      + '  ' + r.perRunCost.toFixed(1).padStart(11)
      + '  ' + String(r.failures).padStart(8)
      + '  ' + String(r.concurrencyHighWaterMark).padStart(23),
    );
  }
  console.log(`recommended: ${recommended} (best perRunCost with slowdownFactor <= ${SLOWDOWN_LIMIT}) on ${cpuCount} CPUs`);
  console.log(`loadAvgStart: [${loadAvgStart.map((v) => v.toFixed(2)).join(', ')}]  loadAvgEnd: [${loadAvgEnd.map((v) => v.toFixed(2)).join(', ')}]`);

  // Overwrite (never append), and never leave a partial file behind.
  const outPath = path.resolve(opts.out);
  try {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const body = JSON.stringify(result, null, 2) + '\n';
    fs.writeFileSync(outPath, body);
  } catch (err) {
    fail(`cannot write --out ${outPath}: ${err.message}`);
  }

  const totalFailures = result.levels.reduce((s, r) => s + r.failures, 0);
  if (totalFailures > 0) {
    const perLevel = result.levels.filter((r) => r.failures > 0).map((r) => `n=${r.n}: ${r.failures}/${r.n} failed`).join('; ');
    fail(`bench command failed: ${perLevel}`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => fail(err && err.message ? err.message : String(err)));
}
