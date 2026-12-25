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
 *     [--test-scope <scope>] [--input-fixture <fixture>] [--provider <name>] [--quota <limit>]   (undeclared -> UNKNOWN)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { captureEnvironment, validateWorkload } from './speed-evidence.mjs';

const SLOWDOWN_LIMIT = 2.0;

// BUG-C22-21: a level must never wait forever — one wedged `shell:true` child
// used to leave `settled < n` permanently and hang the whole benchmark
// mid-level. A per-level deadline SIGKILLs unsettled children (their whole
// process group — detached:true puts each `sh -c` in its own group so
// grandchildren die too) and resolves the level marked timedOut.
// UKIT_BENCH_LEVEL_TIMEOUT_MS overrides the budget for tests.
const LEVEL_TIMEOUT_MS = Number(process.env.UKIT_BENCH_LEVEL_TIMEOUT_MS) || 30 * 60 * 1000; // 30 min

function parseArgs(argv) {
  const opts = { levels: '1,3,5,10', cmd: 'yarn test:release-core', out: '.cache/bench/parallel-agents.json', 'test-scope': null, 'input-fixture': null, provider: null, quota: null };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!['--levels', '--cmd', '--out', '--test-scope', '--input-fixture', '--provider', '--quota'].includes(key)) {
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

const STDERR_TAIL_MAX = 400;
const RAW_KEEP = 8192;
const LOCK_TIMEOUT_RE = /(lock[^\n]{0,80}(time(d)? ?out|timeout|could not (be )?acquire|failed to acquire|ELOCKED|EEXIST|stale))|((time(d)? ?out|timeout)[^\n]{0,80}lock)/i;
const LOCK_WAIT_RE = /lock[^\n]{0,60}?(?:wait(?:ed)?|after|took)[^\d\n]{0,20}(\d+(?:\.\d+)?)\s*ms/i;

// Redact absolute host paths, home dir, emails and token-looking values from a stderr tail.
export function redactTail(text, max = STDERR_TAIL_MAX) {
  let out = String(text || '');
  const home = os.homedir();
  if (home && home.length > 1) out = out.split(home).join('<home>');
  out = out
    .replace(/\/(?:Users|home|var\/folders|private|Volumes|tmp)\/[^\s'"`:)]*/g, '<path>')
    .replace(/[A-Za-z]:\\[^\s'"`]*/g, '<path>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b(?:sk|ghp|npm|xox[a-z])[-_][A-Za-z0-9_-]{12,}/g, '<token>')
    .replace(/((?:token|secret|password|api[_-]?key)\s*[=:]\s*)\S+/gi, '$1<redacted>');
  return out.length > max ? out.slice(-max) : out;
}

// Failure classification: lock-timeout / non-zero-exit / crash / timeout; null = success.
export function classifyAgent({ exitCode, signal, spawnError, timedOut, output }) {
  if (timedOut) return 'timeout';
  if (spawnError || (signal && (exitCode == null || exitCode > 128))) return 'crash';
  if (exitCode === 0) return null;
  if (LOCK_TIMEOUT_RE.test(output || '')) return 'lock-timeout';
  return 'non-zero-exit';
}

export function parseLockWaitMs(output) {
  const m = LOCK_WAIT_RE.exec(output || '');
  return m ? Number(m[1]) : null; // null = command did not report a lock wait
}

export function runLevel(n, cmd, { timeoutMs = LEVEL_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let live = 0;
    let highWater = 0;
    let settled = 0;
    let timedOut = false;
    let finished = false;
    const children = [];
    const agents = [];
    const finalize = (i, extra) => {
      const rec = agents[i];
      const output = rec.raw;
      const endedAtMs = Date.now() - t0;
      const failureClass = classifyAgent({ ...extra, output, timedOut: extra.timedOut });
      agents[i] = {
        agent: i + 1,
        // V5-12: what triggered the agent, how its input was represented, and what it returned (exit code / signal below).
        trigger: { command: cmd, via: 'shell' },
        input: 'none (stdin ignored)',
        exitCode: extra.exitCode ?? null,
        signal: extra.signal ?? null,
        stderrTail: redactTail(rec.err),
        lockWaitMs: parseLockWaitMs(output),
        startMs: rec.startMs,
        endMs: endedAtMs,
        durationMs: endedAtMs - rec.startMs,
        outcome: failureClass ? 'fail' : 'pass',
        failureClass,
      };
    };
    // BUG-C22-21: per-level deadline — kill stragglers and resolve marked-failed.
    const deadline = setTimeout(() => {
      timedOut = true;
      children.forEach((child, i) => {
        if (!child.ukitSettled) {
          child.ukitSettled = true;
          settled += 1;
          finalize(i, { exitCode: null, signal: 'SIGKILL', timedOut: true });
          try {
            process.kill(-child.pid, 'SIGKILL'); // kill the whole process tree
          } catch {
            try { child.kill('SIGKILL'); } catch { /* already gone */ }
          }
        }
      });
      maybeFinish();
    }, timeoutMs);
    deadline.unref();
    for (let i = 0; i < n; i += 1) {
      const child = spawn(cmd, { shell: true, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      agents[i] = { raw: '', err: '', startMs: Date.now() - t0 };
      live += 1;
      highWater = Math.max(highWater, live);
      children.push(child);
      const keep = (prev, chunk) => (prev + chunk).slice(-RAW_KEEP);
      child.stdout.on('data', (d) => { agents[i].raw = keep(agents[i].raw, d.toString()); });
      child.stderr.on('data', (d) => {
        const t = d.toString();
        agents[i].raw = keep(agents[i].raw, t);
        agents[i].err = keep(agents[i].err, t);
      });
      child.on('error', (e) => {
        if (child.ukitSettled) return;
        child.ukitSettled = true;
        live -= 1;
        settled += 1;
        agents[i].err = keep(agents[i].err, String(e && e.message));
        finalize(i, { exitCode: null, spawnError: true });
        maybeFinish();
      });
      child.on('close', (code, signal) => {
        if (child.ukitSettled) return;
        child.ukitSettled = true;
        live -= 1;
        settled += 1;
        // dash (Linux /bin/sh) stays the parent and reports a killed child as 128 + signal number; bash execs, so the signal is seen directly.
        finalize(i, { exitCode: code, signal: signal ?? (code > 128 ? Object.keys(os.constants.signals).find((s) => os.constants.signals[s] === code - 128) ?? null : null) });
        maybeFinish();
      });
    }
    function maybeFinish() {
      if (finished) return;
      if (settled === n) {
        finished = true;
        clearTimeout(deadline);
        if (timedOut) {
          console.error(`[bench] level n=${n}: deadline ${timeoutMs}ms exceeded — unsettled children killed and counted as failures`);
        }
        const failures = agents.filter((a) => a.outcome === 'fail').length;
        const failureClasses = {};
        for (const a of agents) if (a.failureClass) failureClasses[a.failureClass] = (failureClasses[a.failureClass] || 0) + 1;
        resolve({ n, wallClockMs: Date.now() - t0, failures, failureClasses, agents, concurrencyHighWaterMark: highWater, timedOut });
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

/**
 * V5-04 #423/#424/#425: compare the levels at the SAME workload. Per level: observed useful overlap (sum of agent run times over
 * the wall clock: 1 = no overlap), total time against the first level, whether the comparison is equivalent (same command and every
 * agent passed at every level) and, when a higher level is slower than the first, the measured reasons: CPU oversubscription,
 * lock wait overhead (sum of lockWaitMs) and the critical path (the slowest agent decides the wall clock).
 */
export function compareLevels(rows, { cpuCount = os.cpus().length } = {}) {
  const base = rows[0];
  const commands = new Set(rows.flatMap((r) => r.agents.map((a) => a.trigger?.command)));
  const missingCommand = commands.has(undefined) || commands.has(null) || commands.has('');
  const equivalent = !missingCommand && commands.size === 1 && rows.every((r) => r.failures === 0 && r.agents.every((a) => a.outcome === 'pass'));
  const levels = rows.map((r) => {
    const sum = r.agents.reduce((t, a) => t + a.durationMs, 0);
    const slowest = r.agents.reduce((m, a) => Math.max(m, a.durationMs), 0);
    const lockWaitMs = r.agents.reduce((t, a) => t + (a.lockWaitMs || 0), 0);
    const slower = r !== base && base.wallClockMs > 0 && r.wallClockMs > base.wallClockMs;
    const reasons = [];
    if (slower) {
      if (r.n > cpuCount) reasons.push(`cpu-oversubscribed: ${r.n} workers on ${cpuCount} CPUs`);
      if (lockWaitMs > 0) reasons.push(`lock-wait-overhead: ${lockWaitMs} ms waiting on shared locks`);
      if (slowest >= r.wallClockMs * 0.9) reasons.push(`critical-path: slowest agent ${slowest} ms of ${r.wallClockMs} ms wall clock`);
      if (!reasons.length) reasons.push('unexplained: no overhead or critical-path signal in the recorded fields');
    }
    return { n: r.n, wallClockMs: r.wallClockMs, overlap: r.wallClockMs > 0 ? sum / r.wallClockMs : null, vsFirst: base.wallClockMs > 0 ? r.wallClockMs / base.wallClockMs : null, slower, reasons };
  });
  return { equivalent, ...(missingCommand ? { notEquivalentReason: 'missing-trigger-command: an agent recorded no command' } : {}), levels };
}

/** V5-12: per-run record of commit, installed package, host/OS/versions, active config, CPU, RAM, storage and compute limits. */
export function benchEnvironment(opts, levels, { root = process.cwd() } = {}) {
  let commit;
  const g = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 5000 });
  if (g.status === 0 && /^[0-9a-f]{40}$/.test(g.stdout.trim())) commit = g.stdout.trim();
  let installedPackage;
  try { const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); installedPackage = `${pkg.name}@${pkg.version}`; } catch { /* stays UNKNOWN */ }
  return {
    ...captureEnvironment({ commit, installedPackage, config: { levels, cmd: opts.cmd }, provider: opts.provider ?? undefined, quota: opts.quota ?? undefined, root }),
    allowedCompute: { maxConcurrentAgents: Math.max(...levels), levelTimeoutMs: LEVEL_TIMEOUT_MS, slowdownLimit: SLOWDOWN_LIMIT },
  };
}

/** V5-12: the exact workload - command, test scope, input fixture and the output every agent must produce. */
export function benchWorkload(opts) {
  // Scope and fixture must be declared by the caller; an undeclared one is recorded as UNKNOWN (listed in `undeclared`), never a
  // placeholder description. A declared-but-blank value is refused by validateWorkload before any agent starts.
  const undeclared = ['test-scope', 'input-fixture'].filter((k) => opts[k] === null || opts[k] === undefined);
  const val = (k) => (undeclared.includes(k) ? 'UNKNOWN' : opts[k]);
  const w = { command: opts.cmd, testScope: val('test-scope'), inputFixture: val('input-fixture'), outputObligations: ['every agent exits 0 without a signal or deadline kill'] };
  validateWorkload(w);
  if (undeclared.length) w.undeclared = undeclared;
  return w;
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
  const environment = benchEnvironment(opts, levels);
  const workload = benchWorkload(opts);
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
    levels: rows.map(({ n, wallClockMs, slowdownFactor, perRunCost, failures, failureClasses, agents, concurrencyHighWaterMark, timedOut, unmeasurable }) => ({
      n, wallClockMs, slowdownFactor, perRunCost, failures, failureClasses, agents, concurrencyHighWaterMark, timedOut, unmeasurable,
    })),
    recommended,
    comparison: compareLevels(rows, { cpuCount }),
    workload,
    environment,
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

  for (const r of result.levels) {
    for (const a of r.agents.filter((x) => x.outcome === 'fail')) {
      console.log(`n=${r.n} agent ${a.agent}: FAIL class=${a.failureClass} exit=${a.exitCode} signal=${a.signal} lockWaitMs=${a.lockWaitMs} ${a.startMs}-${a.endMs}ms stderrTail=${JSON.stringify(a.stderrTail)}`);
    }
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
