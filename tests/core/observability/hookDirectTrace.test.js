import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const TEL = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-telemetry.mjs');
const dirs = [];
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v519d-')); dirs.push(d); return d; }
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

function seed(root) {
  const m = path.join(root, '.ukit/storage/mission');
  fs.mkdirSync(path.join(m, 'M-1'), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', sessions: { s1: { missionId: 'M-1' } } }));
  fs.writeFileSync(path.join(m, 'M-1/goal-fold.json'), JSON.stringify({ goalId: 'G-7' }));
}

function finish(root, payload, env = {}) {
  const input = path.join(root, 'in.json');
  fs.writeFileSync(input, JSON.stringify(payload));
  return spawnSync(process.execPath, [TEL, '--finish'], {
    encoding: 'utf8', timeout: 30000,
    env: { ...process.env, PROJECT_ROOT: root, UKIT_INPUT_FILE: input, UKIT_TEL_START_MS: String(Date.now() - 5), UKIT_TEL_HOOK: 'direct.sh', UKIT_TEL_RC: '0', ...env },
  });
}
const rows = (root, s) => fs.readFileSync(path.join(root, `.ukit/storage/cache/hook-latency/${s}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

describe('direct hook rows carry the goal trace (V5-19)', () => {
  it('stamps traceId/spanId/goalId, no parentSpanId, and no payload body', () => {
    const root = tmp(); seed(root);
    const r = finish(root, { session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash', prompt: 'SECRET-PROMPT-BODY' });
    expect(r.stderr).toBe('');
    const [row] = rows(root, 's1');
    expect(row.traceId).toMatch(/^trace-/);
    expect(row.spanId).toMatch(/^span-/);
    expect(row.goalId).toBe('G-7');
    expect(row).not.toHaveProperty('parentSpanId');
    expect(JSON.stringify(row)).not.toContain('SECRET-PROMPT-BODY');
  });
  it('shares the trace id across two direct hooks of one session', () => {
    const root = tmp(); seed(root);
    finish(root, { session_id: 's1', hook_event_name: 'PreToolUse' });
    finish(root, { session_id: 's1', hook_event_name: 'PostToolUse' }, { UKIT_TEL_HOOK: 'other.sh' });
    const rs = rows(root, 's1');
    expect(rs).toHaveLength(2);
    expect(rs[0].traceId).toBe(rs[1].traceId);
    expect(rs[0].spanId).not.toBe(rs[1].spanId);
  });
  it('fail-open: corrupt mission pointer still records a row without goal, exit 0', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, '.ukit/storage/mission'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/mission/active.json'), '{not json');
    const r = finish(root, { session_id: 's9', hook_event_name: 'Stop' });
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('');
    const [row] = rows(root, 's9');
    expect(row.traceId).toMatch(/^trace-/);
    expect(row).not.toHaveProperty('goalId');
  });
});
