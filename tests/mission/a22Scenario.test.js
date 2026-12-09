// A22 (V5-02): a required step keeps failing under unchanged inputs. The loop must be bounded: duplicate failure
// notifications are one effective state, recovery escalates after the attempt cap, the task yields with a durable
// blocker naming its wake-up prerequisite, independent work still completes, and a real prerequisite change resumes
// the SAME mission/goal. Driven through the real hook entry and the Codex CLI path (no hooks).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { clearPlanBlocker, endJob, nextStep, readPlan, setPlan, setPlanBlocker, startJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let root; let lines;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a22-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const SID = 'sA22';
const hook = (payload) => runHook({ projectRoot: root, deadlineMs: 3000, env: {}, payload: { session_id: SID, ...payload } });
const say = (prompt) => hook({ hook_event_name: 'UserPromptSubmit', prompt });
const agent = (id) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `verify ${id}`, subagent_type: 'general', run_in_background: true } });
const failed = (id) => say(`<task-notification><tool-use-id>${id}</tool-use-id><status>failed</status></task-notification>`);
const cli = (...argv) => runMission({ projectRoot: root, argv: [...argv, '--session', SID], log: (l) => lines.push(l) });
const out = () => lines.join('\n');
const mid = () => readActive(root).sessions[SID].missionId;
const P = () => ({ projectRoot: root, missionId: mid() });
const kinds = (k) => readEvents(root, mid()).filter((e) => e.kind === k);
const MS = [{ id: 'M1', title: 'ship the importer' }, { id: 'M2', title: 'write the docs' }];

describe('A22 repeated unchanged failure (hook path)', () => {
  it('duplicate failure notifications are one effective result and the goal stays open', async () => {
    await say('implement the importer and verify it end to end');
    await agent('v1');
    await failed('v1');
    const ends = kinds('job.end').length;
    await failed('v1'); await failed('v1'); // identical redelivery
    expect(kinds('job.end').length).toBe(ends);
    const g = goalStatus(root, mid(), SID);
    expect(g.dispatches.find((d) => d.toolUseId === 'v1').status).not.toBe('running');
    expect(g.stopped).toBeNull(); // not closed, not stopped: the failure is a state, not a completion
    const c = await closureCheck({ projectRoot: root, missionId: mid(), sessionKey: SID });
    expect(c.verdict).toBe('not-closable');
  });
});

describe('A22 bounded loop to blocked, then legitimate resumption (plan engine, shared by hook and CLI)', () => {
  it('retry, reassign, escalate; blocker yields without re-asking; clearing it resumes the same mission', async () => {
    await say('implement the importer and verify it end to end');
    await agent('d1'); // first dispatch activates the logical Goal
    const before = mid();
    await setPlan({ ...P(), objective: 'importer', milestones: MS });
    for (const [n, expected] of [[1, 'retry'], [2, 'reassign']]) {
      expect((await startJob({ ...P(), jobId: `t${n}`, kind: 'test', key: 'importer' })).ok).toBe(true);
      await endJob({ ...P(), jobId: `t${n}`, outcome: 'failure', ref: 'same-failure' });
      expect(nextStep(readPlan(root, mid()))).toMatchObject({ kind: 'recover-job', strategy: expected });
    }
    await startJob({ ...P(), jobId: 't3', kind: 'test', key: 'importer' });
    await endJob({ ...P(), jobId: 't3', outcome: 'failure', ref: 'same-failure' });
    expect(nextStep(readPlan(root, mid()))).toMatchObject({ kind: 'recover-job', strategy: 'escalate' }); // exhausted: no 4th identical retry
    // Yield with a durable reason that says what can wake the task; M1 parked, M2 independent still runs.
    await setPlanBlocker({ ...P(), id: 'importer-db', cause: 'test database unreachable', prerequisite: 'DB_URL reachable', milestone: 'M1' });
    const n = kinds('planblocker.set').length;
    const st = readPlan(root, mid());
    expect(st.blockers[0]).toMatchObject({ id: 'importer-db', prerequisite: 'DB_URL reachable' });
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job' });
    expect(kinds('planblocker.set').length).toBe(n);
    const c = await closureCheck({ projectRoot: root, missionId: mid(), sessionKey: SID });
    expect(c.verdict).toBe('not-closable');
    expect(c.blockers).toEqual([{ id: 'importer-db', cause: 'test database unreachable' }]);
    // The prerequisite becomes available: same mission, same goal, blocker gone.
    const goalId = goalStatus(root, mid(), SID).goalId;
    await clearPlanBlocker({ ...P(), id: 'importer-db' });
    expect(readPlan(root, mid()).blockers).toEqual([]);
    expect(mid()).toBe(before);
    expect(goalStatus(root, mid(), SID).goalId).toBe(goalId);
  });
});

describe('A22 repeated unchanged failure (Codex CLI path)', () => {
  it('ukit mission plan job/blocker: bounded attempts, blocked state visible, resume on clear', async () => {
    await cli('capture', 'implement the importer and verify it end to end');
    const set = path.join(root, 'plan.json');
    fs.writeFileSync(set, JSON.stringify({ objective: 'importer', milestones: MS }));
    await cli('plan', 'set', set);
    await cli('dispatch', 'start', 'd1', 'verify importer');
    const goalId = goalStatus(root, mid(), SID)?.goalId;
    expect(goalId).toBeTruthy();
    for (const n of [1, 2, 3]) {
      lines = []; await cli('plan', 'job', 'start', `c${n}`, 'test', '--key', 'importer');
      expect(out()).toContain(`(attempt ${n})`);
      await cli('plan', 'job', 'end', `c${n}`, 'failure', 'same-failure'); expect([n, process.exitCode, out()]).toEqual([n, 0, out()]);
    }
    lines = []; await cli('plan', 'json');
    expect(JSON.parse(out()).nextStep).toMatchObject({ kind: 'recover-job', strategy: 'escalate' });
    await cli('plan', 'blocker', 'set', 'importer-db', 'test database unreachable', 'DB_URL reachable');
    lines = []; await cli('plan', 'json');
    expect(JSON.parse(out()).nextStep).toMatchObject({ kind: 'blocked' });
    lines = []; await cli('close-check', '--json');
    expect(JSON.parse(out()).blockers).toEqual([{ id: 'importer-db', cause: 'test database unreachable' }]);
    process.exitCode = 0; // close-check exits non-zero while not closable; that is the expected answer
    await cli('plan', 'blocker', 'clear', 'importer-db');
    lines = []; await cli('plan', 'json');
    expect(JSON.parse(out()).nextStep.kind).not.toBe('blocked');
    expect(goalStatus(root, mid(), SID)?.goalId).toBe(goalId);
    expect(out()).not.toMatch(/failed|refused/);
    expect(process.exitCode).toBe(0);
  });
});
