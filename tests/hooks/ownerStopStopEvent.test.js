// (D) An owner STOP blocks new dispatch at PreToolUse but never blocks the Stop event itself.
// (E) pending/unverified work state on Stop returns no block.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { runHook as ownerStopGate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const HOOKS = path.join(ROOT, 'template_project/.claude/hooks');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

function project(extra) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-d-')));
  dirs.push(root);
  const dir = path.join(root, '.ukit/storage/cache/route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'S.json'), JSON.stringify({ sessionId: 'S', taskInstanceId: 't-S', ...extra }));
  return root;
}
const blocks = (r) => r.status === 2 || /"decision"\s*:\s*"block"|"continue"\s*:\s*false/.test(r.stdout || '');
const stopPayload = (event) => JSON.stringify({ hook_event_name: event, session_id: 'S', stop_hook_active: false, transcript_path: '/nonexistent' });
const STOP_HOOKS = ['completion-gate.sh', 'task-watchdog.sh', 'session-episode.sh', 'handoff-resume.sh', 'record-execution.sh', 'skill-router.sh'];
const runAll = (root, event) => STOP_HOOKS.map((h) => {
  const r = spawnSync('bash', [path.join(HOOKS, h)], { cwd: root, input: stopPayload(event), encoding: 'utf8', timeout: 30000, env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  return { h, r };
});

describe('(D) owner STOP: dispatch blocked, Stop event not', () => {
  const stopped = { ownerControl: { kind: 'stop', sessionId: 'S', ts: 1 } };
  it('blocks a new tool start for the stopped session', async () => {
    const root = project(stopped);
    const r = await ownerStopGate({ projectRoot: root, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { tool_name: 'Agent', tool_input: { prompt: 'x' }, session_id: 'S' } });
    expect(r.code).toBe(2);
  });
  it.each(['Stop', 'SubagentStop'])('%s event under owner STOP: owner-stop-gate and Stop-capable hooks do not block', async (event) => {
    const root = project(stopped);
    const gate = await ownerStopGate({ projectRoot: root, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { hook_event_name: event, session_id: 'S' } });
    expect(gate.code).toBe(0);
    for (const { h, r } of runAll(root, event)) expect(blocks(r), `${h}/${event} status=${r.status}`).toBe(false);
  });
});

describe('(E) pending mission / unverified work does not block Stop', () => {
  it.each(['Stop', 'SubagentStop'])('%s with an unverified mutating contract returns no block', (event) => {
    const root = project({ routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'implement', completionRule: 'verified-write' } } });
    fs.mkdirSync(path.join(root, '.ukit/storage/missions'), { recursive: true });
    for (const { h, r } of runAll(root, event)) expect(blocks(r), `${h}/${event} status=${r.status}`).toBe(false);
  });
});
