// @test-size medium
// b25 lane A: one test per sentence that asserts every clause through real entry points (land-worktree CLI; ci-check runCheck + plan guardCommand). 2 cases.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commitInSource, land, makeFixture } from '../../orchestration/w103LandCleanupHarness.js';
import { assertManualOnly, parseArgs, runCheck } from '../../../template_project/.claude/ukit/index/ci-check.mjs';
import { guardCommand } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const fixtures = [];
const dirs = [];
afterEach(() => {
  while (fixtures.length) fixtures.pop().cleanup();
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});
const fx = () => { const f = makeFixture(); fixtures.push(f); return f; };

describe('b25 lane A sentence-level proofs', () => {
  it('[019] task changes stay inside the assigned scope and unrelated user work is preserved in one landing flow', () => {
    // Clause 1 (scope): a change outside the assigned targets is refused, nothing lands.
    const drift = fx();
    fs.writeFileSync(path.join(drift.dst, 'user-notes.txt'), 'my notes\n');
    commitInSource(drift, { 'a.txt': 'alpha\n', 'outside.txt': 'drift\n' });
    const refused = land(drift, ['a.txt']);
    expect(refused.res.status).toBe(2);
    expect(refused.out.status).toBe('refused');
    expect(fs.existsSync(path.join(drift.dst, 'a.txt'))).toBe(false);
    expect(fs.existsSync(path.join(drift.dst, 'outside.txt'))).toBe(false);
    // Clause 2 (preservation) on the refusal path: the user file is untouched.
    expect(fs.readFileSync(path.join(drift.dst, 'user-notes.txt'), 'utf8')).toBe('my notes\n');

    // In-scope change lands exactly the assigned target and preserves the unrelated user file.
    const ok = fx();
    fs.writeFileSync(path.join(ok.dst, 'user-notes.txt'), 'my notes\n');
    commitInSource(ok, { 'a.txt': 'alpha\n' });
    const landed = land(ok, ['a.txt']);
    expect(landed.out.status).toBe('landed');
    expect(landed.out.changedPaths).toEqual(['a.txt']);
    expect(fs.readFileSync(path.join(ok.dst, 'user-notes.txt'), 'utf8')).toBe('my notes\n');

    // A user edit to a tracked file and a user file on a target path are never overwritten.
    const dirty = fx();
    fs.writeFileSync(path.join(dirty.dst, 'seed.txt'), 'user edit\n');
    commitInSource(dirty, { 'a.txt': 'alpha\n' });
    expect(land(dirty, ['a.txt']).out.status).toBe('refused');
    expect(fs.readFileSync(path.join(dirty.dst, 'seed.txt'), 'utf8')).toBe('user edit\n');
    const collide = fx();
    fs.writeFileSync(path.join(collide.dst, 'a.txt'), 'user first\n');
    commitInSource(collide, { 'a.txt': 'alpha\n' });
    expect(land(collide, ['a.txt']).out.status).toBe('refused');
    expect(fs.readFileSync(path.join(collide.dst, 'a.txt'), 'utf8')).toBe('user first\n');
  });

  it('[039] ordinary operator and manual CI controls of the checkout stay usable', async () => {
    // Manual CI: shipped workflows keep workflow_dispatch and no automatic trigger.
    const wfDir = path.join(ROOT, '.github', 'workflows');
    const files = fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const checked = assertManualOnly(fs.readFileSync(path.join(wfDir, f), 'utf8'));
      expect(checked.ok, f).toBe(true);
      expect(checked.triggers, f).toContain('workflow_dispatch');
    }
    // The operator can still dispatch by hand: explicit dispatches once, dry-run never does.
    const wf = fs.readFileSync(path.join(wfDir, 'cross-platform-ci.yml'), 'utf8');
    const sha = 'b'.repeat(40);
    const calls = [];
    const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
    const deps = {
      now: () => Date.now(), sleep: async () => {},
      git(args) {
        calls.push(['git', ...args]);
        const j = args.join(' ');
        if (j === 'rev-parse --is-inside-work-tree') return ok('true');
        if (j === 'remote get-url origin') return ok('git@github.com:o/r.git');
        if (j.startsWith('rev-parse --verify refs/heads/')) return ok(sha);
        if (j.startsWith('ls-remote')) return ok(`${sha}\trefs/heads/x\n`);
        if (args[0] === 'status' || args[0] === 'cat-file') return ok();
        if (args[0] === 'ls-tree') return ok('.github/workflows/cross-platform-ci.yml');
        if (args[0] === 'show') return ok(wf);
        return { code: 1, stdout: '', stderr: 'unhandled' };
      },
      gh(args) {
        calls.push(['gh', ...args]);
        if (args[0] === 'auth' || (args[0] === 'workflow' && args[1] === 'run')) return ok();
        if (args[0] === 'repo') return ok(JSON.stringify({ nameWithOwner: 'o/r', isPrivate: true, defaultBranchRef: { name: 'main' } }));
        if (args[0] === 'workflow' && args[1] === 'list') return ok(JSON.stringify([{ name: 'cross-platform-ci', path: '.github/workflows/cross-platform-ci.yml', state: 'active' }]));
        if (args[0] === 'run' && args[1] === 'list') return ok('[]');
        return { code: 1, stdout: '', stderr: 'unhandled gh' };
      },
      run() { return ok(); },
    };
    const dispatches = () => calls.filter((c) => c[0] === 'gh' && c[1] === 'workflow' && c[2] === 'run');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b25a-ci-'));
    dirs.push(dir);
    const dry = await runCheck({ root: dir, args: parseArgs(['--dry-run', '--ref', 'x']), deps });
    expect(dry.outcome).toBe('DRY_RUN');
    expect(dispatches()).toHaveLength(0);
    const real = await runCheck({ root: dir, args: parseArgs(['--explicit', '--ref', 'x']), deps });
    expect(real.dispatched).toBe(true);
    expect(dispatches()).toEqual([['gh', 'workflow', 'run', 'cross-platform-ci.yml', '--ref', 'x']]);

    // Operator controls: ordinary reads and the operator's own commit/push stay allowed; they are gated only by an owner STOP.
    expect(guardCommand('git status')).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git commit -m x')).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('git push origin main')).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('git push origin main', { stop: true })).toEqual({ allowed: false, kind: 'git', reason: 'owner-stop' });
  });
});
