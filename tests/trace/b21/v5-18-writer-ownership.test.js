// b21 lane 6 — V5-18 concurrent writer ownership, snapshot identity and owner STOP/permission before an edit.
// Real product code: the safe-patch CLI/API and the owner-stop PreToolUse gate fed by the real mission capture hook.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SAFE_PATCH = path.join(ROOT, 'template_project/.claude/ukit/index/safe-patch.mjs');
const { applySafePatch } = await import(SAFE_PATCH);
const { runHook, OWNER_STOP_REASON } = await import(path.join(ROOT, 'template_project/.claude/hooks/owner-stop-gate.mjs'));
const { captureStep } = await import(path.join(ROOT, 'template_project/.claude/ukit/runtime/mission/hooks.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21l6-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
afterEach(cleanRoots);
const mk = (content) => {
  const d = path.join(base, `p${n++}`);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 't.js'), content);
  return d;
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const read = (d) => fs.readFileSync(path.join(d, 't.js'), 'utf8');
const cli = (d, args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [SAFE_PATCH, '--file', 't.js', ...args], { cwd: d, env: { ...process.env, CLAUDE_PROJECT_DIR: d } });
  let stdout = ''; let stderr = '';
  child.stdout.on('data', (b) => { stdout += b; });
  child.stderr.on('data', (b) => { stderr += b; });
  child.on('close', (code) => resolve({ code, stdout, stderr }));
});

describe('V5-18 conflicting writers on one file', () => {
  it('[V5-18:144] [V5-18:199] two writer processes holding the same snapshot: exactly one wins, the other is rejected as a stale snapshot and its edit never lands', async () => {
    const d = mk('const a = 1;\nconst b = 2;\n');
    const snap = sha(fs.readFileSync(path.join(d, 't.js')));
    const [x, y] = await Promise.all([
      cli(d, ['--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 10', '--expect-sha', snap]),
      cli(d, ['--anchor', 'const b', '--old', 'b = 2', '--new', 'b = 20', '--expect-sha', snap]),
    ]);
    const codes = [x.code, y.code].sort();
    expect(codes).toEqual([0, 1]);
    const loser = x.code === 1 ? x : y;
    expect(loser.stderr).toContain('[ukit:safe-patch] ERROR: Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    const after = read(d);
    expect([`const a = 10;\nconst b = 2;\n`, `const a = 1;\nconst b = 20;\n`]).toContain(after);
  });

  it('[V5-18:144] writers without a snapshot claim are reconciled under the file lock: disjoint edits both land, an overlapping edit is refused by occurrence count', async () => {
    const d = mk('const a = 1;\nconst b = 2;\n');
    const [x, y] = await Promise.all([
      cli(d, ['--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 10']),
      cli(d, ['--anchor', 'const b', '--old', 'b = 2', '--new', 'b = 20']),
    ]);
    expect([x.code, y.code]).toEqual([0, 0]);
    expect(read(d)).toBe('const a = 10;\nconst b = 20;\n');
    // two writers rewriting the same text: the second re-reads the winner's bytes and is refused, nothing doubled
    const e = mk('const a = 1;\n');
    const [p, q] = await Promise.all([
      cli(e, ['--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 5']),
      cli(e, ['--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 7']),
    ]);
    expect([p.code, q.code].sort()).toEqual([0, 1]);
    const lost = p.code === 1 ? p : q;
    expect(lost.stderr).toMatch(/Anchor is (not-found|ambiguous)|Patch old text occurrence is 0; expected exactly 1\./);
    expect(['const a = 5;\n', 'const a = 7;\n']).toContain(read(e));
  });

  it('[V5-18:197] the existing per-file writer scope refuses a nested patch on the same file in the same process without writing', async () => {
    const d = mk('const a = 1;\nconst b = 2;\n');
    let nested;
    await applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 2',
      beforeCommit: async () => {
        nested = await applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const b', oldString: 'b = 2', newString: 'b = 9' }).then(() => 'ok', (err) => err.message);
      } });
    expect(nested).toBe('A safe patch on t.js is already running in this process; nothing was written.');
    expect(read(d)).toBe('const a = 2;\nconst b = 2;\n');
  });
});

describe('V5-18 permission and owner STOP before an effectful edit', () => {
  it('[V5-18:182] file permission is preserved: an executable keeps its mode after a patch, a read-only file is refused and its bytes stay unchanged', async () => {
    const d = mk('#!/bin/sh\necho one\n');
    const f = path.join(d, 't.js');
    fs.chmodSync(f, 0o755);
    await applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'echo one', oldString: 'one', newString: 'two' });
    expect(fs.statSync(f).mode & 0o777).toBe(0o755);
    expect(read(d)).toBe('#!/bin/sh\necho two\n');
    if (typeof process.getuid === 'function' && process.getuid() === 0) return; // root bypasses file modes
    fs.chmodSync(f, 0o444);
    try {
      await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'echo two', oldString: 'two', newString: 'three' })).rejects.toMatchObject({ code: 'EACCES' });
      expect(read(d)).toBe('#!/bin/sh\necho two\n');
      expect(fs.statSync(f).mode & 0o777).toBe(0o444);
    } finally { fs.chmodSync(f, 0o644); }
  });

  it('[V5-18:182] an owner STOP captured by the prompt hook denies the next Edit before it starts; the same Edit is allowed before the STOP and in an unrelated session', async () => {
    const c = await setup('stop-sess');
    const edit = (sid, env = {}) => runHook({ projectRoot: c.projectRoot, env, payload: { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Edit', tool_input: { file_path: 'a.js' } } });
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'Fix the parser bug in a.js', session_id: c.sessionKey } });
    expect(await edit(c.sessionKey)).toEqual({ code: 0, stdout: '', stderr: '' });
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'dừng lại', session_id: c.sessionKey } });
    const denied = await edit(c.sessionKey);
    expect(JSON.parse(denied.stdout).hookSpecificOutput).toEqual({ hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: OWNER_STOP_REASON });
    expect(denied.code).toBe(0);
    expect((await edit(c.sessionKey, { UKIT_HOOK_CHAIN_RUNNER: '1' })).code).toBe(2);
    // a session that is not bound to the stopped mission is not blocked
    expect(await edit('unrelated-session')).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});
