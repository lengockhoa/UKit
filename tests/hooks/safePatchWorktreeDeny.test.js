import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// V5-15 deny contract: a task bound to one linked worktree is DENIED (chain exit 2 + structured
// deny) only for targets inside a SIBLING worktree of the same repository. Targets outside every
// worktree keep the pre-5.2.2 advisory backup error (CLI exit 1, chain no deny).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX_SCRIPT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'pre-edit-backup.mjs');
const CHAIN_STEP = path.join(ROOT, 'template_project', '.claude', 'hooks', 'pre-edit-backup.mjs');

let sandbox;
let primary;
let bound;
let sibling;
let outside;
let chain;

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};

const payload = (filePath) => JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: filePath }, cwd: primary });

function cli(filePath) {
  const r = spawnSync(process.execPath, [INDEX_SCRIPT, '--json'], {
    cwd: primary,
    env: { ...process.env, CLAUDE_PROJECT_DIR: primary, UKIT_SAFE_PATCH_ADVISORY: '' },
    input: payload(filePath),
    encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const step = (filePath) => chain.runHook({ env: { CLAUDE_PROJECT_DIR: primary }, payloadText: payload(filePath), deadlineMs: 3000 });

beforeAll(async () => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v515-')));
  primary = path.join(sandbox, 'primary');
  bound = path.join(sandbox, 'wt-bound');
  sibling = path.join(sandbox, 'wt-sibling');
  outside = path.join(sandbox, 'outside');
  fs.mkdirSync(primary);
  git(primary, 'init', '-q', '-b', 'main');
  git(primary, 'config', 'user.email', 't@t');
  git(primary, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(primary, 'a.js'), 'export const a = 1;\n');
  git(primary, 'add', '.');
  git(primary, 'commit', '-q', '-m', 'init');
  git(primary, 'worktree', 'add', '-q', bound, '-b', 'bound');
  git(primary, 'worktree', 'add', '-q', sibling, '-b', 'sibling');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'notes.md'), 'x\n');
  // Live handoff run with exactly one allocation intent → the task is bound to wt-bound.
  fs.mkdirSync(path.join(primary, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(primary, 'docs', 'AI_HANDOFF', 'RUN.md'), 'Phase: implement\nCycle: 7\n');
  const allocDir = path.join(primary, '.ukit', 'storage', 'runs', 'worktree-allocations');
  fs.mkdirSync(allocDir, { recursive: true });
  fs.writeFileSync(path.join(allocDir, '7-TASK-001.json'), JSON.stringify({ relativePath: '../wt-bound' }));
  chain = await import(pathToFileURL(CHAIN_STEP).href);
});

afterAll(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('V5-15 bound-worktree deny contract', () => {
  it('denies a write into a sibling worktree (CLI: exit 1 + structured deny naming the sibling)', () => {
    const r = cli(path.join(sibling, 'a.js'));
    expect(r.code).toBe(1);
    const out = JSON.parse(r.out);
    expect(out.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(out.hookSpecificOutput.permissionDecisionReason).toContain(sibling);
  });

  it('chain step turns the sibling refusal into exit 2 with a BLOCKED stderr', async () => {
    const out = await step(path.join(sibling, 'a.js'));
    expect(out.code).toBe(2);
    expect(out.stderr).toMatch(/^BLOCKED: Path escapes project root:/);
    expect(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  it('allows (backs up) a write inside the bound worktree', async () => {
    const out = await step(path.join(bound, 'a.js'));
    expect(out.code).toBe(0);
    expect(out.stdout).not.toMatch(/deny/);
  });

  it('keeps the advisory error for a path outside every worktree (no deny)', async () => {
    const r = cli(path.join(outside, 'notes.md'));
    expect(r.code).toBe(1);
    expect(r.out).toBe('');
    expect(r.err).toMatch(/backup ERROR: Path escapes project root/);
    const out = await step(path.join(outside, 'notes.md'));
    expect(out.code).toBe(1);
    expect(out.stdout).toBe('');
  });

  it('does not deny a home-directory scratch path such as ~/.claude/plans', async () => {
    const out = await step(path.join(os.homedir(), '.claude', 'plans', 'ukit-v515-probe.md'));
    expect(out.code).not.toBe(2);
    expect(out.stdout).not.toMatch(/deny/);
  });
});
