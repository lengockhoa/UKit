import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { adviseOnBlock, readActiveExhaustedBreaker } from '../../template_project/.claude/ukit/runtime/block-breaker.mjs';
import { createPayloadReferenceAsync, createPayloadReference } from '../../template_project/.claude/ukit/runtime/hook-payload-store.mjs';
import { conditionalAbsenceGoal } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runner = path.join(repoRoot, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const tmpDirs = [];
const savedBreaker = process.env.UKIT_BLOCK_BREAKER;
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r2-')); tmpDirs.push(d); return d; };
afterEach(() => {
  if (savedBreaker === undefined) delete process.env.UKIT_BLOCK_BREAKER; else process.env.UKIT_BLOCK_BREAKER = savedBreaker;
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); });

describe('hook-chain-runner: malformed payload with a fail-closed gate (emit-verdict)', () => {
  function makeChain() {
    const root = mk();
    const hooks = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    const gate = path.join(hooks, 'block-dangerous.sh');
    fs.writeFileSync(gate, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    return { gate, root };
  }
  const iso = (root) => ({ cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_PROJECT_ROOT: root } });
  it('does not exit 1 (fail-open) on non-JSON payload; emits a deny verdict', () => {
    const { gate, root } = makeChain();
    const r = spawnSync(process.execPath, [runner, '--emit-verdict', 'not json', gate], { encoding: 'utf8', ...iso(root) });
    expect(r.status).not.toBe(1);
    expect(r.stdout).toContain('"permissionDecision":"deny"');
  });
  it('same for stdin payload', () => {
    const { gate, root } = makeChain();
    const r = spawnSync(process.execPath, [runner, '--emit-verdict', '-', gate], { input: '{"tool_name":', encoding: 'utf8', ...iso(root) });
    expect(r.status).not.toBe(1);
    expect(r.stdout).toContain('"permissionDecision":"deny"');
  });
});

describe('operation-evidence: conditionalAbsenceGoal Vietnamese "dùng" (use) is not "đừng" (do not)', () => {
  const target = 'abcdef12';
  it('"dùng ... xóa cron <id> nếu còn tồn tại" is a conditional-absence goal', () => {
    expect(conditionalAbsenceGoal(`dùng lệnh xóa cron ${target} nếu còn tồn tại`, target)).toBe(true);
  });
  it('"đừng xóa cron <id> nếu còn tồn tại" is still negated', () => {
    expect(conditionalAbsenceGoal(`đừng xóa cron ${target} nếu còn tồn tại`, target)).toBe(false);
  });
  it('capital "Đừng" (U+0110) is negated too', () => {
    expect(conditionalAbsenceGoal(`Đừng xóa cron ${target} nếu còn tồn tại`, target)).toBe(false);
  });
  it('plain ascii "dung xoa cron" stays negated', () => {
    expect(conditionalAbsenceGoal(`dung xoa cron ${target} neu con ton tai`, target)).toBe(false);
  });
});

describe('block-breaker: denial count is scoped to the current route task', () => {
  const sid = 'sess-1';
  const payload = { session_id: sid, tool_name: 'Edit', tool_input: {} };
  const reason = 'protected file edit refused';
  beforeEach(() => { delete process.env.UKIT_BLOCK_BREAKER; }); // vitest.config disables it globally; opt in
  const setTask = (root, id) => {
    const dir = path.join(root, '.ukit/storage/cache/route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${sid}.json`), JSON.stringify({ session_id: sid, taskInstanceId: id }));
  };
  it('2 blocks in task A then 1 in task B: no STOP directive and no exhausted breaker for B', () => {
    const root = mk();
    setTask(root, 'task-A');
    expect(adviseOnBlock({ projectRoot: root, payload, reason })).toBe('');
    expect(adviseOnBlock({ projectRoot: root, payload, reason })).toBe('');
    setTask(root, 'task-B');
    expect(adviseOnBlock({ projectRoot: root, payload, reason })).toBe('');
    expect(readActiveExhaustedBreaker({ projectRoot: root, payload })).toBeNull();
  });
  it('3 blocks inside the same task still exhaust the breaker', () => {
    const root = mk();
    setTask(root, 'task-A');
    adviseOnBlock({ projectRoot: root, payload, reason });
    adviseOnBlock({ projectRoot: root, payload, reason });
    expect(adviseOnBlock({ projectRoot: root, payload, reason })).toContain('CIRCUIT BREAKER');
    expect(readActiveExhaustedBreaker({ projectRoot: root, payload })?.taskKey).toBe('task-A');
  });
});

describe('hook-payload-store: staging that loses the deadline race leaves no orphan payload', () => {
  it('async staging that falls back to inline removes the file it later finishes writing', async () => {
    const dir = mk();
    const ref = await createPayloadReferenceAsync('x'.repeat(2_000_000), { dir, deadlineMs: 1 });
    expect(ref.mode).toBe('inline');
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toEqual([]);
  });
  it('sync file-mode reference exposes cleanupAsync like the async one', async () => {
    const dir = mk();
    const ref = createPayloadReference('x'.repeat(100_000), { dir });
    expect(ref.mode).toBe('file');
    expect(typeof ref.cleanupAsync).toBe('function');
    await ref.cleanupAsync();
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
