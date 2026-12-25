// @test-size medium
// V5-15 resource and compute boundaries (wave 9): the allowed route or exact capacity wait is observable, a blocked
// heavy run never reads green, manual CI keeps its real permission boundary (no push, one dispatch, standard runners),
// concurrent access goes through the existing dispatch lock, and a moved branch or pending run id is handed off exactly.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { budgetGuard, DEFAULTS, runCheck, parseArgs, readState, renderReport } from '../../template_project/.claude/ukit/index/ci-check.mjs';
import { decideSlots, acquireLease } from '../../template_project/.claude/ukit/index/uve-resources.mjs';
import { waitForMemory, aggregate, EXIT } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WORKFLOW = fs.readFileSync(path.join(root, '.github/workflows/cross-platform-ci.yml'), 'utf8');
const SHA = 'a'.repeat(40);
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = (p) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };

function fakeDeps({ remoteSha = SHA, runs = [], dispatchedRun = null } = {}) {
  const calls = [];
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  let dispatched = false;
  const deps = {
    now: () => Date.now(),
    sleep: async () => {},
    git(args) {
      calls.push(['git', ...args]);
      const j = args.join(' ');
      if (j === 'rev-parse --is-inside-work-tree') return ok('true');
      if (j === 'remote get-url origin') return ok('git@github.com:o/r.git');
      if (j.startsWith('rev-parse --verify refs/heads/')) return ok(SHA);
      if (j.startsWith('ls-remote')) return ok(remoteSha ? `${remoteSha}\trefs/heads/x\n` : '');
      if (args[0] === 'status' || args[0] === 'cat-file') return ok('');
      if (args[0] === 'ls-tree') return ok('.github/workflows/cross-platform-ci.yml');
      if (args[0] === 'show') return ok(WORKFLOW);
      return { code: 1, stdout: '', stderr: 'unhandled' };
    },
    gh(args) {
      calls.push(['gh', ...args]);
      if (args[0] === 'auth') return ok();
      if (args[0] === 'repo') return ok(JSON.stringify({ nameWithOwner: 'o/r', isPrivate: true, defaultBranchRef: { name: 'main' } }));
      if (args[0] === 'workflow' && args[1] === 'list') return ok(JSON.stringify([{ name: 'ci', path: '.github/workflows/cross-platform-ci.yml', state: 'active' }]));
      if (args[0] === 'workflow' && args[1] === 'run') { dispatched = true; return ok(); }
      if (args[0] === 'run' && args[1] === 'list') return ok(JSON.stringify(dispatched && dispatchedRun ? [dispatchedRun] : runs));
      return { code: 1, stdout: '', stderr: 'unhandled gh' };
    },
    run() { return ok(); },
  };
  return { deps, calls, dispatches: () => calls.filter((c) => c[0] === 'gh' && c[1] === 'workflow' && c[2] === 'run') };
}
const run = (f, argv, dir = tmp('w91-ci-')) => runCheck({ root: dir, args: parseArgs(argv), deps: f.deps });

describe('V5-15 allowed route or exact capacity wait for test workers', () => {
  // V5-15 #322 #323
  it('a workload competing with another holder gets the fair-share route and the reason names the competitor', () => {
    const d = decideSlots({ requested: 8, budget: 8, held: 6, holders: 1 });
    expect(d).toEqual({ slots: 2, reason: 'fair share 4 of 8, 6 held by 1' });
  });

  // V5-15 #323 #334
  it('a low-memory host is an exact bounded capacity wait that reports waited time and free memory, not a silent pass', async () => {
    let t = 0;
    const sleeps = [];
    const r = await waitForMemory({ criticalFreeMb: 1000, maxWaitMs: 300, pollMs: 100, probe: () => 400, sleep: async (ms) => { sleeps.push(ms); t += ms; }, now: () => t });
    expect(r).toEqual({ ok: false, waitedMs: 300, freeMb: 400 });
    expect(sleeps).toEqual([100, 100, 100]);
  });

  // V5-15 #337 #137
  it('the wait is re-evaluated each poll: memory freed by another workload lets the run proceed', async () => {
    let t = 0; const free = [200, 300, 1500];
    const r = await waitForMemory({ criticalFreeMb: 1000, maxWaitMs: 10_000, pollMs: 50, probe: () => free.shift(), sleep: async (ms) => { t += ms; }, now: () => t });
    expect(r).toEqual({ ok: true, waitedMs: 100, freeMb: 1500 });
  });

  // V5-15 #334 #338
  it('a run deferred for capacity is INCOMPLETE with the exact deferral, never PASS, even when every run batch passed', () => {
    const inventory = { files: ['a.test.js', 'b.test.js'], ids: null };
    const batches = [{ index: 1, files: ['a.test.js'] }, { index: 2, files: ['b.test.js'] }];
    const done = [{ index: 1, files: ['a.test.js'], complete: true, results: [{ id: 'a > t', outcome: 'passed' }], fileErrors: [] }];
    const deferred = 'available memory 400 MB stayed below 1000 MB for 0 s before batch 2; remaining batches not started';
    const s = aggregate({ inventory, batches, batchResults: done, deferred });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.exitCode).toBe(EXIT.INCOMPLETE);
    expect(s.deferred).toBe(deferred);
    expect(s.batches.notRun).toEqual([2]);
  });

  // V5-15 #324
  it('an independent light run started while a heavy run holds the budget proceeds at once with the minimum instead of waiting', () => {
    const home = tmp('w91-lease-');
    const env = { HOME: home };
    const opts = { env, profile: { budget: 4, logicalCores: 8, availableMemMb: 64000 }, loadavg: () => [0, 0, 0], installHandlers: false };
    const heavy = acquireLease({ ...opts, requested: 4, project: '/heavy' });
    const t0 = Date.now();
    const light = acquireLease({ ...opts, requested: 2, project: '/light' });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect([heavy.slots, light.slots]).toEqual([4, 1]);
    expect(light.reason).toBe('fair share 2 of 4, 4 held by 1');
    expect(JSON.parse(fs.readFileSync(light.file, 'utf8'))).toMatchObject({ project: '/light', host: os.hostname(), pid: process.pid });
    heavy.release(); light.release();
  });
});

describe('V5-15 manual CI permission boundary', () => {
  // V5-15 #325 #327
  it('a branch missing on origin blocks with the exact permission boundary and UKit never pushes or dispatches', async () => {
    const f = fakeDeps({ remoteSha: null });
    const r = await run(f, ['--explicit', '--ref', 'x']);
    expect(r.outcome).toBe('BLOCKED');
    expect(r.blockers).toContain('remote-branch: branch "x" does not exist on origin. UKit will NOT push; pushing needs your separate approval');
    expect(f.calls.some((c) => c[0] === 'git' && c[1] === 'push')).toBe(false);
    expect(f.dispatches()).toHaveLength(0);
  });

  // V5-15 #124 #328
  it('external self-hosted runners stay outside authorized compute: the guard refuses a non-standard runner', () => {
    const wf = WORKFLOW.replace('runs-on: ${{ matrix.os }}', 'runs-on: self-hosted');
    const g = budgetGuard(wf, DEFAULTS);
    expect(g.ok).toBe(false);
    expect(g.failures.join('\n')).toContain('runner "self-hosted" is not a standard GitHub-hosted runner');
  });

  // V5-15 #133
  it('platform differences are kept: each OS family is billed by its own multiplier', () => {
    const g = budgetGuard(WORKFLOW, DEFAULTS);
    expect(g.estimate.perRunner).toEqual({ windows: 2 * 25 * 2, macos: 25 * 10, ubuntu: 2 * 25 });
    expect(g.estimate.worstCaseBilledMinutes).toBe(100 + 250 + 50);
  });

  // V5-15 #131 #328
  it('a workflow missing a platform at the ref is a precise prerequisite, not a dispatch of the wrong matrix', async () => {
    const f = fakeDeps();
    const orig = f.deps.git;
    f.deps.git = (args) => (args[0] === 'show' ? { code: 0, stdout: WORKFLOW.replace('macos-latest, ', ''), stderr: '' } : orig(args));
    const r = await run(f, ['--explicit', '--ref', 'x']);
    expect(r.outcome).toBe('BLOCKED');
    expect(r.blockers.join('\n')).toMatch(/real-matrix: workflow at the ref does not cover macos/);
    expect(f.dispatches()).toHaveLength(0);
  });
});

describe('V5-15 manual CI concurrency, provenance and hand-off', () => {
  // V5-15 #136
  it('a dispatch lock held by a live process blocks a concurrent invocation through the existing lock', async () => {
    const dir = tmp('w91-ci-');
    fs.mkdirSync(path.join(dir, '.ukit', 'storage', 'ci-check'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'ci-check', 'dispatch.lock'), JSON.stringify({ pid: process.pid, at: Date.now() }));
    const f = fakeDeps();
    const r = await run(f, ['--explicit', '--ref', 'x'], dir);
    expect(r).toMatchObject({ ok: false, outcome: 'BLOCKED' });
    expect(r.blockers).toContain('another /ukit:ci-check invocation holds the dispatch lock');
    expect(f.dispatches()).toHaveLength(0);
  });

  // V5-15 #130 #329 #128
  it('the invocation record keeps workflow, ref, sha, repo and the observed run for provenance', async () => {
    const dir = tmp('w91-ci-');
    const f = fakeDeps({ dispatchedRun: { databaseId: 77, headSha: SHA, createdAt: new Date().toISOString(), status: 'queued', url: 'https://gh/run/77' } });
    const r = await run(f, ['--explicit', '--ref', 'x'], dir);
    expect(r).toMatchObject({ outcome: 'DISPATCHED', runId: 77 });
    const rec = readState(dir).invocations[0];
    expect(rec).toMatchObject({ workflow: 'cross-platform-ci.yml', ref: 'x', sha: SHA, repo: 'o/r', status: 'dispatched', runId: 77, url: 'https://gh/run/77', runSha: SHA });
  });

  // V5-15 #138
  it('a run that tests another commit than the validated one is flagged with both shas', async () => {
    const f = fakeDeps({ dispatchedRun: { databaseId: 78, headSha: 'b'.repeat(40), createdAt: new Date().toISOString(), status: 'queued', url: 'u' } });
    const r = await run(f, ['--explicit', '--ref', 'x']);
    expect(r.warnings).toContain('run 78 tests bbbbbbbb, not the validated aaaaaaaa (branch moved during dispatch)');
  });

  it('an older run of the branch that the snapshot did not list is never taken for the new run', async () => {
    const f = fakeDeps({
      runs: [{ databaseId: 90, status: 'completed', conclusion: 'success', headSha: 'd'.repeat(40), headBranch: 'other', url: 'u' }],
      dispatchedRun: { databaseId: 40, headSha: 'b'.repeat(40), createdAt: '2026-01-01T00:00:00Z', status: 'completed', url: 'old' },
    });
    const dir = tmp('w91-ci-');
    const r = await run(f, ['--explicit', '--ref', 'x'], dir);
    expect(r).toMatchObject({ ok: true, outcome: 'DISPATCHED_RUN_ID_PENDING', runId: null });
    expect(readState(dir).invocations[0].runId).toBeNull();
  });

  // V5-15 #335
  it('a completed run on the same commit is not silently repeated, while a corrected commit is eligible again', async () => {
    const done = [{ databaseId: 5, status: 'completed', conclusion: 'failure', headSha: SHA, headBranch: 'x', url: 'u' }];
    const same = await run(fakeDeps({ runs: done }), ['--dry-run', '--ref', 'x']);
    expect(same.blockers).toContain(`duplicate-run: run 5 already completed (failure) for ${SHA.slice(0, 8)}; pass --allow-same-sha to run again`);
    const fixed = await run(fakeDeps({ runs: done, remoteSha: 'c'.repeat(40) }), ['--dry-run', '--ref', 'x']);
    expect(fixed.blockers.filter((b) => b.startsWith('duplicate-run'))).toEqual([]);
  });

  // V5-15 #139 #339
  it('a dispatch whose run id is not yet visible hands off the exact next command and promises no second dispatch', async () => {
    const f = fakeDeps();
    const r = await run(f, ['--explicit', '--ref', 'x']);
    expect(r.outcome).toBe('DISPATCHED_RUN_ID_PENDING');
    expect(f.dispatches()).toHaveLength(1);
    expect(renderReport(r)).toContain('dispatched; run id not yet visible. Use `/ukit:ci-check status` (it will NOT dispatch again).');
  });

  // V5-15 #140 #134
  it('the installed command entry point is the one owner of dispatch and names the orchestrator it calls', () => {
    const cmd = fs.readFileSync(path.join(root, 'template_project/.claude/commands/ukit/ci-check.md'), 'utf8');
    expect(cmd).toContain('node .claude/ukit/index/ci-check.mjs');
    const src = fs.readFileSync(path.join(root, 'template_project/.claude/ukit/index/ci-check.mjs'), 'utf8');
    expect(src.match(/deps\.gh\(\['workflow', 'run'/g)).toHaveLength(1);
  });
});
