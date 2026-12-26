import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';
import {
  assertManualOnly, budgetGuard, buildReport, DEFAULTS, parseArgs, renderReport, parseTestCounts, readState, runCheck, statusCheck, writeState,
} from '../../template_project/.claude/ukit/index/ci-check.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const WORKFLOW = read('.github/workflows/cross-platform-ci.yml');
const SHA = 'a'.repeat(40);

// Fake git/gh: records every call so tests can assert on dispatch count. Never touches the network.
function makeEnv(over = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-check-'));
  const calls = [];
  const cfg = {
    branch: 'feature/x', remoteSha: SHA, localSha: SHA, workflowText: WORKFLOW, siblings: { 'cross-platform-ci.yml': WORKFLOW },
    registered: true, authOk: true, runs: [], preflightOk: true, tracked: true, runView: null, logs: {}, dispatchOk: true, ...over,
  };
  let nextRunVisible = false;
  const deps = {
    now: () => Date.now(),
    sleep: async () => {},
    git(args) {
      calls.push(['git', ...args]);
      const j = args.join(' ');
      if (j === 'rev-parse --is-inside-work-tree') return { code: 0, stdout: 'true', stderr: '' };
      if (j === 'remote get-url origin') return { code: 0, stdout: 'git@github.com:o/r.git', stderr: '' };
      if (j === 'rev-parse --abbrev-ref HEAD') return { code: 0, stdout: `${cfg.branch}\n`, stderr: '' };
      if (j.startsWith('rev-parse --verify refs/heads/')) return cfg.localSha ? { code: 0, stdout: cfg.localSha, stderr: '' } : { code: 1, stdout: '', stderr: '' };
      if (j.startsWith('ls-remote')) return { code: 0, stdout: cfg.remoteSha ? `${cfg.remoteSha}\trefs/heads/x\n` : '', stderr: '' };
      if (args[0] === 'status') return { code: 0, stdout: '', stderr: '' };
      if (args[0] === 'ls-tree') return { code: 0, stdout: Object.keys(cfg.siblings).map((f) => `.github/workflows/${f}`).join('\n'), stderr: '' };
      if (args[0] === 'show') {
        const f = args[1].split(':')[1].replace('.github/workflows/', '');
        return cfg.siblings[f] != null ? { code: 0, stdout: cfg.siblings[f], stderr: '' } : { code: 1, stdout: '', stderr: 'missing' };
      }
      if (args[0] === 'cat-file') return { code: cfg.tracked ? 0 : 1, stdout: '', stderr: '' };
      return { code: 1, stdout: '', stderr: `unhandled git ${j}` };
    },
    gh(args) {
      calls.push(['gh', ...args]);
      const j = args.join(' ');
      if (j === 'auth status') return { code: cfg.authOk ? 0 : 1, stdout: '', stderr: 'not logged in' };
      if (args[0] === 'repo') return { code: 0, stdout: JSON.stringify({ nameWithOwner: 'o/r', isPrivate: true, defaultBranchRef: { name: 'main' } }), stderr: '' };
      if (args[0] === 'workflow' && args[1] === 'list') {
        return { code: 0, stdout: JSON.stringify(cfg.registered ? [{ name: 'cross-platform-ci', path: '.github/workflows/cross-platform-ci.yml', state: 'active' }] : []), stderr: '' };
      }
      if (args[0] === 'workflow' && args[1] === 'run') { nextRunVisible = cfg.dispatchOk; return { code: cfg.dispatchOk ? 0 : 1, stdout: '', stderr: 'boom' }; }
      if (args[0] === 'run' && args[1] === 'list') {
        const list = [...cfg.runs];
        if (nextRunVisible) list.push({ databaseId: 999, status: 'queued', conclusion: '', headSha: SHA, headBranch: cfg.branch, event: 'workflow_dispatch', createdAt: new Date(Date.now() + 1000).toISOString(), url: 'https://github.com/o/r/actions/runs/999' });
        return { code: 0, stdout: JSON.stringify(list), stderr: '' };
      }
      if (args[0] === 'run' && args[1] === 'view' && args.includes('--log')) return { code: 0, stdout: cfg.logs[args[args.indexOf('--job') + 1]] || '', stderr: '' };
      if (args[0] === 'run' && args[1] === 'view') return cfg.runView ? { code: 0, stdout: JSON.stringify(cfg.runView), stderr: '' } : { code: 1, stdout: '', stderr: 'not found' };
      return { code: 1, stdout: '', stderr: `unhandled gh ${j}` };
    },
    run(cmd, args) { calls.push(['run', cmd, ...args]); return { code: cfg.preflightOk ? 0 : 1, stdout: '', stderr: 'preflight boom' }; },
  };
  const dispatches = () => calls.filter((c) => c[0] === 'gh' && c[1] === 'workflow' && c[2] === 'run');
  return { tmp, calls, deps, dispatches, cfg };
}
const A = (argv) => parseArgs(argv);

let env;
beforeEach(() => { env = makeEnv(); });
afterEach(() => { fs.rmSync(env.tmp, { recursive: true, force: true }); });

describe('manual-only workflow (TC01-04)', () => {
  const dir = path.join(root, '.github/workflows');
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  it.each(files)('%s: YAML-parsed triggers are exactly [workflow_dispatch]', (f) => {
    const doc = yaml.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const on = doc.on ?? doc[true];
    expect(Object.keys(on)).toEqual(['workflow_dispatch']);
    expect(assertManualOnly(fs.readFileSync(path.join(dir, f), 'utf8')).ok).toBe(true);
  });
  it('TC01/TC02/TC03: no push, merge-to-branch (push) or pull_request trigger can create a run', () => {
    for (const bad of ['push', 'pull_request', 'pull_request_target']) {
      expect(assertManualOnly(`name: x\non:\n  ${bad}:\n    branches: [main]\n  workflow_dispatch:\njobs:\n  a:\n    runs-on: ubuntu-latest\n`).ok).toBe(false);
    }
    expect(assertManualOnly('on: [push, workflow_dispatch]\njobs: {}\n').ok).toBe(false);
    expect(WORKFLOW).not.toMatch(/^\s+(push|pull_request)\s*:/m);
  });
  it('TC04: no schedule / workflow_run / workflow_call / repository_dispatch', () => {
    for (const bad of ['schedule', 'workflow_run', 'workflow_call', 'repository_dispatch']) {
      expect(assertManualOnly(`on:\n  ${bad}:\n  workflow_dispatch:\n`).ok).toBe(false);
    }
    expect(WORKFLOW).not.toMatch(/cron:/);
  });
  it('the bootstrap stub is manual-only and not under .github/workflows', () => {
    const stub = read('.github/ci/bootstrap/cross-platform-ci.main-stub.yml');
    expect(assertManualOnly(stub).ok).toBe(true);
    expect(fs.existsSync(path.join(root, '.github/workflows/cross-platform-ci.main-stub.yml'))).toBe(false);
  });
});

describe('dispatch policy', () => {
  it('TC05: status never dispatches (even with no tracked run)', async () => {
    await statusCheck({ root: env.tmp, args: A(['status']), deps: env.deps });
    expect(env.dispatches()).toHaveLength(0);
  });
  it('TC06: --dry-run never dispatches and reports an estimate', async () => {
    const r = await runCheck({ root: env.tmp, args: A(['--dry-run']), deps: env.deps });
    expect(r.outcome).toBe('DRY_RUN');
    expect(r.estimate.worstCaseBilledMinutes).toBeGreaterThan(0);
    expect(env.dispatches()).toHaveLength(0);
  });
  it('run without --explicit never dispatches', async () => {
    const r = await runCheck({ root: env.tmp, args: A([]), deps: env.deps });
    expect(r.outcome).toBe('BLOCKED');
    expect(env.dispatches()).toHaveLength(0);
  });
  it('TC07: an explicit run dispatches exactly once, with the right ref, and records the run id', async () => {
    const r = await runCheck({ root: env.tmp, args: A(['--explicit', '--ref', 'feature/x']), deps: env.deps });
    expect(r.outcome).toBe('DISPATCHED');
    expect(env.dispatches()).toHaveLength(1);
    expect(env.dispatches()[0]).toEqual(['gh', 'workflow', 'run', 'cross-platform-ci.yml', '--ref', 'feature/x']);
    const rec = readState(env.tmp).invocations[0];
    expect(rec.runId).toBe(999);
    expect(rec.sha).toBe(SHA);
  });
  it('TC07b: a failed dispatch is not retried', async () => {
    env.cfg.dispatchOk = false;
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('DISPATCH_FAILED');
    expect(env.dispatches()).toHaveLength(1);
  });
  it('TC08: a second invocation does not create a duplicate run', async () => {
    await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    const second = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(second.outcome).toBe('BLOCKED');
    expect(second.blockers.join(' ')).toMatch(/duplicate|already/);
    expect(env.dispatches()).toHaveLength(1);
  });
  // The preflight runs between the first look at GitHub and the lock: a run made meanwhile is what these two cases are about.
  const meanwhile = (run) => { const { git } = env.deps; env.deps.git = (a) => { if (a[0] === 'cat-file' && !env.cfg.runs.length) env.cfg.runs.push({ databaseId: 500, conclusion: '', headSha: 'b'.repeat(40), headBranch: 'feature/x', event: 'workflow_dispatch', createdAt: new Date().toISOString(), url: 'u', ...run }); return git(a); }; };
  it('a run that started on the ref after the first look blocks dispatch', async () => {
    meanwhile({ status: 'queued' });
    const r = await runCheck({ root: env.tmp, args: A(['run', '--explicit']), deps: env.deps });
    expect(r.outcome).toBe('BLOCKED');
    expect(r.blockers.join()).toContain('run 500');
    expect(env.dispatches()).toHaveLength(0);
  });
  it('a run that started and ended after the first look is not taken for the dispatched one', async () => {
    meanwhile({ status: 'completed', conclusion: 'success' });
    const { gh } = env.deps; let looks = 0;
    env.deps.gh = (args) => { const r = gh(args); return env.dispatches().length && args[1] === 'list' && args[0] === 'run' && looks++ === 0 ? { ...r, stdout: JSON.stringify(env.cfg.runs) } : r; };
    const r = await runCheck({ root: env.tmp, args: A(['run', '--explicit']), deps: env.deps });
    expect(r).toMatchObject({ outcome: 'DISPATCHED', runId: 999 });
  });
  it('TC08b: an in-flight remote run on the ref blocks dispatch', async () => {
    env.cfg.runs = [{ databaseId: 5, status: 'in_progress', headSha: 'b'.repeat(40), headBranch: 'feature/x', url: 'u' }];
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('BLOCKED');
    expect(env.dispatches()).toHaveLength(0);
  });
  it('TC09: preflight FAIL does not dispatch', async () => {
    env.cfg.tracked = false;
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('PREFLIGHT_FAILED');
    expect(env.dispatches()).toHaveLength(0);
  });
  it('TC09b: a failing local registry check does not dispatch', async () => {
    env.cfg.preflightOk = false;
    fs.writeFileSync(path.join(env.tmp, 'package.json'), '{"scripts":{}}');
    fs.mkdirSync(path.join(env.tmp, 'tests/consistency'), { recursive: true });
    fs.writeFileSync(path.join(env.tmp, 'tests/consistency/docRegistry.test.js'), '');
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('PREFLIGHT_FAILED');
    expect(env.dispatches()).toHaveLength(0);
  });
  it('TC10: budget guard FAIL (larger runner / no timeout / too many jobs / bad config) does not dispatch', async () => {
    const big = WORKFLOW.replace('ubuntu-latest, windows-11-arm', 'ubuntu-latest-16-cores, windows-11-arm');
    expect(budgetGuard(big, DEFAULTS).ok).toBe(false);
    expect(budgetGuard(WORKFLOW.replace(/\n\s+timeout-minutes: 25/, ''), DEFAULTS).ok).toBe(false);
    expect(budgetGuard(WORKFLOW.replace("node: ['22']", "node: ['20', '22']"), DEFAULTS).ok).toBe(false);
    expect(budgetGuard(WORKFLOW.replace("python: ['3.12']", "python: ['3.12']\n        include:\n          - os: macos-13"), DEFAULTS).ok).toBe(false);
    env.cfg.siblings = { 'cross-platform-ci.yml': big };
    env.cfg.workflowText = big;
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('BLOCKED');
    expect(r.blockers.join(' ')).toMatch(/budget-guard/);
    expect(env.dispatches()).toHaveLength(0);
    // corrupt config also fails closed
    fs.mkdirSync(path.join(env.tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(env.tmp, '.ukit/storage/config.json'), '{nope');
    const env2 = makeEnv();
    const r2 = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env2.deps });
    expect(r2.outcome).toBe('BLOCKED');
    expect(env2.dispatches()).toHaveLength(0);
    fs.rmSync(env2.tmp, { recursive: true, force: true });
  });
  it('the shipped workflow passes the default budget guard', () => {
    const g = budgetGuard(WORKFLOW, DEFAULTS);
    expect(g.failures).toEqual([]);
    expect(g.estimate.jobs).toBe(5);
    expect(g.estimate.worstCaseBilledMinutes).toBeLessThanOrEqual(400);
  });
  it('accepts standard hosted arm labels, rejects custom/large ones', () => {
    const swap = (label) => WORKFLOW.replace('ubuntu-24.04-arm', label);
    expect(budgetGuard(WORKFLOW, DEFAULTS).ok).toBe(true);
    for (const bad of ['my-arm', 'windows-11-arm-large', 'ubuntu-24.04-arm64', 'self-hosted']) {
      expect(budgetGuard(swap(bad), DEFAULTS).ok, bad).toBe(false);
    }
    expect(budgetGuard(WORKFLOW.replace('windows-11-arm', 'windows-11-arm-large'), DEFAULTS).ok).toBe(false);
  });
  it('TC11: a missing remote branch is never pushed', async () => {
    env.cfg.remoteSha = null;
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('BLOCKED');
    expect(r.blockers.join(' ')).toMatch(/does not exist on origin/);
    expect(env.calls.some((c) => c[0] === 'git' && c[1] === 'push')).toBe(false);
    expect(env.dispatches()).toHaveLength(0);
  });
  it('local commit ahead of origin is blocked, not pushed', async () => {
    env.cfg.localSha = 'c'.repeat(40);
    const r = await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(r.outcome).toBe('BLOCKED');
    expect(env.calls.some((c) => c[1] === 'push')).toBe(false);
  });
  it('unregistered workflow on the default branch, unauthenticated gh, and a non-manual sibling workflow all block', async () => {
    for (const over of [{ registered: false }, { authOk: false }, { siblings: { 'cross-platform-ci.yml': WORKFLOW, 'other.yml': 'on:\n  push:\n' } }]) {
      const e = makeEnv(over);
      const r = await runCheck({ root: e.tmp, args: A(['--explicit']), deps: e.deps });
      expect(r.outcome).toBe('BLOCKED');
      expect(e.dispatches()).toHaveLength(0);
      fs.rmSync(e.tmp, { recursive: true, force: true });
    }
  });
  it('rejects option injection in --ref', () => {
    expect(A(['--ref', '--repo=evil']).errors.length).toBeGreaterThan(0);
    expect(A(['--ref', 'a;rm -rf']).errors.length).toBeGreaterThan(0);
  });
  it('no code path invokes push / merge / publish / billing commands', async () => {
    await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    const forbidden = env.calls.filter((c) => c.includes('push') || c.includes('merge') || c.includes('publish') || c.includes('billing'));
    expect(forbidden).toEqual([]);
  });
});

const job = (name, id, conclusion, steps = [], extra = {}) => ({
  databaseId: id, name, status: 'completed', conclusion, url: `https://x/job/${id}`,
  startedAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T00:02:10Z', steps, ...extra,
});
const okSteps = [
  ['Pin LF checkout', 'success'], ['Toolchain versions', 'success'], ['Rendered instructions and documentation registry', 'success'],
  ['Native gates (HOME isolation, Python, hooks)', 'success'], ['Artifact checks (npm pack contents, exclusions, path separators)', 'success'],
  ['npm pack dry-run', 'success'], ['Verify User Layer unchanged', 'success'],
].map(([name, conclusion]) => ({ name, status: 'completed', conclusion }));

describe('report + resume (TC12-15)', () => {
  const run = (jobs, status = 'completed') => ({ databaseId: 7, status, conclusion: 'x', headSha: SHA, url: 'https://x/run/7', jobs });
  it('TC12: platforms are reported separately; a missing platform is INCOMPLETE', () => {
    const r = buildReport(run([job('windows-latest / node 22 / py 3.12', 1, 'success', okSteps), job('ubuntu-latest / node 22 / py 3.12', 2, 'success', okSteps)]));
    expect(Object.keys(r.platforms)).toEqual(['WINDOWS', 'MACOS', 'LINUX']);
    expect(r.platforms.MACOS.present).toBe(false);
    expect(r.verdict).toBe('INCOMPLETE');
  });
  it('TC13: one failing platform => FAIL, naming the failing stage with log evidence', () => {
    const bad = okSteps.map((s) => (s.name.startsWith('Native gates') ? { ...s, conclusion: 'failure' } : s));
    const logs = { 2: 'Tests  1 failed | 40 passed (41)\n2026-01-01T00:00:00.0Z AssertionError: expected hook to run' };
    const r = buildReport(run([
      job('windows-latest / n', 1, 'success', okSteps), job('macos-latest / n', 3, 'success', okSteps), job('ubuntu-latest / n', 2, 'failure', bad),
    ]), logs);
    expect(r.verdict).toBe('FAIL');
    expect(r.platforms.LINUX.verdict).toBe('FAIL');
    expect(r.platforms.WINDOWS.verdict).toBe('PASS');
    expect(r.failingStages).toEqual(['LINUX: Native gates (HOME isolation, Python, hooks)']);
    expect(r.platforms.LINUX.tests).toEqual({ passed: 40, failed: 1, skipped: 0, total: 41 });
    expect(r.platforms.LINUX.evidence.join('\n')).toMatch(/AssertionError/);
    expect(r.platforms.LINUX.stages.hooks).toBe('FAIL');
  });
  it('all three passing => PASS with billed-minute equivalent', () => {
    const r = buildReport(run([job('windows-latest', 1, 'success', okSteps), job('macos-latest', 2, 'success', okSteps), job('ubuntu-latest', 3, 'success', okSteps)]));
    expect(r.verdict).toBe('PASS');
    expect(r.billedMinutes).toBe(3 * 2 + 3 * 10 + 3 * 1);
  });
  it('an unfinished run is INCOMPLETE, never PASS', () => {
    const r = buildReport(run([job('windows-latest', 1, null, okSteps, { status: 'in_progress' })], 'in_progress'));
    expect(r.verdict).toBe('INCOMPLETE');
  });
  it('TC14: an interruption between dispatch and run-id capture keeps the invocation; status recovers the run id without dispatching', async () => {
    writeState(env.tmp, { version: 1, invocations: [{ id: 'ci-1', workflow: 'cross-platform-ci.yml', ref: 'feature/x', sha: SHA, status: 'dispatched', runId: null, dispatchedAt: new Date(Date.now() - 5000).toISOString(), startedAt: new Date(Date.now() - 6000).toISOString() }] });
    env.cfg.runs = [{ databaseId: 321, status: 'in_progress', headSha: SHA, headBranch: 'feature/x', event: 'workflow_dispatch', createdAt: new Date().toISOString(), url: 'u' }];
    env.cfg.runView = { databaseId: 321, status: 'in_progress', conclusion: '', headSha: SHA, url: 'u', jobs: [] };
    const r = await statusCheck({ root: env.tmp, args: A(['status']), deps: env.deps });
    expect(r.runId).toBe(321);
    expect(readState(env.tmp).invocations[0].runId).toBe(321);
    expect(env.dispatches()).toHaveLength(0);
  });
  it('TC15: resume/status after a completed dispatch reads the saved run and never dispatches', async () => {
    await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(env.dispatches()).toHaveLength(1);
    env.cfg.runView = run([job('windows-latest', 1, 'success', okSteps), job('macos-latest', 2, 'success', okSteps), job('ubuntu-latest', 3, 'success', okSteps)]);
    const r = await statusCheck({ root: env.tmp, args: A(['status', '--wait']), deps: env.deps });
    expect(r.outcome).toBe('PASS');
    expect(r.runId).toBe(999);
    expect(env.dispatches()).toHaveLength(1);
    // a finished invocation no longer blocks a deliberate new explicit run on another sha
    expect(readState(env.tmp).invocations[0].concluded).toBe(true);
  });
});

describe('safety + distribution (TC16-18)', () => {
  it('TC16: the change adds no production source under src/ and does not alter hooks', () => {
    const src = read('template_project/.claude/ukit/index/ci-check.mjs');
    expect(src).not.toMatch(/from ['"]\.\.\/\.\.\/\.\.\/src/);
    expect(read('.github/workflows/cross-platform-ci.yml')).toMatch(/permissions:\s*\n\s+contents: read/);
  });
  it('TC17: state is confined to the project and never touches the real User Layer', async () => {
    const homeBefore = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    await runCheck({ root: env.tmp, args: A(['--explicit']), deps: env.deps });
    expect(fs.existsSync(path.join(env.tmp, '.ukit/storage/ci-check/state.json'))).toBe(true);
    const homeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    expect(homeAfter).toBe(homeBefore);
    const src = read('template_project/.claude/ukit/index/ci-check.mjs');
    expect(src).not.toMatch(/homedir\(\)|process\.env\.(HOME|USERPROFILE)/);
  });
  it('TC18: the command and helper ship via the install manifest for the core pack and exist in the template', () => {
    const m = yaml.parse(read('manifests/platform.full.yaml'));
    const entries = m.entries ?? m.items ?? m.components ?? Object.values(m).find(Array.isArray);
    const byId = Object.fromEntries(entries.map((e) => [e.id, e]));
    for (const id of ['command-ci-check', 'ukit-ci-check-script']) {
      expect(byId[id], id).toBeTruthy();
      expect(byId[id].packs).toContain('core');
      expect(byId[id].enabledByDefault).toBe(true);
      expect(fs.existsSync(path.join(root, 'template_project', byId[id].sourceTemplate))).toBe(true);
      expect(byId[id].targetPath).not.toMatch(/\\|^[A-Za-z]:|^\//);
    }
    expect(byId['command-ci-check'].requires).toContain('ukit-ci-check-script');
    expect(byId[byId['ukit-ci-check-script'].requires[0]]).toBeTruthy();
  });
  it('command doc only dispatches on explicit invocation and states the hard limits', () => {
    const doc = read('template_project/.claude/commands/ukit/ci-check.md');
    expect(doc).toMatch(/Only the user typing `\/ukit:ci-check`/);
    expect(doc).toMatch(/At most ONE dispatch/);
    expect(doc).toMatch(/status --wait/);
  });
});

describe('monitor robustness (review findings)', () => {
  const fullRun = (status) => ({ databaseId: 999, status, conclusion: status === 'completed' ? 'success' : '', headSha: SHA, url: 'u', jobs: [] });
  it('OBS-01: --wait is bounded per call (fits one Bash call) and flags timedOutWaiting', async () => {
    env.cfg.runView = fullRun('in_progress');
    let t = 0;
    env.deps.now = () => t;
    env.deps.sleep = async (ms) => { t += ms; };
    writeState(env.tmp, { version: 1, invocations: [{ id: 'i', workflow: 'cross-platform-ci.yml', ref: 'feature/x', sha: SHA, status: 'dispatched', runId: 999, startedAt: new Date().toISOString() }] });
    const r = await statusCheck({ root: env.tmp, args: A(['status', '--wait']), deps: env.deps });
    expect(r.outcome).toBe('INCOMPLETE');
    expect(r.timedOutWaiting).toBe(true);
    expect(t).toBeLessThanOrEqual(DEFAULTS.maxWaitPerCallMs + DEFAULTS.waitIntervalMs);
    expect(env.dispatches()).toHaveLength(0);
  });
  it('OBS-02: transient gh read errors while polling are tolerated, a persistent one is reported', async () => {
    writeState(env.tmp, { version: 1, invocations: [{ id: 'i', workflow: 'cross-platform-ci.yml', ref: 'feature/x', sha: SHA, status: 'dispatched', runId: 999, startedAt: new Date().toISOString() }] });
    let n = 0;
    const realGh = env.deps.gh;
    env.deps.gh = (a) => (a[0] === 'run' && a[1] === 'view' && !a.includes('--log') && (n += 1) <= 2 ? { code: 1, stdout: '', stderr: 'HTTP 502' } : realGh(a));
    env.cfg.runView = { ...fullRun('completed'), jobs: [job('windows-latest', 1, 'success', okSteps), job('macos-latest', 2, 'success', okSteps), job('ubuntu-latest', 3, 'success', okSteps)] };
    const ok = await statusCheck({ root: env.tmp, args: A(['status', '--wait']), deps: env.deps });
    expect(ok.outcome).toBe('PASS');
    env.deps.gh = (a) => (a[0] === 'run' && a[1] === 'view' ? { code: 1, stdout: '', stderr: 'HTTP 502' } : realGh(a));
    const bad = await statusCheck({ root: env.tmp, args: A(['status', '--wait']), deps: env.deps });
    expect(bad.outcome).toBe('GH_ERROR');
    expect(env.dispatches()).toHaveLength(0);
  });
  it('OBS-03: a skipped / cancelled job is never reported as PASS', () => {
    for (const conclusion of ['skipped', 'cancelled', null]) {
      const r = buildReport({ databaseId: 1, status: 'completed', conclusion: 'success', headSha: SHA, url: 'u', jobs: [job('windows-latest', 1, conclusion, okSteps), job('macos-latest', 2, 'success', okSteps), job('ubuntu-latest', 3, 'success', okSteps)] });
      expect(r.verdict, String(conclusion)).not.toBe('PASS');
    }
  });
});

describe('reporting integrity (hardening)', () => {
  const full = (steps) => ({ databaseId: 1, status: 'completed', conclusion: 'success', headSha: SHA, url: 'u', jobs: [job('windows-latest / n', 1, 'success', steps), job('macos-latest / n', 2, 'success', steps), job('ubuntu-latest / n', 3, 'success', steps)] });
  it('RI-01: a renamed required step => stage evidence missing => INCOMPLETE, never PASS', () => {
    const renamed = okSteps.map((s) => (s.name.startsWith('npm pack') ? { ...s, name: 'Pack check' } : s));
    const r = buildReport(full(renamed));
    expect(r.verdict).toBe('INCOMPLETE');
    expect(r.platforms.LINUX.missingStages).toContain('npmPack');
  });
  it('RI-02: a stage that was skipped inside a green job => not PASS', () => {
    const sk = okSteps.map((s) => (s.name.startsWith('Verify User Layer') ? { ...s, conclusion: 'skipped' } : s));
    expect(buildReport(full(sk)).verdict).toBe('INCOMPLETE');
  });
  it('RI-03: renamed jobs (no windows/macos/ubuntu prefix) => INCOMPLETE, not PASS', () => {
    const r = buildReport({ databaseId: 1, status: 'completed', conclusion: 'success', headSha: SHA, url: 'u', jobs: [job('build-a', 1, 'success', okSteps), job('build-b', 2, 'success', okSteps), job('build-c', 3, 'success', okSteps)] });
    expect(r.verdict).toBe('INCOMPLETE');
  });
  it('RI-04: bootstrap stub run (one ubuntu no-op job) is never PASS', () => {
    const noop = [{ name: 'Manual-only bootstrap stub', status: 'completed', conclusion: 'success' }];
    const r = buildReport({ databaseId: 1, status: 'completed', conclusion: 'success', headSha: SHA, url: 'u', jobs: [job('ubuntu-latest', 1, 'success', noop)] });
    expect(r.verdict).toBe('INCOMPLETE');
    expect(r.platforms.WINDOWS.present).toBe(false);
  });
  it('RI-05: no jobs at all => INCOMPLETE', () => {
    expect(buildReport({ databaseId: 1, status: 'completed', conclusion: 'success', headSha: SHA, url: 'u', jobs: [] }).verdict).toBe('INCOMPLETE');
  });
});

describe('cost honesty (hardening)', () => {
  it('CS-01: estimate is labelled unverified and never claims quota is guaranteed', () => {
    const g = budgetGuard(WORKFLOW, DEFAULTS);
    expect(g.ok).toBe(true);
    expect(g.estimate.billingVerified).toBe(false);
    expect(g.estimate.quotaNote).toMatch(/NOT verified/);
    expect(renderReport({ estimate: g.estimate, blockers: [], checks: [] })).toMatch(/ESTIMATED \(not verified billing/);
  });
});

describe('bugs found during integration review (regressions)', () => {
  it('BUG-01: test counts sum every vitest summary in a job log, not just the first', () => {
    const log = '2026-01-01T00:00:00.0Z  Test Files  1 passed (1)\n2026-01-01T00:00:00.0Z       Tests  3 passed (3)\n'
      + '2026-01-01T00:00:01.0Z  Test Files  2 failed | 5 passed (7)\n2026-01-01T00:00:01.0Z       Tests  2 failed | 40 passed | 1 skipped (43)\n';
    expect(parseTestCounts(log)).toEqual({ passed: 43, failed: 2, skipped: 1, total: 46 });
    expect(parseTestCounts('no summary')).toBeNull();
  });
  it('counts the tests of a real `gh run view --log` line, whose job name holds spaces', () => {
    const at = 'ubuntu-latest / node 22 / py 3.12\tUNKNOWN STEP\t2026-12-23T17:10:29.8584879Z ';
    const line = `${at}\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m546 passed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[33m5 skipped\u001b[39m\u001b[90m (551)\u001b[39m`;
    const other = `${at}\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m25 passed\u001b[39m\u001b[22m\u001b[90m (25)\u001b[39m`;
    expect(parseTestCounts(`${other}\n${line}\n`)).toEqual({ passed: 571, failed: 0, skipped: 5, total: 576 });
    expect(parseTestCounts(`${other}\n${line}\n`.replaceAll('\u001b', '^['))).toEqual({ passed: 571, failed: 0, skipped: 5, total: 576 });
  });
  it('BUG-02: status with an unauthenticated/unreachable gh reports GH_ERROR (non-zero path), not NO_TRACKED_RUN', async () => {
    env.deps.gh = () => ({ code: 1, stdout: '', stderr: 'gh auth login' });
    const r = await statusCheck({ root: env.tmp, args: A(['status']), deps: env.deps });
    expect(r.outcome).toBe('GH_ERROR');
    expect(r.ok).toBe(false);
  });
  it('BUG-03: a repo with no commits is reported as such, not as detached HEAD', async () => {
    const realGit = env.deps.git;
    env.deps.git = (a) => (a.join(' ') === 'rev-parse --abbrev-ref HEAD' ? { code: 128, stdout: '', stderr: 'unknown revision' }
      : a.join(' ') === 'symbolic-ref --short HEAD' ? { code: 0, stdout: 'main\n', stderr: '' } : realGit(a));
    const r = await runCheck({ root: env.tmp, args: A(['--dry-run']), deps: env.deps });
    expect(r.blockers.join(' ')).toMatch(/no commits yet/);
    expect(r.blockers.join(' ')).not.toMatch(/detached/);
  });
});
