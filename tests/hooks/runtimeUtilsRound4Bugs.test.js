import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const { compressLine } = await import(path.join(RT, 'token-utils.mjs'));
const { isVerbatimOutputCommand } = await import(path.join(RT, 'output-compression.mjs'));
const { selfImproveDue } = await import(path.join(RT, 'self-improve-trigger.mjs'));
const { bashOperationReceipt } = await import(path.join(RT, 'cron-operation-adapter.mjs'));
const { allocationPolicy } = await import(path.join(RT, 'worktree-allocation.mjs'));

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r4-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('compressLine separators', () => {
  it('keeps a semicolon a semicolon', () => {
    expect(compressLine('first step; then second')).toBe('first step; then second');
  });
  it('does not split a C++/Rust scope operator', () => {
    expect(compressLine('Use std::vector here')).toBe('Use std::vector here');
  });
  it('still normalizes spaced semicolons and colons', () => {
    expect(compressLine('a ; b : c')).toBe('a; b: c');
  });
});

describe('isVerbatimOutputCommand with git global options', () => {
  it('git -C <dir> diff passes through', () => {
    expect(isVerbatimOutputCommand('git -C /repo diff')).toBe(true);
  });
  it('git -c k=v show passes through', () => {
    expect(isVerbatimOutputCommand('git -c core.pager=cat show HEAD:a.js')).toBe(true);
  });
  it('git -C <dir> status stays summarizable', () => {
    expect(isVerbatimOutputCommand('git -C /repo status')).toBe(false);
  });
});

describe('selfImproveDue with a future stamp', () => {
  it('a lastRunAt in the future (clock skew) does not block the pass forever', () => {
    const root = tmp();
    const dir = path.join(root, '.ukit', 'storage', 'learning');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'self-improve.json'), JSON.stringify({ lastRunAt: new Date(4_000_000_000_000).toISOString() }));
    expect(selfImproveDue(root, 1_800_000_000_000)).toBe(true);
  });
});

describe('bashOperationReceipt: git commit -n is --no-verify, not a dry run', () => {
  const goal = { domain: 'git-integrity', requiredTargets: ['commit'] };
  it('commit -n -m is a mutation receipt', () => {
    const r = bashOperationReceipt('git commit -n -m "x"', { stdout: '' }, true, goal, { sessionId: 's' });
    expect(r?.operation?.role).toBe('mutation');
    expect(r?.operation?.target).toBe('commit');
  });
  it('push -n is still a dry run', () => {
    expect(bashOperationReceipt('git push -n origin main', { stdout: '' }, true, goal, { sessionId: 's' })).toBeNull();
  });
});

describe('allocationPolicy policy token is exact', () => {
  const base = (policy) => [
    'Cycle: 3', `Worktree-Policy: ${policy}`, 'TaskScope: cycle-3/TASK-001 = plan:p1',
    'Worktree-Allow: TASK-001 handoff/task-001 .worktrees/task-001 auth-1',
  ].join('\n');
  it('accepts existing-only', () => {
    expect(allocationPolicy(base('existing-only'), 'TASK-001').branch).toBe('handoff/task-001');
  });
  it('rejects existing-only-never', () => {
    expect(() => allocationPolicy(base('existing-only-never'), 'TASK-001')).toThrow('existing-only policy required');
  });
});

function runCompressHook(root, payload) {
  const r = spawnSync(process.execPath, [path.join(RT, 'output-compression.mjs')], {
    input: JSON.stringify(payload), encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HARNESS: 'omp' },
  });
  return r.stdout;
}
const filler = (n) => Array.from({ length: n }, (_, i) => `noise line number ${i} with padding words to add weight`).join('\n');

describe('output-compression hook', () => {
  it('a null exit_code in the tool output does not mask the real top-level exit code', () => {
    const root = tmp();
    const out = runCompressHook(root, {
      tool_input: { command: 'make build' },
      tool_output: { stdout: `${filler(200)}\nerror: boom`, exit_code: null },
      exit_code: 2,
    });
    expect(out).toContain('(exit 2)');
  });
  it('does not strip a root path that merely appears inside a longer path', () => {
    const root = path.join(tmp(), 'app');
    fs.mkdirSync(root, { recursive: true });
    const embedded = `/mnt${root}/src/x.js`;
    const out = runCompressHook(root, {
      tool_input: { command: 'make build' },
      tool_output: { stdout: `${filler(200)}\nerror: failed at ${embedded}:3:4`, exit_code: 1 },
      exit_code: 1,
    });
    expect(out).toContain(embedded);
  });
});
