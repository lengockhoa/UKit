// @test-size small
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertManualOnly, budgetGuard, DEFAULTS, loadPolicy, runCheck, parseArgs } from '../../template_project/.claude/ukit/index/ci-check.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WF_DIR = path.join(root, '.github/workflows');
const WORKFLOW = fs.readFileSync(path.join(WF_DIR, 'cross-platform-ci.yml'), 'utf8');
const SHA = 'a'.repeat(40);

function fakeDeps(siblings) {
  const calls = [];
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  return {
    calls,
    deps: {
      now: () => Date.now(),
      sleep: async () => {},
      git(args) {
        calls.push(['git', ...args]);
        const j = args.join(' ');
        if (j === 'rev-parse --is-inside-work-tree') return ok('true');
        if (j === 'remote get-url origin') return ok('git@github.com:o/r.git');
        if (j.startsWith('rev-parse --verify refs/heads/')) return ok(SHA);
        if (j.startsWith('ls-remote')) return ok(`${SHA}\trefs/heads/x\n`);
        if (args[0] === 'status') return ok('');
        if (args[0] === 'cat-file') return ok();
        if (args[0] === 'ls-tree') return ok(Object.keys(siblings).map((f) => `.github/workflows/${f}`).join('\n'));
        if (args[0] === 'show') {
          const f = args[1].split(':')[1].replace('.github/workflows/', '');
          return siblings[f] != null ? ok(siblings[f]) : { code: 1, stdout: '', stderr: 'missing' };
        }
        return { code: 1, stdout: '', stderr: 'unhandled' };
      },
      gh(args) {
        calls.push(['gh', ...args]);
        if (args[0] === 'auth') return ok();
        if (args[0] === 'repo') return ok(JSON.stringify({ nameWithOwner: 'o/r', isPrivate: true, defaultBranchRef: { name: 'main' } }));
        if (args[0] === 'workflow' && args[1] === 'list') return ok(JSON.stringify([{ name: 'cross-platform-ci', path: '.github/workflows/cross-platform-ci.yml', state: 'active' }]));
        if (args[0] === 'workflow' && args[1] === 'run') return ok();
        if (args[0] === 'run' && args[1] === 'list') return ok('[]');
        return { code: 1, stdout: '', stderr: 'unhandled gh' };
      },
      run() { return ok(); },
    },
    dispatches: () => calls.filter((c) => c[0] === 'gh' && c[1] === 'workflow' && c[2] === 'run'),
  };
}
const tmpProject = (config) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w67-ci-'));
  if (config !== undefined) {
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), config);
  }
  return dir;
};

describe('manual CI and operator controls (V5-15)', () => {
  // V5-15 #39
  it('every shipped workflow keeps workflow_dispatch so the operator can still start it by hand', () => {
    const files = fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(assertManualOnly(fs.readFileSync(path.join(WF_DIR, f), 'utf8')).triggers, f).toContain('workflow_dispatch');
    // removing the manual trigger is rejected, so the operator control cannot be dropped silently
    expect(assertManualOnly(WORKFLOW.replace('workflow_dispatch:', 'schedule:')).ok).toBe(false);
  });

  // V5-15 #39
  it('the operator still dispatches explicitly: --explicit on a manual-only workflow dispatches once and --dry-run never does', async () => {
    const dir = tmpProject();
    try {
      const f = fakeDeps({ 'cross-platform-ci.yml': WORKFLOW });
      const dry = await runCheck({ root: dir, args: parseArgs(['--dry-run', '--ref', 'x']), deps: f.deps });
      expect(dry.outcome).toBe('DRY_RUN');
      expect(f.dispatches()).toHaveLength(0);
      const real = await runCheck({ root: dir, args: parseArgs(['--explicit', '--ref', 'x']), deps: f.deps });
      expect(real.blockers).toEqual([]);
      expect(real.dispatched).toBe(true);
      expect(f.dispatches()).toEqual([['gh', 'workflow', 'run', 'cross-platform-ci.yml', '--ref', 'x']]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // V5-15 #123
  it('manual-only CI governs verification: a sibling workflow with a push trigger blocks the run and nothing is dispatched', async () => {
    const dir = tmpProject();
    try {
      const f = fakeDeps({ 'cross-platform-ci.yml': WORKFLOW, 'other.yml': 'on:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n' });
      const r = await runCheck({ root: dir, args: parseArgs(['--explicit', '--ref', 'x']), deps: f.deps });
      expect(r.outcome).toBe('BLOCKED');
      expect(r.blockers.join('\n')).toMatch(/manual-only:other\.yml/);
      expect(f.dispatches()).toHaveLength(0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // V5-15 #123
  it('without --explicit the manual-only gate refuses to dispatch even when every check passes', async () => {
    const dir = tmpProject();
    try {
      const f = fakeDeps({ 'cross-platform-ci.yml': WORKFLOW });
      const r = await runCheck({ root: dir, args: parseArgs(['--ref', 'x']), deps: f.deps });
      expect(r.outcome).toBe('BLOCKED');
      expect(r.blockers.join('\n')).toMatch(/explicit/);
      expect(f.dispatches()).toHaveLength(0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('repository compute entitlement and operator constraints (V5-15)', () => {
  // V5-15 #122
  it('the entitlement (monthly free minutes) and limits come from defaults, and an operator config under .ukit/storage overrides them', () => {
    const none = tmpProject();
    const cfg = tmpProject(JSON.stringify({ ciCheck: { maxJobs: 2, monthlyFreeMinutes: 500 } }));
    try {
      expect(loadPolicy(none).policy).toMatchObject({ maxJobs: DEFAULTS.maxJobs, monthlyFreeMinutes: 2000 });
      const { policy, error } = loadPolicy(cfg);
      expect(error).toBeNull();
      expect(policy).toMatchObject({ maxJobs: 2, monthlyFreeMinutes: 500, maxBilledMinutesPerRun: DEFAULTS.maxBilledMinutesPerRun });
    } finally { for (const d of [none, cfg]) fs.rmSync(d, { recursive: true, force: true }); }
  });

  // V5-15 #122
  it('an operator maxJobs constraint is enforced by the guard and the entitlement share is reported', () => {
    expect(budgetGuard(WORKFLOW, DEFAULTS).ok).toBe(true);
    const tight = budgetGuard(WORKFLOW, { ...DEFAULTS, maxJobs: 2, monthlyFreeMinutes: 1000 });
    expect(tight.ok).toBe(false);
    expect(tight.failures.join('\n')).toMatch(/5 jobs exceeds ciCheck\.maxJobs=2/);
    expect(tight.estimate.shareOfMonthlyFree).toBe(Number((tight.estimate.worstCaseBilledMinutes / 1000).toFixed(3)));
  });

  // V5-15 #122
  it('an unreadable operator config fails closed with the file named instead of silently using defaults as if applied', () => {
    const dir = tmpProject('{ not json');
    try {
      const { error } = loadPolicy(dir);
      expect(error).toMatch(/config\.json is not valid JSON/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // V5-15 #206
  it('the billed-minute figure is an estimate and quota fit is explicitly unverified', () => {
    const g = budgetGuard(WORKFLOW, DEFAULTS);
    expect(g.estimate.billingVerified).toBe(false);
    expect(g.estimate.quotaNote).toMatch(/ESTIMATE ONLY/);
    expect(g.estimate.quotaNote).toMatch(/NOT verified/);
    expect(g.estimate.note).toMatch(/Actual usage is usually far lower/);
  });
});
