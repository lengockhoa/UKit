// V5-07 wave-6 proofs: the real sol-review.mjs CLI entry point (child process, fake codex on PATH) binds to the active Goal.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeWorld, RT, advice, item } from './w62SolHarness.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const SID = 'cli-sess';
const CLI = path.join(RT, 'sol-review.mjs');
let w; let tmp; let missionId;
beforeEach(async () => {
  w = makeWorld('cli'); tmp = w.tmp;
  ({ missionId } = ensureMission({ projectRoot: tmp, sessionKey: SID }));
  const hook = (payload) => runHook({ projectRoot: tmp, deadlineMs: 3000, payload: { session_id: SID, ...payload } });
  await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' });
  await hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
});
afterEach(() => w.cleanup());

const cli = (args, env = {}) => {
  const e = { ...process.env, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude', ...env };
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', tmp], { env: e, encoding: 'utf8', timeout: 30000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not json */ }
  return { ...r, json };
};
const goal = () => goalStatus(tmp, missionId, SID);

describe('sol-review CLI advise through the real entry point', () => {
  // V5-07 #402 #48 #79 #109 #231
  it('the command runs codex exec once and returns structured advice with a call id', () => {
    advice([item('Missing null check in parse')]);
    const r = cli(['advise', '--question', 'Is parse safe?', '--stage', 'testing', '--json']);
    expect(r.status).toBe(0);
    expect(r.json).toMatchObject({ status: 'done', assessment: 'adjust' });
    expect(r.json.items[0].id).toMatch(/^F-[0-9a-f]{8}$/);
    expect(r.json.callId).toMatch(/^adv-/);
    expect(w.calls()).toHaveLength(1);
    expect(w.calls()[0].argv[0]).toBe('exec');
  });

  // V5-07 #44 #243 #245
  it('two review calls (a nested follow-up) record work on the same original Goal id', () => {
    const before = goal();
    expect(before.workTotal).toBe(0);
    cli(['advise', '--question', 'first look', '--stage', 'planning', '--json']);
    cli(['advise', '--question', 'nested follow-up look', '--stage', 'review', '--json']);
    const g = goal();
    expect(g.goalId).toBe(before.goalId);
    expect(g.workTotal).toBe(2);
    expect(g.work.map((x) => x.stage)).toEqual(['planning', 'review']);
    expect(g.work.every((x) => x.kind === 'sol' && x.goalId === before.goalId)).toBe(true);
  });

  // V5-07 #243 #377
  it('the recorded goal work carries the observed operation: outcome and finding counts', () => {
    advice([item('Unsafe path join', 'critical'), item('Rename helper', 'minor')]);
    cli(['advise', '--question', 'check it', '--stage', 'review', '--json']);
    const wk = goal().work[0];
    expect(wk.outcome).toBe('adjust');
    expect(wk.counts).toMatchObject({ total: 2, critical: 1, minor: 1 });
    expect(wk.stage).toBe('review');
  });

  // V5-07 #44
  it('an unverified caller without the host session id never records work on the session Goal', () => {
    const r = cli(['advise', '--question', 'anonymous', '--json'], { CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', UKIT_HARNESS: '' });
    expect(r.json.status).toBe('done');
    expect(goal().workTotal).toBe(0);
  });

  // V5-07 #164 #380
  it('an unavailable reviewer exits non-zero with its reason code and still records the attempt as goal work', () => {
    const r = cli(['advise', '--question', 'try', '--json'], { FAKE_MODE: 'quota' });
    expect(r.status).toBe(3);
    expect(r.json).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(goal().work[0]).toMatchObject({ kind: 'sol', outcome: 'unavailable' });
  });

  // V5-07 #316 #339
  it('status shows reviewer state, timing and gate none in advisor mode for the normal workflow', () => {
    const r = cli(['status']);
    expect(r.json).toMatchObject({ status: 'status', mode: 'advisor', gate: 'none', reviewer: { state: 'idle' } });
    expect(r.json.timing).toMatchObject({ reviewMs: null, totalMs: null });
  });

  // V5-07 #249 #44
  it('a session id that is not the host session is refused before any codex call', () => {
    const r = cli(['advise', '--question', 'q', '--session', 'someone-else', '--json']);
    expect(r.status).toBe(2);
    expect(r.json).toMatchObject({ status: 'usage', reason: expect.stringMatching(/session-mismatch/) });
    expect(w.calls()).toHaveLength(0);
  });

  // V5-07 #409 #432
  it('duplicate invocation with an unchanged question does not duplicate the model call', () => {
    cli(['advise', '--question', 'same q', '--json']);
    const again = cli(['advise', '--question', 'same q', '--json']);
    expect(again.json.cached).toBe(true);
    expect(w.calls()).toHaveLength(1);
  });
});
