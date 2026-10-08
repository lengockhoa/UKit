import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Micro-fix #9 — CLAUDE_PROJECT_DIR stays on the PRIMARY checkout, so Safe Patch's
// pre-edit-backup / post-edit-verify rejected every Edit/Write on a file inside a valid
// linked worktree ("Path escapes project root"). Trusted scope is widened ONLY to
// worktrees git itself lists for the same repository; everything else keeps failing.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
const BIG = Array.from({ length: 900 }, (_, i) => `line ${i}`).join('\n') + '\n';

let sandbox;
let primary;
let wt;
let foreign;
let outside;

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'big.js'), BIG);
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
}

function hook(script, filePath) {
  const r = spawnSync(process.execPath, [path.join(INDEX, script), '--json'], {
    cwd: primary,
    env: { ...process.env, CLAUDE_PROJECT_DIR: primary, UKIT_SAFE_PATCH_ADVISORY: '' },
    input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: filePath } }),
    encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

beforeAll(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-m9-')));
  primary = path.join(sandbox, 'primary');
  wt = path.join(sandbox, 'linked');
  foreign = path.join(sandbox, 'foreign');
  outside = path.join(sandbox, 'outside');
  initRepo(primary);
  git(primary, 'worktree', 'add', '-q', wt, '-b', 'wt');
  initRepo(foreign);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'x.js'), BIG);
});

afterAll(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('Safe Patch in a git-verified linked worktree', () => {
  it('backs up and verifies an Edit inside the linked worktree (was: Path escapes project root)', () => {
    const file = path.join(wt, 'big.js');
    const pre = hook('pre-edit-backup.mjs', file);
    expect(pre.err).not.toMatch(/escapes project root/);
    expect(pre.code).toBe(0);
    expect(pre.out).toMatch(/\[ukit-safe-patch\] backup=.*file=/);

    fs.writeFileSync(file, Array.from({ length: 900 }, (_, i) => `changed ${i}`).join('\n') + '\n');
    const post = hook('post-edit-verify.mjs', file);
    expect(post.err).not.toMatch(/escapes project root/);
    // delta budget is still enforced on the worktree file
    expect(post.code).toBe(2);
    expect(JSON.parse(post.out).status).toBe('blocked');
  });

  it('keeps primary-checkout behaviour unchanged', () => {
    const pre = hook('pre-edit-backup.mjs', path.join(primary, 'big.js'));
    expect(pre.code).toBe(0);
    expect(pre.out).toMatch(/file=big\.js/);
  });

  it.each(['pre-edit-backup.mjs', 'post-edit-verify.mjs'])('%s still rejects an arbitrary outside path', (script) => {
    const r = hook(script, path.join(outside, 'x.js'));
    expect(r.err).toMatch(/escapes project root/);
    expect(r.code).not.toBe(0);
  });

  it('still rejects a different repository', () => {
    const r = hook('pre-edit-backup.mjs', path.join(foreign, 'big.js'));
    expect(r.err).toMatch(/escapes project root/);
    expect(r.code).not.toBe(0);
  });

  it('still rejects a symlink inside the worktree that escapes to an outside dir', () => {
    fs.symlinkSync(outside, path.join(wt, 'escape'));
    const r = hook('pre-edit-backup.mjs', path.join(wt, 'escape', 'x.js'));
    expect(r.err).toMatch(/escapes project root/);
    expect(r.code).not.toBe(0);
  });

  it('still rejects a symlink inside the worktree that points into another repository', () => {
    fs.symlinkSync(foreign, path.join(wt, 'to-foreign'));
    const r = hook('pre-edit-backup.mjs', path.join(wt, 'to-foreign', 'big.js'));
    expect(r.err).toMatch(/escapes project root/);
    expect(r.code).not.toBe(0);
  });

  it('rejects a file symlink inside the worktree that points at an outside file', () => {
    fs.symlinkSync(path.join(outside, 'x.js'), path.join(wt, 'file-link.js'));
    const r = hook('pre-edit-backup.mjs', path.join(wt, 'file-link.js'));
    expect(r.err).toMatch(/escapes project root/);
    expect(r.code).not.toBe(0);
  });

  it('rejects targets inside the worktree .git metadata', () => {
    const r = hook('pre-edit-backup.mjs', path.join(wt, '.git'));
    expect(r.err).toMatch(/escapes project root/);
    expect(r.code).not.toBe(0);
  });
});
