#!/usr/bin/env node
// V5-04 A24 + 1/4/8 worker comparison. Repo-only bench (not shipped).
// Drives the REAL scheduler template_project/.claude/ukit/index/test-batches.mjs against a disposable vitest fixture.
// Measures in-batch TEST-EXECUTION workers (`--workers N`), not concurrent AI subagents.
//   node scripts/bench/v5-a24-workers.mjs [--repeats 3] [--out <json>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const runner = path.join(repo, 'template_project/.claude/ukit/index/test-batches.mjs');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const repeats = Number(opt('--repeats', 3));
const outFile = path.resolve(opt('--out', path.join(repo, 'docs/release/uve-evidence/v5-a24-workers-2026-12-09.json')));

const swap = () => {
  if (process.platform !== 'darwin') return null;
  const r = spawnSync('sysctl', ['vm.swapusage'], { encoding: 'utf8', timeout: 10000 });
  return (r.stdout || '').trim() || null;
};
const sh = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 600000 });

// ---- fixture
const FILES = 24, HEAVY = [3, 9, 15, 21]; // heavy file numbers; heavy MB alternate 150/300
function buildFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a24-'));
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'a24-fixture', private: true, type: 'module', scripts: { test: 'vitest run' } }, null, 2));
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n.ukit\n.cache\nruns\n');
  fs.symlinkSync(path.join(repo, 'node_modules'), path.join(dir, 'node_modules'));
  const expect = { files: FILES, cases: 0, skipped: 1, failingToggle: 'tests/fail-toggle.json' };
  for (let n = 1; n <= FILES; n += 1) {
    const name = `t${String(n).padStart(2, '0')}.test.js`;
    const heavy = HEAVY.includes(n);
    const mb = heavy ? (HEAVY.indexOf(n) % 2 ? 300 : 150) : 0;
    let body = `import { it, expect } from 'vitest';\n`;
    if (n === 1) body += `import fs from 'node:fs';\nconst failOn = () => JSON.parse(fs.readFileSync(new URL('./fail-toggle.json', import.meta.url), 'utf8')).fail;\n`;
    body += `const spin = (ms) => { const e = Date.now() + ms; let x = 0; while (Date.now() < e) x += Math.sqrt(x + 1); return x; };\n`;
    body += `it('a${n}', () => { expect(spin(250)).toBeGreaterThan(0); });\n`; expect.cases += 1;
    body += `it('b${n}', () => { expect([1, 2, 3].map((v) => v * 2)).toEqual([2, 4, 6]); });\n`; expect.cases += 1;
    if (heavy) {
      body += `it('mem${mb}-${n}', async () => { const b = Buffer.alloc(${mb} * 1024 * 1024, 1); let s = 0; for (let i = 0; i < b.length; i += 4096) s += b[i]; await new Promise((r) => setTimeout(r, 1500)); expect(s).toBeGreaterThan(0); });\n`; expect.cases += 1;
    }
    if (n === 5) { body += `it.skip('skipped-5', () => { expect(1).toBe(2); });\n`; expect.cases += 1; }
    if (n === 1) { body += `it('controlled-real-failure', () => { expect(failOn()).toBe(false); });\n`; expect.cases += 1; }
    fs.writeFileSync(path.join(dir, 'tests', name), body);
  }
  setToggle(dir, false);
  sh('git', ['init', '-q'], dir);
  sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=bench', 'add', '-A'], dir);
  sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=bench', 'commit', '-qm', 'fixture'], dir);
  return { dir, expect };
}
const setToggle = (dir, fail) => fs.writeFileSync(path.join(dir, 'tests/fail-toggle.json'), JSON.stringify({ fail }));

// ---- runs
function runOnce(fix, { workers, label, killAfterBatchDirs = null, killMode = null }) {
  const outDir = path.join(fix.dir, 'runs', label);
  const args = [runner, 'run', '--framework', 'vitest', '--workers', String(workers), '--root', fix.dir, '--out', outDir, '--json'];
  const swapBefore = swap();
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: fix.dir, env: { ...process.env, UKIT_UVE_SLOTS: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', killed = null;
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    let poll = null;
    if (killMode) {
      poll = setInterval(() => {
        const dirs = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((n) => n.startsWith('batch-')) : [];
        if (dirs.length < killAfterBatchDirs || killed) return;
        if (killMode === 'runner') { killed = 'SIGKILL test-batches runner'; child.kill('SIGKILL'); }
        else {
          const ps = sh('ps', ['-axo', 'pid=,command=']).stdout.split('\n').filter((l) => l.includes('vitest') && l.includes(fix.dir) && !l.includes('v5-a24'));
          const pids = ps.map((l) => Number(l.trim().split(/\s+/)[0])).filter((p) => p && p !== process.pid && p !== child.pid);
          if (!pids.length) return;
          for (const p of pids) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
          killed = `SIGKILL vitest process(es) ${pids.join(',')}`;
        }
      }, 100);
    }
    child.on('close', (code, sig) => {
      if (poll) clearInterval(poll);
      const wallMs = Date.now() - t0;
      let result = null;
      try { result = JSON.parse(stdout); } catch { /* none */ }
      const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8')); } catch { return null; } };
      const summary = rd('summary.json'), manifest = rd('manifest.json');
      const batchDirs = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((n) => n.startsWith('batch-')).sort() : [];
      resolve({
        label, workers, wallMs, exitCode: code, signal: sig, killed,
        verdict: result?.verdict ?? summary?.verdict ?? null,
        counts: result?.counts ?? summary?.counts ?? null,
        failedIds: result?.failedIds ?? summary?.failedIds ?? null,
        problems: summary?.problems ?? result?.problems ?? null,
        summaryJsonPresent: Boolean(summary), manifestPresent: Boolean(manifest), batchDirsOnDisk: batchDirs,
        manifestBatches: manifest?.batches?.map((b) => ({ index: b.index, files: b.files.length, cases: b.cases })) ?? null,
        batchOrderFiles: manifest?.batches?.map((b) => b.files) ?? null,
        batchDetail: summary?.batchDetail ?? null,
        peakMbMax: summary?.batchDetail ? Math.max(0, ...summary.batchDetail.map((b) => b.peakMb ?? 0)) : null,
        peakSource: summary?.batchDetail?.[0]?.peakSource ?? null,
        swapBefore, swapAfter: swap(), stderrTail: stderr.split('\n').filter(Boolean).slice(-6),
      });
    });
  });
}

const fix = buildFixture();
const host = { cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, totalMemMb: Math.round(os.totalmem() / 1048576), freeMemMbAtStart: Math.round(os.freemem() / 1048576), node: process.version, os: `${os.type()} ${os.release()} ${os.arch()}`, loadavgAtStart: os.loadavg() };
const runs = [];
const log = (r) => console.error(`[a24] ${r.label}: wall ${(r.wallMs / 1000).toFixed(1)}s exit ${r.exitCode} ${r.verdict} peak ${r.peakMbMax} MB counts ${JSON.stringify(r.counts)}`);

for (const w of [1, 4, 8]) {
  setToggle(fix.dir, true);
  const f = await runOnce(fix, { workers: w, label: `w${w}-fail` }); f.variant = 'failing'; runs.push(f); log(f);
  setToggle(fix.dir, false);
  for (let i = 1; i <= repeats; i += 1) { const p = await runOnce(fix, { workers: w, label: `w${w}-pass-r${i}` }); p.variant = 'passing'; p.repeat = i; runs.push(p); log(p); }
}

// ---- interruption seams (toggle off, workers 1 so batches are strictly sequential)
setToggle(fix.dir, false);
const interrupt = [];
for (const mode of ['runner', 'vitest']) {
  const r = await runOnce(fix, { workers: 1, label: `interrupt-${mode}`, killAfterBatchDirs: 2, killMode: mode });
  r.variant = `interrupt-${mode}`; interrupt.push(r); log(r);
}
// Recovery demonstration: a plain rerun is the only supported path (no resume flag exists in parseArgs); run it to show full rerun passes.
const rerun = await runOnce(fix, { workers: 1, label: 'rerun-after-interrupt' }); rerun.variant = 'rerun'; log(rerun);

// ---- aggregate
const exp = fix.expect;
const check = (r) => {
  const c = r.counts || {};
  return { executed: c.executed ?? c.total ?? null, passed: c.passed ?? null, failed: c.failed ?? null, skipped: c.skipped ?? null };
};
const failing = runs.filter((r) => r.variant === 'failing');
const passing = runs.filter((r) => r.variant === 'passing');
const byW = {};
for (const w of [1, 4, 8]) {
  const p = passing.filter((r) => r.workers === w);
  const walls = p.map((r) => r.wallMs).sort((a, b) => a - b);
  byW[w] = { passingWallMs: walls, medianWallMs: walls[Math.floor(walls.length / 2)], peakMbMax: Math.max(...p.map((r) => r.peakMbMax ?? 0)), allPass: p.every((r) => r.verdict === 'PASS' && r.exitCode === 0), failingVerdict: failing.find((r) => r.workers === w)?.verdict, failingExit: failing.find((r) => r.workers === w)?.exitCode, failingFailedIds: failing.find((r) => r.workers === w)?.failedIds };
}
const out = {
  generatedAt: new Date().toISOString(), bench: 'scripts/bench/v5-a24-workers.mjs', requirement: 'V5-04 A24 (341-360) + 1/4/8 worker comparison (366-367)',
  runner: 'template_project/.claude/ukit/index/test-batches.mjs', runnerFlags: '--framework vitest --workers N --root <fixture> --out <dir> --json; UKIT_UVE_SLOTS=0',
  host, fixture: { dir: fix.dir, description: `${FILES} vitest files; heavy files ${HEAVY.join(',')} alloc 150/300 MB for ~1.5 s; 1 it.skip (t05); 1 controlled real failing case (t01 'controlled-real-failure', toggled via tests/fail-toggle.json); node_modules symlinked from repo; git init + commit`, expected: exp },
  expectedPassingCounts: { files: exp.files, cases: exp.cases, skipped: exp.skipped, passed: exp.cases - exp.skipped, failed: 0 },
  expectedFailingCounts: { failed: 1 },
  runs, interruption: { runs: interrupt, rerun }, summaryByWorkers: byW,
  countsObserved: runs.map((r) => ({ label: r.label, ...check(r) })),
  findings: [], notCovered: [
    'Measures in-batch test-execution workers of the batch scheduler, not concurrent AI subagents or agent lanes.',
    'Single host, single fixture (24 small vitest files); results do not generalize to other machines or real suites.',
    'Peak RSS is the scheduler-reported per-batch peak (peakMb), not whole-machine peak; swap is sampled only before/after each run.',
    'Only vitest adapter exercised; jest/pytest/node adapters not covered.',
    'Wall times were taken on a possibly loaded shared host; 3 repeats give no statistical significance.',
  ],
};
const j = (x) => JSON.stringify(x);
out.findings.push(`Failing case failed the aggregate at every worker count: ${j(Object.fromEntries(Object.entries(byW).map(([w, v]) => [w, [v.failingVerdict, v.failingExit]])))}`);
out.findings.push(`Passing runs all PASS/exit 0: ${j(Object.fromEntries(Object.entries(byW).map(([w, v]) => [w, v.allPass])))}; median wall ms ${j(Object.fromEntries(Object.entries(byW).map(([w, v]) => [w, v.medianWallMs])))}; max reported batch peak MB ${j(Object.fromEntries(Object.entries(byW).map(([w, v]) => [w, v.peakMbMax])))}`);
for (const r of interrupt) out.findings.push(`Interruption (${r.killed ?? 'kill NOT triggered'}): exit ${r.exitCode}/signal ${r.signal}, verdict ${r.verdict}, summary.json present=${r.summaryJsonPresent}, batch dirs on disk=${r.batchDirsOnDisk.length}/${r.manifestBatches?.length ?? '?'} -> ${r.exitCode === 0 ? 'UNEXPECTED PASS' : 'not PASS'}`);
out.findings.push('Resume/rerun-only-missing: parseArgs has no resume flag; the runner does not resume. Recovery = full rerun (see interruption.rerun).');
out.findings.push(`Rerun after interruption: verdict ${rerun.verdict}, exit ${rerun.exitCode}.`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${outFile}; fixture left at ${fix.dir}`);
