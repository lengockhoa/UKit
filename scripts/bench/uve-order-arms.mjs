#!/usr/bin/env node
// Ranking and scheduling measured on the SHIPPED engine with real planted faults in a generated project (uve-scale-shipped).
//   node scripts/bench/uve-order-arms.mjs [--cases 1200] [--faults 12] [--max-share 0.25] [--arms-only | --rank-only | --totals-only] --out <file.json>
// ranking:    six orders of the same required files (shipped `rank` for short/dep/hist/combined); each order is really executed, one
//             fresh vitest process per file, until the first failure. Faults are replayed in time: hist/combined only ever see the
//             failures of EARLIER faults.
// scheduling: seven ways to run one suite that contains a regression, each through the shipped CLI (naive = the framework's default).
//             The suite has one test that needs a second attempt, so every arm shows what it does with a retry. --rounds <n> repeats
//             the arms, every other round backwards. macOS: disk traffic from proc_pid_rusage, sampled every 250 ms.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProject } from './uve-scale-shipped.mjs';
import { SAMPLER } from './uve-scale-run.mjs';
import { rank, reverseDepths } from '../../template_project/.claude/ukit/index/uve-rank.mjs';
import { pickFaults } from '../../template_project/.claude/ukit/index/uve-shadow.mjs';
import * as uve from '../../template_project/.claude/ukit/index/uve.mjs';
import { availableMemoryMb } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
const VITEST = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const DAY = 86_400_000;
const r2 = (n) => Math.round(n * 100) / 100;
export const mean = (l) => (l.length ? r2(l.reduce((a, b) => a + b, 0) / l.length) : null);
const envFor = (home, extra = {}) => { const e = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), UKIT_UVE_SLOTS: '0', ...extra }; for (const k of ['VITEST', 'NODE_ENV', 'UKIT_RELEASE_VERIFY', 'UKIT_TEST_FOCUS', 'VITEST_WORKER_ID', 'VITEST_POOL_ID']) delete e[k]; return e; };

function tree(pid) {
  const out = spawnSync('ps', ['-axo', 'pid=,ppid=,rss='], { timeout: 60_000, encoding: 'utf8' }).stdout ?? '';
  const kids = new Map(); const rss = new Map();
  for (const l of out.split('\n')) { const [p, pp, r] = l.trim().split(/\s+/).map(Number); if (!p) continue; rss.set(p, r); if (!kids.has(pp)) kids.set(pp, []); kids.get(pp).push(p); }
  const all = []; const q = [pid]; while (q.length) { const p = q.pop(); if (rss.has(p)) all.push(p); q.push(...(kids.get(p) ?? [])); }
  return { pids: all, mb: all.reduce((a, p) => a + rss.get(p), 0) / 1024 };
}

/** One child with its whole process tree sampled: wall, CPU, block I/O, summed peak RSS, process counts, lowest free memory. */
export async function observe(cwd, env, args) {
  const mac = process.platform === 'darwin';
  const t0 = performance.now(); const startedAt = Date.now();
  const c = spawn(mac ? '/usr/bin/time' : process.execPath, mac ? ['-l', process.execPath, ...args] : args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let so = ''; let se = ''; c.stdout.on('data', (d) => { so += d; }); c.stderr.on('data', (d) => { se = (se + d).slice(-20_000); });
  const disk = mac ? spawn('python3', ['-I', '-c', SAMPLER, String(c.pid)], { stdio: ['ignore', 'pipe', 'ignore'] }) : null; let sampled = ''; disk?.stdout.on('data', (d) => { sampled += d; }); const diskDone = disk ? new Promise((res) => { disk.on('close', res); disk.on('error', res); }) : null;
  let peakMb = 0; let peakProcs = 0; const seen = new Set(); let minFree = availableMemoryMb() ?? null;
  const tick = () => { const t = tree(c.pid); peakMb = Math.max(peakMb, t.mb); peakProcs = Math.max(peakProcs, t.pids.length); t.pids.forEach((p) => seen.add(p)); };
  const timer = setInterval(tick, 200); const free = setInterval(() => { const f = availableMemoryMb(); if (f != null) minFree = minFree == null ? f : Math.min(minFree, f); }, 1000);
  const status = await new Promise((res) => c.on('close', res)); clearInterval(timer); clearInterval(free); await diskDone; let io = {}; try { io = JSON.parse(sampled); } catch { /* no figure */ }
  const n = (re) => { const m = re.exec(se); return m ? Number(m[1]) : null; };
  const user = n(/([\d.]+)\s+user/); const sys = n(/([\d.]+)\s+sys/);
  let json = null; try { json = JSON.parse(so); } catch { /* framework output */ }
  return { status, startedAt, json, stdout: so, stderr: se, cost: { wallMs: Math.round(performance.now() - t0), cpuS: user == null ? null : r2(user + sys), peakTreeRssMb: Math.round(peakMb), minAvailableMb: minFree, blockIn: n(/(\d+)\s+block input operations/), blockOut: n(/(\d+)\s+block output operations/), peakProcesses: peakProcs, processesSeen: seen.size, diskReadMB: io.diskReadMB ?? null, diskWrittenMB: io.diskWrittenMB ?? null } };
}

export async function prepare(dir, cases) {
  const home = path.join(dir, '..', `${path.basename(dir)}-home`); fs.mkdirSync(home, { recursive: true });
  const g = makeProject(dir, cases); const env = envFor(home);
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8', env, maxBuffer: 1 << 28 });
  git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base');
  spawnSync(process.execPath, [path.join(IDX, 'refresh-index.mjs'), '--root', dir], { timeout: 600_000, env });
  const cli = (args, extra = {}) => observe(dir, { ...env, ...extra }, [path.join(IDX, 'test-batches.mjs'), args[0], '--framework', 'vitest', '--root', dir, '--json', ...args.slice(1)]);
  const index = uve.loadIndex(dir); const graph = uve.buildGraph(dir, index);
  const items = []; for (const [from, tos] of graph.fwd) for (const to of tos) items.push({ from, to });
  const universe = fs.readdirSync(path.join(dir, 'tests')).map((f) => `tests/${f}`).sort();
  const tracked = git('ls-files').stdout.split('\n').filter(Boolean);
  const faults = (limit) => pickFaults({ root: dir, files: tracked, universe, index, limit }).filter((x) => !/config|fixture/.test(x.category));
  return { dir, env, g, cli, items, universe, faults };
}

function shuffled(list, seed) { const a = [...list]; let s = seed; for (let i = a.length - 1; i > 0; i -= 1) { s = (s * 1103515245 + 12345) % 2147483648; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const failingFiles = (j) => [...new Set([...(j?.failedIds ?? []).map((id) => String(id).split(' > ')[0]), ...(j?.fileErrors ?? []).map((e) => e.file)])].sort();

/** Orders offered for one change; `failures` holds only what happened before `now`. */
export function ordersFor({ universe, items, changed, history, failures, now, seed }) {
  const ctx = { changed: [changed], imports: { items }, history, failures, now };
  const t = performance.now(); const combined = rank(universe, { ...ctx, mode: 'combined' }); const overheadMs = r2(performance.now() - t);
  return { overheadMs, explain: combined.explain, orders: { existing: [...universe], random: shuffled(universe, seed), shortest: rank(universe, { ...ctx, mode: 'short' }).order, dependency: rank(universe, { ...ctx, mode: 'dep' }).order, history: rank(universe, { ...ctx, mode: 'hist' }).order, combined: combined.order } };
}

export async function rankingBench(p, { limit = 12, maxShare = 1, log = () => {} } = {}) {
  const failures = {}; const out = []; const skipped = [];
  const hist = () => JSON.parse(fs.readFileSync(path.join(p.dir, '.ukit/storage/test-batches/history.json'), 'utf8'));
  const base = await p.cli(['run', '--batch-files', '1']); if (base.json?.verdict !== 'PASS') throw new Error('the unchanged suite must be green');
  const history = hist(); let day = 0;
  // `maxShare` < 1 keeps only regressions few tests see (deepest modules first): where most of the suite fails, any order is right at once
  const list = p.faults(limit * 4); if (maxShare < 1) list.reverse();
  for (const f of list) {
    if (out.length >= limit) break;
    const abs = path.join(p.dir, f.file); const orig = fs.readFileSync(abs, 'utf8'); day += 1; const now = day * DAY;
    try {
      fs.writeFileSync(abs, f.text);
      const full = await p.cli(['run']); const failing = failingFiles(full.json);
      if (!failing.length || failing.length === p.universe.length || failing.length > p.universe.length * maxShare) { skipped.push({ file: f.file, line: f.line, failing: failing.length }); continue; }
      const trainedOn = Object.values(failures).flat(); const o = ordersFor({ universe: p.universe, items: p.items, changed: f.file, history, failures, now, seed: 7 + day });
      const depth = reverseDepths({ items: p.items }, [f.file]); const nearest = Math.min(...failing.map((x) => depth.get(x) ?? Infinity));
      const arms = {};
      for (const [name, order] of Object.entries(o.orders)) {
        let first = null; let action = null; let ran = 0; let cpu = 0; let rss = 0; const t0 = performance.now();
        for (const file of order) {
          const rep = path.join(p.dir, '.ukit', 'order.json'); fs.rmSync(rep, { force: true });
          const r = await observe(p.dir, p.env, [VITEST, 'run', file, '--reporter=json', `--outputFile=${rep}`, '--no-file-parallelism']);
          ran += 1; cpu += r.cost.cpuS ?? 0; rss = Math.max(rss, r.cost.peakTreeRssMb);
          if (r.status !== 0) {
            const at = Math.round(performance.now() - t0); first ??= { ms: at, file, position: ran };
            const msg = JSON.parse(fs.readFileSync(rep, 'utf8')).testResults.flatMap((x) => x.assertionResults).find((x) => x.status === 'failed')?.failureMessages?.[0] ?? '';
            // actionable: expected/actual with a location, from a failing test as close to the defect as any failing test is
            if ((depth.get(file) ?? Infinity) === nearest && /expected/.test(msg) && /:\d+:\d+/.test(msg)) { action = { ms: at, file, position: ran }; break; }
          }
        }
        arms[name] = { firstFailure: first, actionable: action, filesRun: ran, cpuS: r2(cpu), peakTreeRssMb: rss, positionOfLastFailing: Math.max(...failing.map((x) => order.indexOf(x))) + 1 };
      }
      out.push({ step: day, now, file: f.file, line: f.line, category: f.category, failing, trainedOnFailuresBefore: trainedOn.length, newestTraining: trainedOn.length ? Math.max(...trainedOn) : null, rankOverheadMs: o.overheadMs, fullRunMs: full.cost.wallMs, scores: Object.fromEntries(p.universe.map((u) => [u, r2(o.explain[u].score / 1.5)])), arms });
      for (const x of failing) (failures[x] ??= []).push(now);
      log(`fault ${out.length}/${limit} ${f.file}:${f.line} failing ${failing.length} ${Object.entries(arms).map(([k, a]) => `${k}=${a.firstFailure.position}`).join(' ')}`);
    } finally { fs.writeFileSync(abs, orig); }
  }
  return { suiteFiles: p.universe.length, baselineRunMs: base.cost.wallMs, faults: out, skipped, summary: summarizeRanking(out, p.universe.length) };
}

/** One narrow regression, every order executed to the END: what an order costs in total, not only until the first failure. */
export async function totalsBench(p, { log = () => {} } = {}) {
  await p.cli(['run', '--batch-files', '1']); const history = JSON.parse(fs.readFileSync(path.join(p.dir, '.ukit/storage/test-batches/history.json'), 'utf8'));
  const f = p.faults(48).reverse().find((x) => /contract/.test(x.file)); const abs = path.join(p.dir, f.file); const orig = fs.readFileSync(abs, 'utf8'); const arms = {};
  try {
    fs.writeFileSync(abs, f.text); const o = ordersFor({ universe: p.universe, items: p.items, changed: f.file, history, failures: {}, now: DAY, seed: 8 });
    for (const [name, order] of Object.entries(o.orders)) {
      const t0 = performance.now(); let cpu = 0; let rss = 0; const failing = [];
      for (const file of order) { const r = await observe(p.dir, p.env, [VITEST, 'run', file, '--no-file-parallelism']); cpu += r.cost.cpuS ?? 0; rss = Math.max(rss, r.cost.peakTreeRssMb); if (r.status !== 0) failing.push(file); }
      arms[name] = { filesRun: order.length, wallMs: Math.round(performance.now() - t0), cpuS: r2(cpu), peakTreeRssMb: rss, failing: failing.sort() }; log(`${name} total ${arms[name].wallMs} ms, ${arms[name].cpuS} cpu s`);
    }
    return { fault: { file: f.file, line: f.line }, suiteFiles: p.universe.length, rankOverheadMs: o.overheadMs, arms };
  } finally { fs.writeFileSync(abs, orig); }
}

/** Means per order, per half of the timeline (stability), and calibration of the combined score against what really failed. */
export function summarizeRanking(faults, files) {
  const names = Object.keys(faults[0]?.arms ?? {}); const half = Math.ceil(faults.length / 2);
  const of = (list, n, k) => mean(list.map((f) => f.arms[n][k]?.ms).filter((x) => x != null));
  const arms = Object.fromEntries(names.map((n) => [n, { firstFailureMs: of(faults, n, 'firstFailure'), actionableMs: of(faults, n, 'actionable'), firstFailurePosition: mean(faults.map((f) => f.arms[n].firstFailure.position)), positionEarly: mean(faults.slice(0, half).map((f) => f.arms[n].firstFailure.position)), positionLate: mean(faults.slice(half).map((f) => f.arms[n].firstFailure.position)), cpuS: mean(faults.map((f) => f.arms[n].cpuS)), peakTreeRssMb: Math.max(...faults.map((f) => f.arms[n].peakTreeRssMb)), estimatedAllFailuresShare: mean(faults.map((f) => f.arms[n].positionOfLastFailing / files)) }]));
  const pts = faults.flatMap((f) => Object.entries(f.scores).map(([u, s]) => ({ s, y: f.failing.includes(u) ? 1 : 0 })));
  const bins = [[0, 0.001], [0.001, 0.15], [0.15, 0.25], [0.25, 0.5], [0.5, 1.01]].map(([a, b]) => { const l = pts.filter((x) => x.s >= a && x.s < b); return { from: a, to: b, n: l.length, meanScore: mean(l.map((x) => x.s)), observedFailureRate: mean(l.map((x) => x.y)) }; });
  const rate = pts.reduce((a, x) => a + x.y, 0) / (pts.length || 1);
  return { arms, calibration: { points: pts.length, brier: r2(pts.reduce((a, x) => a + (x.s - x.y) ** 2, 0) / (pts.length || 1)), brierOfBaseRate: r2(rate * (1 - rate)), bins }, rankOverheadMs: mean(faults.map((f) => f.rankOverheadMs)), combinedBeatsDependencyMs: arms.combined ? r2(arms.dependency.firstFailureMs - arms.combined.firstFailureMs) : null };
}

function firstRegressionMs(r, dir) {
  if (!r.json?.runId) return null; const runDir = path.join('.ukit/storage/test-batches/runs', r.json.runId);
  const rows = fs.readdirSync(path.resolve(dir, runDir)).filter((d) => /^batch-/.test(d)).map((d) => path.join(path.resolve(dir, runDir), d)).filter((d) => fs.existsSync(path.join(d, 'report.json')));
  const bad = rows.filter((d) => { try { return JSON.parse(fs.readFileSync(path.join(d, 'report.json'), 'utf8')).success === false; } catch { return true; } }).map((d) => fs.statSync(path.join(d, 'report.json')).mtimeMs);
  return bad.length ? Math.round(Math.min(...bad) - r.startedAt) : null;
}

export async function schedulingBench(p, { log = () => {}, workers = 4, rounds = 1 } = {}) {
  const attempts = path.join(p.dir, '.ukit', 'attempts.log'); fs.mkdirSync(path.dirname(attempts), { recursive: true });
  fs.writeFileSync(path.join(p.dir, 'tests/settles.test.js'), `import fs from 'node:fs';\nimport { expect, it } from 'vitest';\nlet n = 0;\nit('settles on the second attempt', { retry: 2 }, () => { n += 1; fs.appendFileSync(${JSON.stringify(attempts)}, 'x'); expect(n).toBeGreaterThan(1); });\n`);
  // a green baseline gives the scheduler real durations; then one regression that a few files detect
  const cold = await p.cli(['run', '--batch-files', '1']); const hist = path.join(p.dir, '.ukit/storage/test-batches/history.json'); const saved = fs.readFileSync(hist, 'utf8');
  let fault = null;
  for (const f of p.faults(24).reverse()) { const abs = path.join(p.dir, f.file); const orig = fs.readFileSync(abs, 'utf8'); fs.writeFileSync(abs, f.text); const x = failingFiles((await p.cli(['run'])).json); if (x.length && x.length <= p.universe.length / 4) { fault = { ...f, abs, orig, failing: x }; break; } fs.writeFileSync(abs, orig); }
  if (!fault) throw new Error('no localized fault found');
  const depth = reverseDepths({ items: p.items }, [fault.file]); const near = p.universe.filter((u) => depth.has(u));
  const W = String(workers); const B = ['--batch-files', '8'];
  const arms = [
    ['sequential', () => p.cli(['run', ...B]), false], ['naiveParallel', null, false], ['fixedWorkers', () => p.cli(['run', ...B, '--workers', W]), false],
    ['resourceAware', () => p.cli(['run', ...B], { UKIT_UVE_RESOURCE_COORDINATOR: '1' }), false], ['fixtureAffinity', () => p.cli(['run', ...B, '--workers', W, '--fixture-affinity']), false],
    ['historicalDuration', () => p.cli(['run', ...B, '--workers', W]), true], ['predictivePriority', () => p.cli(['run', ...B, '--workers', W, '--focus', near.join(',')]), true],
  ];
  const all = [];
  const record = (r, dir) => { const j = r.json; return { ...r.cost, verdict: j?.verdict ?? (r.status === 0 ? 'PASS' : 'FAIL'), failing: j ? failingFiles(j) : null, workers: j?.workers ?? null, workerLease: j?.workerLease ?? null, retries: j ? (j.flaky ?? []).length : null, workerCrashes: j ? (j.batchDetail ?? []).filter((b) => !b.complete).length : null, batches: j?.batchDetail?.length ?? 1, timeToFirstRegressionMs: j ? firstRegressionMs(r, dir) : null }; };
  try {
    for (let round = 1; round <= rounds; round += 1) {
    const out = {};
    for (const [name, run, warm] of round % 2 ? arms : [...arms].reverse()) {
      fs.rmSync(attempts, { force: true }); const loadBefore = r2(os.loadavg()[0]);
      if (warm) fs.writeFileSync(hist, saved); else fs.rmSync(hist, { force: true });
      if (run) out[name] = record(await run(), p.dir);
      else { const rep = path.join(p.dir, '.ukit', 'naive.json'); const r = await observe(p.dir, p.env, [VITEST, 'run', '--reporter=json', `--outputFile=${rep}`]); const j = JSON.parse(fs.readFileSync(rep, 'utf8')); out[name] = { ...record(r, p.dir), workers: `framework default (${os.cpus().length} cores)`, retries: 0, workerCrashes: 0, failing: j.testResults.filter((x) => x.status === 'failed').map((x) => path.relative(fs.realpathSync(p.dir), x.name).replace(/\\/g, '/')).sort(), timeToFirstRegressionMs: r.cost.wallMs }; }
      Object.assign(out[name], { attemptsOfUnstableTest: fs.readFileSync(attempts, 'utf8').length, loadBefore });
      log(`${round} ${name} ${out[name].wallMs} ms, first regression ${out[name].timeToFirstRegressionMs} ms, rss ${out[name].peakTreeRssMb} MB`);
    }
    // two sessions at once: uncoordinated fixed workers against the shared machine budget
    const pair = async (args, extra) => { const [a, b] = await Promise.all([p.cli(args, extra), new Promise((r) => setTimeout(r, 1500)).then(() => p.cli(args, extra))]); return { wallMs: Math.max(a.cost.wallMs, b.cost.wallMs), peakTreeRssMb: a.cost.peakTreeRssMb + b.cost.peakTreeRssMb, runs: [record(a, p.dir), record(b, p.dir)] }; };
    out.twoSessions = { fixedWorkers: await pair(['run', ...B, '--workers', String(os.cpus().length)], {}), resourceAware: await pair(['run', ...B], { UKIT_UVE_RESOURCE_COORDINATOR: '1' }) }; all.push(out);
    }
  } finally { fs.writeFileSync(fault.abs, fault.orig); }
  return { suiteFiles: p.universe.length, coldBaselineMs: cold.cost.wallMs, fault: { file: fault.file, line: fault.line, failing: fault.failing }, arms: all[0], rounds: all };
}

async function main() {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-order-'))); const log = (m) => process.stderr.write(`${m}\n`);
  const outFile = path.resolve(arg('--out', path.join(tmp, 'out.json')));
  const load = () => os.loadavg().map((x) => Math.round(x * 10) / 10);
  const out = { schema: 1, date: new Date().toISOString().slice(0, 10), commit: spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 60_000, cwd: ROOT, encoding: 'utf8' }).stdout.trim(), command: `node scripts/bench/uve-order-arms.mjs ${process.argv.slice(2).filter((a, i, l) => a !== '--out' && l[i - 1] !== '--out').join(' ')}`, node: process.version, platform: `${process.platform}-${process.arch}`, cores: os.cpus().length, ramGB: Math.round(os.totalmem() / 2 ** 30), note: 'shared machine', loadAvgStart: load() };
  try {
    const p = await prepare(path.join(tmp, 'p'), Number(arg('--cases', '1200')));
    if (process.argv.includes('--totals-only')) { out.totals = await totalsBench(p, { log }); return; }
    if (!process.argv.includes('--rank-only')) { out.scheduling = await schedulingBench(p, { log, rounds: Number(arg('--rounds', '1')) }); fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`); }
    if (!process.argv.includes('--arms-only')) out.ranking = await rankingBench(p, { limit: Number(arg('--faults', '12')), maxShare: Number(arg('--max-share', '1')), log });
    out.loadAvgEnd = load(); fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`);
  } finally { if (out.totals) { out.loadAvgEnd = load(); fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`); } fs.rmSync(tmp, { recursive: true, force: true }); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
