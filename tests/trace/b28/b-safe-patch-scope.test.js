// @test-size medium
// Lane B2 batch 28: worktree scope reconciliation and effect ownership through the real
// pre-edit-backup hook and applySafePatch in a temp git repo with two linked worktrees —
// sibling-scope denial, bound-scope backup with real manifest rows, and the patcher owning
// the on-disk effect. Case count: 6.
import fs from 'node:fs';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import { backupIfNeeded, runBackupHook } from '../../../template_project/.claude/ukit/index/pre-edit-backup.mjs';
import { claimWorktree, recordSessionBase } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
const CLI = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'safe-patch.mjs');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmps = [];
const mk = (name) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `b28b-${name}-`)));
  tmps.push(d);
  return d;
};
const writeBytes = (root, rel, text) => {
  const p = path.join(root, rel);
  fsSync.mkdirSync(path.dirname(p), { recursive: true });
  fsSync.writeFileSync(p, text);
  return p;
};
const join = (...parts) => path.join(...parts); // no hardcoded absolute paths anywhere below

let proj; // plain project for patch/profile tests
let repo; // git project with two linked worktrees for scope tests
let wtA;
let wtB;
const SESSION = 'b28-lane-b-session';

beforeAll(() => {
  proj = mk('proj');
  repo = mk('repo');
  const g = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  g(repo, ['init', '-q']);
  g(repo, ['config', 'user.email', 'b28@example.test']);
  g(repo, ['config', 'user.name', 'b28']);
  fsSync.writeFileSync(path.join(repo, 'seed.txt'), 'seed\n');
  g(repo, ['add', '.']);
  g(repo, ['commit', '-qm', 'init']);
  wtA = join(repo, '..', 'wtA');
  wtB = join(repo, '..', 'wtB');
  g(repo, ['worktree', 'add', '-q', '-b', 'b28-a', String(wtA)]);
  g(repo, ['worktree', 'add', '-q', '-b', 'b28-b', String(wtB)]);
  // Real product state (the same writers the hooks use) binds wtA to the session.
  expect(recordSessionBase(repo, SESSION)).toBeTruthy();
  expect(claimWorktree({ projectRoot: repo, sessionKey: SESSION, worktree: wtA })).toMatchObject({ claimed: true });
});

afterAll(() => {
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

const patch = (overrides) => applySafePatch({ projectRoot: proj, ...overrides });
const expectError = async (promise, fragment) => {
  let message = '';
  try {
    await promise;
  } catch (error) {
    message = String(error?.message || error);
  }
  expect(message).toContain(fragment);
  return message;
};

describe('B2: the patcher owns the persistent effect (V5-18:195)', () => {
  it('after the patch the disk holds only the new text and the reported hashes match real bytes: disk-effect-owned', async () => {
    const rel = 'owned.txt';
    writeBytes(proj, rel, 'old value\nkeep me\n');
    const beforeBytes = fsSync.readFileSync(join(proj, rel));
    const res = await patch({ filePath: rel, anchor: 'keep me', oldString: 'old value', newString: 'new value' });
    const raw = fsSync.readFileSync(join(proj, rel), 'utf8');
    expect(raw).toContain('new value');
    expect(raw).not.toContain('old value');
    expect(raw).toContain('keep me');
    expect(res.file).toBe(rel);
    expect(res.anchor).toBe('keep me');
    expect(res.sha256.before).toBe(sha(beforeBytes));
    expect(res.sha256.after).toBe(sha(fsSync.readFileSync(join(proj, rel))));
    expect(res.before.profile.sha256).toBe(res.sha256.before);
    expect(typeof res.after.profile.newline).toBe('string');
    expect(res.status).toBe('patched');
  });

  it('the caller-provided snapshot hash guards the effect: a mid-flight write by another writer is refused: digest-guard-owned', async () => {
    const rel = 'guarded.txt';
    writeBytes(proj, rel, 'guard me\n');
    let caught = null;
    try {
      await patch({
        filePath: rel,
        anchor: 'guard me',
        oldString: 'guard me',
        newString: 'patched',
        beforeCommit: () => {
          fsSync.writeFileSync(join(proj, rel), 'intruder wrote\n');
        },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught?.message).toBe('Stale snapshot: file changed while the patch was being prepared; re-read before patching.');
    expect(fsSync.readFileSync(join(proj, rel), 'utf8')).toBe('intruder wrote\n');
  });
});
describe('B2: scope reconciliation before results are used (V5-16:077) and caller contract (V5-18:196)', () => {
  it('a task bound to wtA that targets a sibling worktree is denied by the real hook and no backup is produced: sibling-scope-denied', async () => {
    writeBytes(wtB, 'scripts/app.js', 'const port = 1;\n');
    const out = await runBackupHook({
      projectRoot: repo,
      payloadText: JSON.stringify({ tool_name: 'Edit', file_path: join(wtB, 'scripts', 'app.js'), session_id: SESSION }),
    });
    expect(out.code).toBe(1);
    expect(out.deny).toBe(true);
    const decision = JSON.parse(out.stdout).hookSpecificOutput;
    expect(decision.permissionDecision).toBe('deny');
    expect(decision.permissionDecisionReason).toContain('sibling worktree');
    expect(decision.permissionDecisionReason).toContain(wtB);
    expect(fsSync.existsSync(join(repo, '.ukit', 'storage', 'backups'))).toBe(false);
  });

  it('the same bound task targeting its own allocated worktree is backed up with real profile rows: bound-scope-reconciled', async () => {
    const rel = join('scripts', 'app.js');
    writeBytes(wtA, rel, 'const port = 2;\n');
    const originalBytes = fsSync.readFileSync(join(wtA, rel));
    const res = await backupIfNeeded({
      projectRoot: repo,
      payload: { tool_name: 'Edit', file_path: join(wtA, 'scripts', 'app.js'), session_id: SESSION },
    });
    expect(res.status).toBe('backed-up');
    expect(res.event).toBe('pre-edit');
    expect(res.riskLabels).toContain('shared-risk');
    expect(res.beforeHash).toBe(sha(originalBytes));
    // key is the project-root-relative identity: the worktree copy never collides with a primary copy of the same path
    expect(res.file).toBe('../wtA/scripts/app.js');
    expect(res.file).not.toBe('scripts/app.js');
    const rollbackBytes = fsSync.readFileSync(join(repo, res.rollbackPath));
    expect(sha(rollbackBytes)).toBe(sha(originalBytes));
    const sessionDirs = fsSync.readdirSync(join(repo, '.ukit', 'storage', 'backups'));
    expect(sessionDirs.length).toBeGreaterThan(0);
    const manifestPath = join(repo, '.ukit', 'storage', 'backups', sessionDirs[0], 'manifest.jsonl');
    const rows = fsSync.readFileSync(manifestPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const row = rows.find((r) => r.file === res.file);
    expect(row).toMatchObject({ event: 'pre-edit', tool: 'Edit' });
    expect(row.profile.newline).toBe('LF');
    expect(row.riskLabels).toContain('shared-risk');
  });

  it('a low-risk unbound file in the primary root is skipped, and the patch keeps caller-visible semantics: caller-contract-preserved', async () => {
    writeBytes(repo, 'notes/plain.txt', 'hello\n');
    const skipped = await backupIfNeeded({ projectRoot: repo, payload: { tool_name: 'Write', file_path: 'notes/plain.txt' } });
    expect(skipped).toMatchObject({ status: 'skipped', reason: 'low-risk', file: 'notes/plain.txt' });

    writeBytes(repo, 'notes/patched.txt', 'caller sees this\n');
    const res = await applySafePatch({ projectRoot: repo, filePath: 'notes/patched.txt', anchor: 'caller sees this', oldString: 'caller sees this', newString: 'caller sees THIS' });
    expect(Object.keys(res).sort()).toEqual(['after', 'anchor', 'before', 'command', 'evidenceOwner', 'file', 'sha256', 'status'].sort());
    expect(res.status).toBe('patched');
    expect(res.file).toBe('notes/patched.txt');
    expect(res.command).toContain('safe-patch --file notes/patched.txt');
    const { engineOf } = await import('../../../template_project/.claude/ukit/runtime/mission/evidence.mjs');
    expect(res.evidenceOwner.engine).toBe(engineOf());
    expect(res.evidenceOwner.engine).toBeTypeOf('string');
    expect(res.after.profile.sha256).toBe(sha(fsSync.readFileSync(join(repo, 'notes', 'patched.txt'))));
    expect(fsSync.readFileSync(join(repo, 'notes', 'patched.txt'), 'utf8')).toBe('caller sees THIS\n');
  });
});