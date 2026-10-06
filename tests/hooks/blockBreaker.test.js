// Respawn circuit breaker (4vn 2026-10-05: ~140 handoff-planner respawns after the same
// PreToolUse refusal). The Nth identical block must tell the model to stop and report verbatim;
// it stays advisory (verdict unchanged), configurable, and fail-open.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adviseOnBlock, normalizeBlockReason } from '../../template_project/.claude/ukit/runtime/block-breaker.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');

let dir;
let gate;
beforeEach(() => {
  delete process.env.UKIT_BLOCK_BREAKER; // vitest.config disables the breaker globally; this suite opts in
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'block-breaker-')));
  fs.mkdirSync(path.join(dir, '.claude/hooks'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true }); // installed-workspace marker
  gate = path.join(dir, '.claude/hooks/handoff-model-guard.sh'); // a FAIL_CLOSED basename
  fs.writeFileSync(gate, '#!/usr/bin/env bash\ncat >/dev/null\necho "BLOCKED (guard): path \'$REASON_PATH\' is not editable here." >&2\nexit 2\n', { mode: 0o755 });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function fire({ sid = 's1', event = 'PreToolUse', reasonPath = '/a/b.md', env = {} } = {}) {
  const r = spawnSync('node', [RUNNER, '--emit-verdict', '-', gate], {
    input: JSON.stringify({ session_id: sid, hook_event_name: event, tool_name: 'Write', tool_input: { file_path: '/x' }, cwd: dir }),
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, UKIT_BLOCK_BREAKER: '1', REASON_PATH: reasonPath, ...env },
  });
  return { status: r.status, stderr: r.stderr };
}

describe('block circuit breaker', () => {
  it('3rd identical block (paths normalized) gets the stop-and-report directive; verdict stays exit 2', () => {
    const a = fire({ reasonPath: '/a/1.md' });
    const b = fire({ reasonPath: '/b/2.md' });
    const c = fire({ reasonPath: '/c/3.md' });
    expect([a.status, b.status, c.status]).toEqual([2, 2, 2]);
    expect(a.stderr).not.toContain('CIRCUIT BREAKER');
    expect(b.stderr).not.toContain('CIRCUIT BREAKER');
    expect(c.stderr).toContain('UKIT CIRCUIT BREAKER');
    expect(c.stderr).toContain('VERBATIM');
    expect(c.stderr).toContain('BLOCKED (guard)'); // original reason is preserved
  });

  it('different sessions and different reasons do not share a counter', () => {
    fire({ sid: 'a' }); fire({ sid: 'a' });
    expect(fire({ sid: 'b' }).stderr).not.toContain('CIRCUIT BREAKER');
    const state = JSON.parse(fs.readFileSync(path.join(dir, '.ukit/storage/cache/block-breaker.json'), 'utf8'));
    expect(Object.keys(state.sessions).sort()).toEqual(['a', 'b']);
  });

  it('non-PreToolUse blocks are not counted', () => {
    for (let i = 0; i < 4; i += 1) expect(fire({ event: 'Stop' }).stderr).not.toContain('CIRCUIT BREAKER');
  });

  it('off-switch: config blockBreaker.enabled=false and env UKIT_BLOCK_BREAKER=0', () => {
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({ blockBreaker: { enabled: false } }));
    for (let i = 0; i < 4; i += 1) expect(fire().stderr).not.toContain('CIRCUIT BREAKER');
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({ blockBreaker: { threshold: 2 } }));
    fs.rmSync(path.join(dir, '.ukit/storage/cache'), { recursive: true, force: true });
    for (let i = 0; i < 4; i += 1) expect(fire({ env: { UKIT_BLOCK_BREAKER: '0' } }).stderr).not.toContain('CIRCUIT BREAKER');
  });

  it('configurable threshold', () => {
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({ blockBreaker: { threshold: 2 } }));
    fire();
    expect(fire().stderr).toContain('UKIT CIRCUIT BREAKER');
  });

  it('fail-open: unwritable state surfaces a visible note and never throws', () => {
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit/storage/cache'), 'a file where a directory is needed');
    const out = adviseOnBlock({ projectRoot: dir, payload: { session_id: 's' }, reason: 'BLOCKED x' });
    expect(out).toContain('block-breaker unavailable');
    expect(fire().status).toBe(2);
  });

  it('does nothing (and creates nothing) outside an installed UKit workspace or without a session id', () => {
    fs.rmSync(path.join(dir, '.ukit'), { recursive: true, force: true });
    for (let i = 0; i < 4; i += 1) {
      expect(adviseOnBlock({ projectRoot: dir, payload: { session_id: 's' }, reason: 'BLOCKED x' })).toBe('');
    }
    expect(fs.existsSync(path.join(dir, '.ukit'))).toBe(false);
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    for (let i = 0; i < 4; i += 1) expect(adviseOnBlock({ projectRoot: dir, payload: {}, reason: 'BLOCKED x' })).toBe('');
  });

  it('window expiry resets the counter; normalizer collapses paths/ids/numbers', () => {
    const t0 = 1_000_000;
    const args = { projectRoot: dir, payload: { session_id: 's' }, reason: 'BLOCKED path /x/1 not editable' };
    adviseOnBlock({ ...args, now: t0 });
    adviseOnBlock({ ...args, now: t0 + 1000 });
    expect(adviseOnBlock({ ...args, now: t0 + 31 * 60_000 })).toBe('');
    expect(normalizeBlockReason("path '/a/b' agent-a1b2c3 at 12")).toBe(normalizeBlockReason("path '/z' agent-ffff at 99"));
  });
});
