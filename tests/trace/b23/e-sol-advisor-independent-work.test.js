// @test-size medium
// b23 lane E: Sol advisor reporting (live observation vs replay; advice cannot grant effects) and eligible independent work proceeding while the
// reviewer is unavailable, bounded by a REAL journal STOP (capture hook, no ownerStop stub). Fake `codex` on PATH. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { goalStatus, dispatchEnd } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a }) + '\\n');
  if (process.env.FAKE_STDERR) { process.stderr.write(process.env.FAKE_STDERR); process.exit(1); }
  fs.writeFileSync(val('-o'), JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;
const SID = 'owner-sol';
let tmp; let saved; let log;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b23e-sol-')));
  fs.mkdirSync(path.join(tmp, 'bin')); fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src')); fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  log = path.join(os.tmpdir(), `b23e-sol-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.FAKE_STDERR; delete process.env.UKIT_SOL_ADVISOR;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); });
const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []);
const ask = () => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?' });
const hook = (payload) => runHook({ projectRoot: tmp, deadlineMs: 6000, env: {}, payload: { session_id: SID, ...payload } });
const say = (prompt) => hook({ hook_event_name: 'UserPromptSubmit', prompt });
const agent = (id) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `review ${id}`, prompt: `Review module ${id}.`, subagent_type: 'general', run_in_background: true } });
const denied = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch { return false; } };
const mid = () => readActive(tmp).activeMissionId;
const statusOf = (id) => goalStatus(tmp, mid(), SID).dispatches.find((d) => d.toolUseId === id)?.status;

describe('reviewer advice reporting and independent work', () => {
  it('[V5-07:388] a live reviewer answer is labelled as a live observation with its call id, an unchanged re-ask is labelled a replay of that same recorded call with no new model call, and both say advice cannot grant an effect or replace accepted evidence', async () => {
    const live = await ask();
    expect(live.status).toBe('done'); expect(live.cached).toBeUndefined();
    const replay = await ask();
    expect(replay.cached).toBe(true);
    expect(calls()).toHaveLength(1); // only the first was a model call
    const tl = adv.renderAdvice(live); const tr = adv.renderAdvice(replay);
    expect(tl).toContain(`live observation: model call ${live.callId}`);
    expect(tl).not.toMatch(/replay|cached/);
    expect(tr).toContain(`replay of recorded call ${live.callId}`);
    expect(tr).toContain('no new model call');
    expect(tr).not.toContain('live observation');
    for (const t of [tl, tr]) expect(t).toContain('cannot grant an effect or replace accepted evidence');
  });

  it('[V5-07:387] with the reviewer unavailable eligible independent work is admitted, runs and completes; after a real owner STOP neither advice nor new work starts; after the owner resumes both work again', async () => {
    await say('Review every module of the reports service.');
    process.env.FAKE_STDERR = 'Error: 429 rate limit / quota exceeded';
    const un = await ask();
    expect(un).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(adv.renderAdvice(un)).toMatch(/NOT approval — continue the independent work/);
    // independent work proceeds without the reviewer
    expect(denied(await agent('w1'))).toBe(false);
    expect(statusOf('w1')).toBe('running');
    expect((await dispatchEnd({ projectRoot: tmp, missionId: mid(), toolUseId: 'w1', sessionKey: SID, status: 'completed', force: true })).ok).toBe(true); // a background worker's real completion notice
    expect(statusOf('w1')).toBe('completed');
    // owner STOP (journal, not a stub): advisor refuses with no model call, work is fenced
    delete process.env.FAKE_STDERR;
    const before = calls().length;
    await say('dừng lại');
    expect(await ask()).toMatchObject({ status: 'failed', reason: 'owner-stop: the user said STOP — no new advisor work' });
    expect(calls()).toHaveLength(before);
    expect(denied(await agent('w2'))).toBe(true);
    expect(String((await gate({ projectRoot: tmp, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: SID, tool_name: 'Agent', tool_input: {} } }))?.stdout || '')).toContain('deny');
    // owner resumes: advice and independent work are eligible again
    await say('tiếp tục');
    expect((await ask()).status).toBe('done');
    expect(denied(await agent('w3'))).toBe(false);
    expect(statusOf('w3')).toBe('running');
  });
});
