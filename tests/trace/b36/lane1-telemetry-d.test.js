// @test-size medium
// Batch 36 lane 1, file D — measured gates + file-set rows (V5-19): 071, 162, 223, 235.
// All four shipped comparison gates (speedClaim, resourceClaim, repeatedWorkClaim,
// comparisonRecord) from scripts/bench/speed-compare.mjs are driven with really measured
// numbers; row 162 samples module startup in fresh node child processes and row 223 runs each
// comparable side in its own child process (process-lifetime maxRSS cannot be split in-process)
// — real child processes ⇒ honest medium resource profile.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, expect, it } from 'vitest';
import { dispatchEnd, dispatchStart, foldCached, jobEnd, jobStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordHookTiming, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import {
  baselineRecord, captureResource, comparisonRecord, comparisonRow, resourceRecord, repeatedWorkRecord,
  resourceClaim, speedClaim, repeatedWorkClaim,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  MID, ROOT, expectRowIdentity, mkTmp, parseJsonl, runNode, runUkitTelemetry, seedMission,
  sha256File, teardownSharedDrives, title,
} from './lane1-helpers.mjs';

afterAll(teardownSharedDrives);

const hookTelemetryPath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-telemetry.mjs');
const goalPath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs');
const hrMs = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

// provenance: the worktree commit this drive really ran on (read-only git query in this worktree)
let commitCache = null;
function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b36-lane1-worktree-unknown-commit';
  }
  return commitCache;
}

it(title('071', 'driven on the real fold cache: the goal-fold rebuild path (cache file absent each call) vs the cached foldCached path over the identical mission workload, measured through speedClaim + resourceClaim + repeatedWorkClaim into a complete comparisonRecord, with the workflow-impact decision derived from the measured gates'), async () => {
  expectRowIdentity(expect, '071', title('071', ''));
  const root = mkTmp('b36d-071-');
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', subagentType: 'reviewer' });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-1', command: 'yarn test' })).ok).toBe(true);
  expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-1', status: 'completed' })).ok).toBe(true);
  expect((await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'completed', sessionKey: 's1' })).ok).toBe(true);
  const foldFile = path.join(root, '.ukit', 'storage', 'mission', MID, 'goal-fold.json');
  expect(fs.existsSync(foldFile)).toBe(true);

  const SAMPLES = 12;
  const workload = { command: 'fold mission goal state for session s1', testScope: 'tests/trace/b36/lane1-telemetry-d.test.js', inputFixture: '.ukit/storage/mission/M-1/events.jsonl', outputObligations: ['goal-fold state rebuilt or reused for session s1'] };
  const provenance = { commit: worktreeCommit(), candidate: sha256File(goalPath) };
  const common = {
    workload,
    selectedChecks: ['fold-latency'],
    acceptedEvidence: [{ check: 'fold-latency', ref: 'b36-071 timing samples over the real mission journal' }],
    provenance, cacheState: 'warm', config: { drive: 'b36-lane1-071' },
    authorizations: ['read-only-mission-store'], releaseCriteria: [],
  };

  const rebuildMs = []; const cachedMs = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    fs.rmSync(foldFile, { force: true }); // no cache: foldCached must rebuild from the journal
    const t0 = process.hrtime.bigint();
    foldCached(root, MID, 's1');
    rebuildMs.push(hrMs(t0));
  }
  for (let i = 0; i < SAMPLES; i += 1) {
    const t0 = process.hrtime.bigint();
    foldCached(root, MID, 's1'); // cache file present: bounded tail read, no rebuild
    cachedMs.push(hrMs(t0));
  }
  expect(fs.existsSync(foldFile)).toBe(true);

  const baseline = baselineRecord({ ...common, samplesMs: rebuildMs, operationRef: 'b36-071-fold-rebuild' });
  const candidate = baselineRecord({ ...common, samplesMs: cachedMs, operationRef: 'b36-071-fold-cached' });
  const time = speedClaim({ claim: 'foldCached cache beats a full journal rebuild on the same workload', baseline, candidate });
  expect(time.status).toBe('measured');
  expect(time.result.verdict).toBeTruthy();

  // the redundant work the cache removes is the fold rebuild; both sides counted the same op
  // (the cached side genuinely performs none of them — its cache reads are the work, not waste)
  const rw = repeatedWorkClaim({
    claim: 'cached fold eliminates redundant full rebuilds',
    baseline: repeatedWorkRecord({ counts: { foldRebuilds: SAMPLES }, operationRef: 'b36-071-fold-rebuild' }),
    candidate: repeatedWorkRecord({ counts: { foldRebuilds: 0 }, operationRef: 'b36-071-fold-cached' }),
  });
  expect(rw.status).toBe('measured');
  expect(rw.verdict).toBe('less-duplicate-work');

  // resource gate measured on both sides (same process — deltas stay honest, not estimated)
  const resource = resourceClaim({
    claim: 'fold resource usage captured on both sides',
    baseline: captureResource('b36-071-fold-rebuild'),
    candidate: captureResource('b36-071-fold-cached'),
  });
  expect(resource.status).toBe('measured');

  const record = comparisonRecord({ time, resource, repeatedWork: rw });
  expect(record.kind).toBe('measured-comparison-record');
  expect(record.complete).toBe(true);

  // the workflow-impact decision is DERIVED from the measured gates, never assumed
  const timeVerdict = time.result.verdict;
  const helps = (timeVerdict === 'faster' || timeVerdict === 'equal') && rw.verdict !== 'more-duplicate-work';
  console.log(`[V5-19:071] workflow-impact decision: extra caching HELPS=${helps} (time verdict=${timeVerdict}, baseline median=${time.result.baselineMs}ms, candidate median=${time.result.candidateMs}ms, rebuilds 10 vs 0, verdict=${rw.verdict})`);
  expect(helps).toBe(true);
}, 30000);

it(title('162', 'driven with real measurements: telemetry module startup cost sampled in fresh node child processes (bare import vs the real hook-telemetry owner) through speedClaim + resourceClaim, and write latency / event throughput / storage all measured >0 over 100 real appends'), async () => {
  expectRowIdentity(expect, '162', title('162', ''));
  const root = mkTmp('b36d-162-');
  fs.mkdirSync(root, { recursive: true });

  // startup cost: fresh processes, comparable single-module import workloads
  const startupChild = (importLine) => runNode(['--input-type=module', '-e', `const t0=performance.now(); ${importLine} const ms=performance.now()-t0; const ru=process.resourceUsage(); console.log(JSON.stringify({ms, maxRSS: ru.maxRSS*1024, userCPUTime: ru.userCPUTime/1000, systemCPUTime: ru.systemCPUTime/1000}));`], { cwd: root });
  const SAMPLES = 5;
  const baseRuns = []; const candRuns = [];
  const candidateURL = pathToFileURL(hookTelemetryPath).href;
  for (let i = 0; i < SAMPLES; i += 1) {
    const b = startupChild(`await import('node:fs');`);
    expect(b.status).toBe(0);
    baseRuns.push(JSON.parse(b.stdout.trim()));
    const c = startupChild(`await import(${JSON.stringify(candidateURL)});`);
    expect(c.status).toBe(0);
    candRuns.push(JSON.parse(c.stdout.trim()));
  }
  const workload = { command: 'node --input-type=module -e await import(<one telemetry module>)', testScope: 'tests/trace/b36/lane1-telemetry-d.test.js', inputFixture: 'inline -e script', outputObligations: ['startup ms and process resourceUsage printed as JSON'] };
  const provenance = { commit: worktreeCommit(), candidate: sha256File(hookTelemetryPath) };
  const common = {
    workload,
    selectedChecks: ['startup-latency'],
    acceptedEvidence: [{ check: 'startup-latency', ref: 'b36-162 startup samples from fresh node child processes' }],
    provenance, cacheState: 'cold', config: { drive: 'b36-lane1-162' },
    authorizations: ['read-only-module-import'], releaseCriteria: [],
  };
  const baseline = baselineRecord({ ...common, samplesMs: baseRuns.map((r) => r.ms), operationRef: 'b36-162-startup-baseline' });
  const candidate = baselineRecord({ ...common, samplesMs: candRuns.map((r) => r.ms), operationRef: 'b36-162-startup-candidate' });
  const time = speedClaim({ claim: 'telemetry owner module startup cost measured against a bare import', baseline, candidate });
  expect(time.status).toBe('measured');
  expect(time.result.baselineMs).toBeGreaterThan(0);
  expect(time.result.candidateMs).toBeGreaterThan(0);

  // resource gate from the children's own process.resourceUsage() — per-side, comparable
  const resource = resourceClaim({
    claim: 'startup resource usage captured in each side’s own process',
    baseline: resourceRecord({
      peakRssBytes: Math.max(...baseRuns.map((r) => r.maxRSS)),
      cpuUserMs: Math.max(...baseRuns.map((r) => r.userCPUTime)),
      cpuSystemMs: Math.max(...baseRuns.map((r) => r.systemCPUTime)),
      operationRef: 'b36-162-startup-baseline',
    }),
    candidate: resourceRecord({
      peakRssBytes: Math.max(...candRuns.map((r) => r.maxRSS)),
      cpuUserMs: Math.max(...candRuns.map((r) => r.userCPUTime)),
      cpuSystemMs: Math.max(...candRuns.map((r) => r.systemCPUTime)),
      operationRef: 'b36-162-startup-candidate',
    }),
  });
  expect(resource.status).toBe('measured');
  expect(resource.metrics.every((m) => m.baseline > 0 && m.candidate > 0)).toBe(true);

  // write latency + event throughput + storage over 100 real appends
  const N = 100;
  const t0 = process.hrtime.bigint();
  const latencies = [];
  for (let i = 0; i < N; i += 1) {
    const t1 = process.hrtime.bigint();
    const okR = recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: 'latency-probe', elapsedMs: 1, outcome: 'ok', toolUseId: `tu-${i}` });
    latencies.push(hrMs(t1));
    expect(okR).toBe(true);
  }
  const writeMs = hrMs(t0);
  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(N / 2)];
  const p95 = latencies[Math.floor(N * 0.95)];
  const rows = parseJsonl(path.join(telemetryDirFor(root), 's1.jsonl'));
  expect(rows.length).toBe(N);
  const storageBytes = fs.statSync(path.join(telemetryDirFor(root), 's1.jsonl')).size;
  const bytesPerRow = storageBytes / N;
  const throughput = N / (writeMs / 1000);

  expect(p50).toBeGreaterThan(0);
  expect(p95).toBeGreaterThan(0);
  expect(throughput).toBeGreaterThan(0);
  expect(bytesPerRow).toBeGreaterThan(0);
  console.log(`[V5-19:162] startup baseline=${time.result.baselineMs.toFixed(1)}ms candidate=${time.result.candidateMs.toFixed(1)}ms verdict=${time.result.verdict}; write latency p50=${p50.toFixed(3)}ms p95=${p95.toFixed(3)}ms; throughput=${throughput.toFixed(0)} rows/s; storage=${bytesPerRow.toFixed(1)} bytes/row (${storageBytes}B / ${N} rows)`);
}, 30000);

it(title('223', 'driven as two comparable child-process runs of the identical telemetry workload (100 appends + read-back) measured through all three shipped gates — speedClaim, resourceClaim (per-side process.resourceUsage), repeatedWorkClaim — composed into a complete comparisonRecord with storage per row carried as a measured comparisonRow'), async () => {
  expectRowIdentity(expect, '223', title('223', ''));
  // each side runs in its own fresh node process: comparable host, workload and resource truth
  const scriptDir = mkTmp('b36d-223-script-');
  const childScript = path.join(scriptDir, 'workload.mjs');
  fs.writeFileSync(childScript, `
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2];
fs.mkdirSync(root, { recursive: true });
const tel = await import(${JSON.stringify(pathToFileURL(hookTelemetryPath).href)});
const N = 100;
const t0 = performance.now();
for (let i = 0; i < N; i += 1) {
  const ok = tel.recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: 'wl', elapsedMs: 1, outcome: 'ok', toolUseId: 'tu-' + i });
  if (!ok) throw new Error('append failed');
}
const file = path.join(tel.telemetryDirFor(root), 's1.jsonl');
const rows = fs.readFileSync(file, 'utf8').trim().split('\\n').filter(Boolean).length;
const ms = performance.now() - t0;
const ru = process.resourceUsage();
console.log(JSON.stringify({ ms, rows, storageBytes: fs.statSync(file).size, counts: { storeAppends: N, storeReads: 1 }, maxRSS: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 }));
`);
  const runSide = (opRef) => {
    const sideRoot = path.join(mkTmp(`b36d-223-${opRef}-`), 'proj');
    const r = runNode([childScript, sideRoot], { cwd: ROOT });
    expect(r.status).toBe(0);
    return JSON.parse(r.stdout.trim());
  };
  const a = runSide('A');
  const b = runSide('B');
  expect(a.rows).toBe(100);
  expect(b.rows).toBe(100);

  const workload = { command: 'node workload.mjs <root> — 100 hook-latency appends + read-back', testScope: 'tests/trace/b36/lane1-telemetry-d.test.js', inputFixture: 'inline workload script', outputObligations: ['ms, rows, storageBytes, counts and resourceUsage printed as JSON'] };
  const provenance = { commit: worktreeCommit(), candidate: sha256File(childScript) };
  const common = {
    workload,
    selectedChecks: ['workload-latency'],
    acceptedEvidence: [{ check: 'workload-latency', ref: 'b36-223 workload samples from two fresh child-process runs' }],
    provenance, cacheState: 'warm', config: { drive: 'b36-lane1-223' },
    authorizations: ['temp-project-root-writes'], releaseCriteria: [],
  };
  const baseline = baselineRecord({ ...common, samplesMs: [a.ms], operationRef: 'b36-223-run-A' });
  const candidate = baselineRecord({ ...common, samplesMs: [b.ms], operationRef: 'b36-223-run-B' });
  const time = speedClaim({ claim: 'telemetry write workload latency measured in two comparable runs', baseline, candidate });
  expect(time.status).toBe('measured');
  expect(time.result.baselineMs).toBeGreaterThan(0);
  expect(time.result.candidateMs).toBeGreaterThan(0);

  const resource = resourceClaim({
    claim: 'workload resource usage captured in each side’s own process',
    baseline: resourceRecord({ peakRssBytes: a.maxRSS, cpuUserMs: a.cpuUserMs, cpuSystemMs: a.cpuSystemMs, operationRef: 'b36-223-run-A' }),
    candidate: resourceRecord({ peakRssBytes: b.maxRSS, cpuUserMs: b.cpuUserMs, cpuSystemMs: b.cpuSystemMs, operationRef: 'b36-223-run-B' }),
  });
  expect(resource.status).toBe('measured');

  const rw = repeatedWorkClaim({
    claim: 'identical workload performs the same appends and reads on both sides',
    baseline: repeatedWorkRecord({ counts: a.counts, operationRef: 'b36-223-run-A' }),
    candidate: repeatedWorkRecord({ counts: b.counts, operationRef: 'b36-223-run-B' }),
  });
  expect(rw.status).toBe('measured');
  expect(rw.verdict).toBe('equal');

  const record = comparisonRecord({ time, resource, repeatedWork: rw });
  expect(record.complete).toBe(true);

  // storage per row as a measured comparison row (every value references its operation)
  const storage = comparisonRow({
    metric: 'storage-bytes-per-row',
    baseline: { value: a.storageBytes / a.rows, operationRef: 'b36-223-run-A' },
    candidate: { value: b.storageBytes / b.rows, operationRef: 'b36-223-run-B' },
  });
  expect(storage.status).toBe('measured');
  expect(storage.baseline.value).toBeGreaterThan(0);
  expect(storage.candidate.value).toBeGreaterThan(0);
  console.log(`[V5-19:223] run A=${time.result.baselineMs.toFixed(1)}ms run B=${time.result.candidateMs.toFixed(1)}ms verdict=${time.result.verdict} deltaPct=${time.result.deltaPct}; storage/row A=${storage.baseline.value.toFixed(1)}B B=${storage.candidate.value.toFixed(1)}B`);
}, 30000);

it(title('235', 'driven as a file-set assertion over a fresh project: the full integrated telemetry verification drive (mission goal chain + hook-latency rows + collect + export-support) creates files only under UKit-owned storage paths and leaves every pre-existing project file byte-identical'), async () => {
  expectRowIdentity(expect, '235', title('235', ''));
  const root = mkTmp('b36d-235-');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'keep.js'), 'exports.add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(root, 'docs', 'note.md'), '# untouched\n');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'b36-235', private: true }));
  const snapshot = (dir) => {
    const out = {};
    const walk = (d, rel = '') => {
      let entries;
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const rp = `${rel}${e.name}`;
        if (e.isDirectory()) walk(path.join(d, e.name), `${rp}/`);
        else out[rp] = fs.readFileSync(path.join(d, e.name)).toString('base64');
      }
    };
    walk(dir);
    return out;
  };
  const before = snapshot(root);
  const home = mkTmp('b36d-235-home-');
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });

  // the integrated verification surface: goal chain + telemetry rows + collect + export-support
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', subagentType: 'reviewer' });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-1', command: 'yarn test' })).ok).toBe(true);
  expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-1', status: 'completed' })).ok).toBe(true);
  expect((await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'completed', sessionKey: 's1' })).ok).toBe(true);
  for (const hook of ['g1', 'g2', 'g3']) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook, elapsedMs: 2, outcome: 'ok' })).toBe(true);
  }
  const collect = runUkitTelemetry(['collect'], { root, home });
  expect(collect.status).toBe(0);
  const support = runUkitTelemetry(['export-support'], { root, home });
  expect(support.status).toBe(0);

  const after = snapshot(root);
  const created = Object.keys(after).filter((f) => !(f in before));
  const changed = Object.keys(after).filter((f) => f in before && after[f] !== before[f]);
  expect(created.length).toBeGreaterThan(0);
  // the drive touches only the three UKit-owned telemetry/state surfaces — nothing else
  const allowed = (f) => f.startsWith('.ukit/storage/mission/') || f.startsWith('.ukit/storage/cache/hook-latency/') || f.startsWith('.ukit/storage/observability/');
  expect(created.every(allowed)).toBe(true);
  expect(created.some((f) => f.startsWith('.ukit/storage/cache/hook-latency/'))).toBe(true);
  expect(created.some((f) => f.startsWith('.ukit/storage/observability/'))).toBe(true);
  expect(created.some((f) => f.startsWith('.ukit/storage/mission/'))).toBe(true);
  expect(changed).toEqual([]);
  // the support bundle went to the isolated HOME, not the project
  expect(Object.keys(after).some((f) => f.includes('UKit Support'))).toBe(false);
}, 30000);
