// Wave 3 (N=3) V5-09: the STOP fence counts launches, refuses queued dependent steps, keeps late genuine results next to
// their stopped disposition, never restarts pending work on reconnect or replay, and tells stalled from complete.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, grantRelease, setPlanBlocker, clearPlanBlocker,
  updateMilestone, readPlan, nextStep, publishDecision, explainMissing, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const pre = (c, id, bg = true) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: bg } });
const notify = (c, id, status) => say(c, `<task-notification><tool-use-id>${id}</tool-use-id><status>${status}</status></task-notification>`);
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };

async function planned(text = 'implement the export feature in src/export.js') {
  const c = await setup('s1');
  await say(c, text);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  await setPlan({ ...A(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  return c;
}

describe('launch fence under STOP', () => {
  // V5-09 #262
  it('several background workers and one long-lived controlled job run side by side before the fence', async () => {
    const c = await planned();
    await pre(c, 'w1'); await pre(c, 'w2');
    expect((await startJob({ ...A(c), jobId: 'long', kind: 'build', deadlineMs: 6 * 3600 * 1000, blocks: 'M2' })).ok).toBe(true);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.filter((j) => j.status === 'running').map((j) => j.jobId).sort()).toEqual(['dispatch-w1', 'dispatch-w2', 'long']);
    expect(nextStep(st).kind).toBe('await-job');
  });

  // V5-09 #263
  it('a queued dependent step is refused once STOP stands, on the API, the CLI and the PreToolUse gate', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'long', kind: 'build', blocks: 'M2' });
    await say(c, 'stop');
    expect(await startJob({ ...A(c), jobId: 'deploy', kind: 'deploy', blocks: 'after build' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect(await cli(c, 'plan', 'job', 'start', 'deploy2', 'deploy')).toMatch(/refused: owner STOP is in effect/);
    expect((await pre(c, 'w-late')).stdout).toContain('Owner STOP is in effect');
    const g = await gate({ projectRoot: c.projectRoot, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash', tool_input: { command: 'yarn deploy' } } });
    expect(g.stdout).toContain('"permissionDecision":"deny"');
    expect(readPlan(c.projectRoot, c.missionId).jobs.map((j) => j.jobId)).toEqual(['long']);
  });

  // V5-09 #267
  it('counts actual launches: three before the fence, zero added after it', async () => {
    const c = await planned();
    await pre(c, 'w1'); await pre(c, 'w2');
    await startJob({ ...A(c), jobId: 'long', kind: 'build' });
    const before = kinds(c, 'job.start').length;
    await say(c, 'dừng lại');
    await pre(c, 'w3'); await pre(c, 'w4');
    await startJob({ ...A(c), jobId: 'next', kind: 'review' });
    await cli(c, 'plan', 'job', 'start', 'cli-next', 'review');
    expect(before).toBe(3);
    expect(kinds(c, 'job.start').length).toBe(before);
    // the refused dispatches are recorded closed (never holding a slot), not launched
    expect(kinds(c, 'dispatch.end').filter((e) => e.data.reason === 'owner-stop').map((e) => e.data.toolUseId).sort()).toEqual(['w3', 'w4']);
  });
});

describe('late results after STOP', () => {
  // V5-09 #287
  it('a worker that completes after STOP keeps its genuine result, the stopped disposition and its originating operation', async () => {
    const c = await planned();
    await pre(c, 'w1');
    await say(c, 'stop');
    expect(goalStatus(c.projectRoot, c.missionId, 's1').dispatches[0].stopRequested).toBe(true);
    await notify(c, 'w1', 'completed');
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-w1');
    expect(job).toMatchObject({ status: 'cancelled', reported: 'success', ref: 'w1', hostId: 'w1', kind: 'dispatch' });
    // the late success grants nothing: still stopped
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
  });

  // V5-09 #287
  it('the Codex CLI records the same genuine result next to a cancelled disposition', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'suite', kind: 'tests' });
    await say(c, 'stop');
    expect(await cli(c, 'plan', 'job', 'end', 'suite', 'cancelled', 'host-run-7', '--reported', 'failure')).toMatch(/job suite cancelled/);
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'cancelled', reported: 'failure', ref: 'host-run-7' });
    expect(await endJob({ ...A(c), jobId: 'x', outcome: 'cancelled', reported: 'maybe' })).toMatchObject({ ok: false, reason: 'invalid' });
  });

  // V5-09 #284
  it('an unrelated success from another session never settles this session work and keeps its own provenance', async () => {
    const c = await planned();
    await pre(c, 'w1');
    await say(c, 'stop');
    // another session reports a success for the same host id: it has no dispatch there, so nothing here changes
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: 's2', hook_event_name: 'UserPromptSubmit', prompt: 'build the importer' } });
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: 's2', hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>w1</tool-use-id><status>completed</status></task-notification>' } });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-w1').status).toBe('running');
    expect(kinds(c, 'dispatch.end').filter((e) => e.data.toolUseId === 'w1')).toHaveLength(0);
    // the session own result is then recorded once with its own session as provenance
    await notify(c, 'w1', 'completed');
    const ends = kinds(c, 'dispatch.end').filter((e) => e.data.toolUseId === 'w1');
    expect(ends).toHaveLength(1);
    expect(ends[0].sessionKey).toBe('s1');
  });
});

describe('reconnect and replay', () => {
  // V5-09 #302
  it('reconnecting a stopped task never restarts its pending work; an explicit resume settles stop-requested workers as killed', async () => {
    const c = await planned();
    await pre(c, 'w1');
    await say(c, 'stop');
    const starts = kinds(c, 'job.start').length;
    await say(c, 'ok'); // reconnect / bare acknowledgement keeps the STOP
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
    await say(c, 'tiếp tục với M2');
    const g = goalStatus(c.projectRoot, c.missionId, 's1');
    expect(g.stopped).toBeNull();
    expect(g.dispatches.find((x) => x.toolUseId === 'w1').status).toBe('killed');
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-w1').status).toBe('cancelled');
    expect(kinds(c, 'job.start').length).toBe(starts);
  });

  // V5-09 #304
  it('replaying old continuation events after an update changes nothing and reports a disagreeing replay', async () => {
    const c = await planned();
    await pre(c, 'w1');
    await notify(c, 'w1', 'completed');
    await startJob({ ...A(c), jobId: 'suite', kind: 'tests' });
    await endJob({ ...A(c), jobId: 'suite', outcome: 'success', ref: 'r1' });
    const n = readEvents(c.projectRoot, c.missionId).length;
    await notify(c, 'w1', 'completed'); // old notification replayed
    await notify(c, 'w1', 'failed');
    expect(await endJob({ ...A(c), jobId: 'suite', outcome: 'failure' })).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'success', received: 'failure' } });
    expect(kinds(c, 'dispatch.end')).toHaveLength(1);
    expect(kinds(c, 'job.end')).toHaveLength(2);
    expect(readPlan(c.projectRoot, c.missionId).jobs.map((j) => j.status)).toEqual(['success', 'success']);
    // only the replayed notification prompts plus the conflict provenance were journaled; no state-changing plan or goal event was appended
    const after = readEvents(c.projectRoot, c.missionId).slice(n);
    expect(after.every((e) => e.kind === 'job.conflict' || !/^(job|dispatch|goal)\b/.test(e.kind))).toBe(true);
    expect(after.filter((e) => e.kind === 'job.conflict').map((e) => e.data.jobId)).toEqual(['dispatch-w1', 'suite']);
  });

  // V5-09 #246
  it('a wrong-task control reference is refused safely and leaves the real task untouched', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'suite', kind: 'tests' });
    await intendMutation({ ...A(c), id: 'tag', action: 'git tag v1.0.0' });
    expect(await confirmMutation({ ...A(c), id: 'other-task-tag', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    expect(await cli(c, 'plan', 'receipt', 'other-task-tag', 'success')).toMatch(/plan receipt other-task-tag success failed \(unknown-mutation\)/);
    await endJob({ ...A(c), jobId: 'other-task-suite', outcome: 'success' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs).toEqual([expect.objectContaining({ jobId: 'suite', status: 'running' })]);
    expect(st.mutations).toEqual([expect.objectContaining({ id: 'tag', status: 'unknown' })]);
    expect(nextStep(st).kind).toBe('reconcile-mutation');
  });
});

describe('stalled vs progressing vs complete', () => {
  // V5-09 #342
  it('an unchanged stalled obligation repeats the same notification without appending events', async () => {
    const c = await planned();
    await setPlanBlocker({ ...A(c), id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'npm login' });
    const n = readEvents(c.projectRoot, c.missionId).length;
    const a = renderPlan(readPlan(c.projectRoot, c.missionId));
    const b = renderPlan(readPlan(c.projectRoot, c.missionId));
    expect(a).toBe(b);
    expect(a).toMatch(/next \(blocked\): blocked: npm-auth needs npm login/);
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(n);
  });

  // V5-09 #153
  it('unchanged conditions yield the same next step every time on the candidate they affect, so no new work is scheduled', async () => {
    const c = await planned();
    await setPlanBlocker({ ...A(c), id: 'db', cause: 'test database unreachable', prerequisite: 'DB_URL reachable' });
    const seen = new Set();
    for (let i = 0; i < 4; i += 1) seen.add(JSON.stringify(nextStep(readPlan(c.projectRoot, c.missionId))));
    expect(seen.size).toBe(1);
    expect(JSON.parse([...seen][0])).toMatchObject({ kind: 'blocked', blockers: [{ id: 'db' }] });
    expect(readPlan(c.projectRoot, c.missionId).candidate.id).toBe('c1');
    expect(kinds(c, 'job.start')).toHaveLength(0);
  });

  // V5-09 #346
  it('resolving the prerequisite produces exactly one useful new action', async () => {
    const c = await planned();
    await setPlanBlocker({ ...A(c), id: 'db', cause: 'test database unreachable', prerequisite: 'DB_URL reachable' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('blocked');
    await clearPlanBlocker({ ...A(c), id: 'db' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
  });

  // V5-09 #347
  it('the host returning control (Stop callback) is not verified completion', async () => {
    const c = await planned('Add the CSV export button to the reports page.');
    for (let i = 0; i < 3; i += 1) await hook(c, { hook_event_name: 'Stop' });
    const r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.length).toBeGreaterThan(0);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('milestone');
    // verified completion: evidence on every AC and every milestone done
    const g = await loadGraph(c);
    for (const rq of Object.values(g.state.reqs)) {
      if (!g.tasksForReq(rq.id).length) g.addAc({ taskId: g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] }).id, reqId: rq.id });
    }
    for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#export' });
    await persistGraph(g, c);
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' }); await updateMilestone({ ...A(c), id: 'M2', status: 'done' });
    const done = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    expect(done.items).toEqual([]);
    expect(done.verdict).toBe('closable');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('complete');
  });

  // V5-09 #453
  it('active, failed, waiting, blocked and verified outcomes stay distinct in one task state', async () => {
    const c = await planned();
    await setPlan({ ...A(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }, { id: 'M3', title: 'ship' }] });
    await updateMilestone({ ...A(c), id: 'M1', status: 'in_progress' });
    await updateMilestone({ ...A(c), id: 'M2', status: 'blocked', note: 'needs owner copy' });
    await updateMilestone({ ...A(c), id: 'M3', status: 'done' });
    await startJob({ ...A(c), jobId: 'wait', kind: 'review' });
    await startJob({ ...A(c), jobId: 'bad', kind: 'tests' });
    await endJob({ ...A(c), jobId: 'bad', outcome: 'failure' });
    const g = await loadGraph(c);
    const rq = Object.values(g.state.reqs)[0];
    const t1 = g.addTask({ reqIds: [rq.id], title: 'active' }); g.setTaskStatus(t1.id, 'in_progress');
    const t2 = g.addTask({ reqIds: [rq.id], title: 'blocked' }); g.setTaskStatus(t2.id, 'blocked');
    const t3 = g.addTask({ reqIds: [rq.id], title: 'verified' }); g.recordEvidence(g.addAc({ taskId: t3.id, reqId: rq.id }).id, { kind: 'test', ref: 'vitest#v' });
    await persistGraph(g, c);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(Object.fromEntries(st.milestones.map((m) => [m.id, m.status]))).toEqual({ M1: 'in_progress', M2: 'blocked', M3: 'done' });
    expect(Object.fromEntries(st.jobs.map((j) => [j.jobId, j.status]))).toEqual({ wait: 'running', bad: 'failure' });
    const g2 = await loadGraph(c);
    expect([t1, t2, t3].map((t) => g2.state.tasks[t.id].status)).toEqual(['in_progress', 'blocked', 'verified']);
  });
});

describe('grants and receipts bound to another task', () => {
  // V5-09 #364
  it('a grant issued for a different candidate or version never authorizes this publish', async () => {
    const c = await planned();
    await setPlan({ ...A(c), objective: 'ship', milestones: [{ id: 'M1', title: 'x' }], releaseGates: ['tests', 'release-grant'] });
    await addEvidence({ ...A(c), kind: 'tests', ref: 'vitest' });
    await grantRelease({ ...A(c), version: '1.0.0', candidate: 'other-cand' });
    let st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st, { version: '1.0.0' })).toEqual(['release-grant: bound to superseded candidate other-cand, current is c1']);
    const c2 = await planned();
    await setPlan({ ...A(c2), objective: 'ship', milestones: [{ id: 'M1', title: 'x' }], releaseGates: ['tests', 'release-grant'] });
    await addEvidence({ ...A(c2), kind: 'tests', ref: 'vitest' });
    await grantRelease({ ...A(c2), version: '9.9.9' });
    st = readPlan(c2.projectRoot, c2.missionId);
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('not-eligible');
    expect(explainMissing(st, { version: '1.0.0' })).toEqual(['release-grant: granted for publish@9.9.9, not publish@1.0.0']);
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).decision).toBe('eligible');
  });

  // V5-09 #423
  it('a late foreign receipt is rejected with a named disposition and never verifies the AC', async () => {
    const c = await planned('Add the CSV export button to the reports page.');
    await say(c, 'stop');
    const g = await loadGraph(c);
    const rq = Object.values(g.state.reqs)[0];
    const t = g.addTask({ reqIds: [rq.id], title: 'impl' });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    expect(g.recordEvidence(ac.id, { kind: 'receipt', ref: 'late-run', missionId: 'M-someone-else' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
    await persistGraph(g, c);
    const g2 = await loadGraph(c);
    expect(g2.state.acs[ac.id].status).not.toBe('verified');
    expect(g2.state.acs[ac.id].evidence || []).toHaveLength(0);
    expect(await confirmMutation({ ...A(c), id: 'publish-from-elsewhere', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
  });
});
