import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// V5-15 follow-up: session self-binding follows the hook payload's own `cwd`, not the hook process cwd.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'pre-edit-backup.mjs');

describe('worktree binding prefers payload cwd', () => {
  let repo; let root; let A; let B; const extra = [];
  const addWt = (name) => {
    const dir = `${root}-${name}`;
    repo.git(['worktree', 'add', '-q', '-b', name, dir]);
    fs.writeFileSync(path.join(dir, 'a.js'), 'x\n');
    extra.push(dir);
    return fs.realpathSync(dir);
  };
  // Process cwd is ALWAYS the main checkout; only the payload says where the session really is.
  const run = (payload) => spawnSync(process.execPath, [HOOK], {
    cwd: root, encoding: 'utf8', input: JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_SAFE_PATCH_ADVISORY: '' },
  });
  const claude = (file, cwd) => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: file }, ...(cwd ? { cwd } : {}) });
  const omp = (file, cwd) => ({ hook_event_name: 'PreToolUse', ukit_harness: 'omp', tool_name: 'edit', tool_input: { file_path: file }, session_id: 's1', ...(cwd ? { cwd } : {}) });

  beforeEach(() => {
    repo = makeGitRepo('ukit-wtp-'); root = repo.root; repo.commitFile('app.js', 'x\n', 'init');
    const d = path.join(root, '.ukit/storage/mission');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'active.json'), JSON.stringify({ v: 1, activeMissionId: `M-${Date.now().toString(36)}ab12`, sessions: {} }));
    A = addWt('a'); B = addWt('b');
  });
  afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });

  for (const [shape, mk] of [['claude', claude], ['omp', omp]]) {
    it(`${shape}: payload cwd in worktree A refuses sibling B, accepts A`, () => {
      const bad = run(mk(path.join(B, 'a.js'), A));
      expect(bad.status).toBe(1);
      expect(bad.stderr).toMatch(/Path escapes project root/);
      expect(run(mk(path.join(A, 'a.js'), A)).status).toBe(0);
    });
    it(`${shape}: no payload cwd falls back to process cwd (main checkout, unbound)`, () => {
      expect(run(mk(path.join(B, 'a.js'))).status).toBe(0);
    });
    it(`${shape}: relative/invalid payload cwd is ignored`, () => {
      expect(run(mk(path.join(B, 'a.js'), 'relative/dir')).status).toBe(0);
    });
  }
});
