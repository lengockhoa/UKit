// V5-02 wave-5: what counts as an actionable dispatch, durable separation of reservation / acceptance / running / verified,
// recovery after a lost acknowledgment, launch vs activation counts, deterministic replay and comparison, and release
// authority bound to source provenance.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import {
  setPlan, setCandidate, addEvidence, intendMutation, confirmMutation, recordRelease, grantRelease, readPlan, nextStep, reconcile,
  publishDecision, explainMissing, foldPlan, updateMilestone, startJob,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { continuationEfficiency, compareEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { scheduleReport } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const pre = (c, tool, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: tool, tool_use_id: id, tool_input: input });
const agent = (c, id, extra = {}) => pre(c, 'Agent', id, { description: `work ${id}`, subagent_type: 'general', ...extra });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const plan = (c) => readPlan(c.projectRoot, c.missionId);

describe('an actionable dispatch versus a plan, dry run or informational answer', () => {
  // V5-02 #44 #246
  it('a plan, a foreground shell dry run and a read never create a Goal or a dispatch', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    await pre(c, 'ExitPlanMode', 'p1', { plan: '1. add export\n2. test it' });
    await pre(c, 'Bash', 'b1', { command: 'npm publish --dry-run' });
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'npm publish --dry-run' }, tool_response: { stdout: 'dry run ok', stderr: '', interrupted: false } });
    await pre(c, 'Read', 'r1', { file_path: 'README.md' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
    expect(kinds(c, 'goal.activate')).toHaveLength(0);
    expect(kinds(c, 'dispatch')).toHaveLength(0);
    await agent(c, 'w1');
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(kinds(c, 'dispatch')).toHaveLength(1);
  });
  // V5-02 #246
  it('a stray completion callback for an unknown call activates no Goal', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'ghost', tool_response: 'done' });
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b2', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bq1' } });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
    expect(kinds(c, 'goal.job')).toHaveLength(0);
  });
  // V5-02 #246
  it('a call from another session never attaches to or creates this root Goal', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    await agent(c, 'w1');
    const root = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    await hook({ ...c, sessionKey: 'nested-1' }, { hook_event_name: 'PreToolUse', tool_name: 'ExitPlanMode', tool_use_id: 'np', tool_input: { plan: 'x' } });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toMatchObject({ goalId: root.goalId });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.map((d) => d.toolUseId)).toEqual(['w1']);
    expect(goalStatus(c.projectRoot, c.missionId, 'nested-1')).toBeNull();
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
  });
});

describe('reservation, acceptance, running and verified are separate durable states', () => {
  // V5-02 #65
  it('a worker moves from reservation to host acceptance to running to a verified result as distinct records', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] });
    await agent(c, 'w1');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.dispatches[0]).toMatchObject({ toolUseId: 'w1', status: 'running', background: false });
    expect(plan(c).jobs).toHaveLength(0);
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'w1', tool_response: { isAsync: true, status: 'async_launched', agentId: 'a1' } });
    expect(kinds(c, 'dispatch.async')).toHaveLength(1);
    expect(plan(c).jobs[0]).toMatchObject({ jobId: 'dispatch-w1', status: 'running' });
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    expect(ac.status).not.toBe('verified');
    await mutateGraph(lib(c), (gr) => gr.recordEvidence(ac.id, { kind: 'test', ref: 'export ok', jobId: 'dispatch-w1', missionId: c.missionId }));
    expect((await loadGraph(c)).state.acs[ac.id].status).toBe('verified');
    expect(plan(c).jobs[0].status).toBe('running');
  });
  // V5-02 #65 #263
  it('a side effect is reserved by an intent, settled only by a receipt, and an absent effect may be retried', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'tag' }] });
    await intendMutation({ ...lib(c), id: 'tag-1', action: 'git tag v1.0.0', target: 'origin', head: 'aaa111' });
    expect(plan(c).mutations[0]).toMatchObject({ id: 'tag-1', status: 'unknown' });
    expect(nextStep(plan(c))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1', action: 'git tag v1.0.0', target: 'origin' }] });
    expect(await intendMutation({ ...lib(c), id: 'tag-1', action: 'git tag v1.0.0' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    await confirmMutation({ ...lib(c), id: 'tag-1', outcome: 'absent', ref: 'git ls-remote: no tag' });
    expect(plan(c).mutations[0].status).toBe('absent');
    expect(nextStep(plan(c)).kind).toBe('milestone');
    expect((await intendMutation({ ...lib(c), id: 'tag-1', action: 'git tag v1.0.0', head: 'aaa111' })).ok).toBe(true);
  });
  // V5-02 #264
  it('after a lost acknowledgment the authoritative state is queried before any retry', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'push' }] });
    await intendMutation({ ...lib(c), id: 'push-1', action: 'git push origin main', target: 'origin/main', head: 'aaa111' });
    const r = reconcile(plan(c), { head: 'bbb222' });
    expect(r.mismatches[0]).toMatch(/push-1 .*intent but no receipt; HEAD moved since the intent \(aaa111 -> bbb222\): it probably happened/);
    expect(r.actions[0]).toMatch(/check origin\/main for git push origin main; run ukit mission plan receipt push-1 success\|absent/);
    expect(await intendMutation({ ...lib(c), id: 'push-1', action: 'git push origin main' })).toMatchObject({ reason: 'unreconciled-intent' });
    await confirmMutation({ ...lib(c), id: 'push-1', outcome: 'success', ref: 'origin/main = bbb222' });
    expect(await intendMutation({ ...lib(c), id: 'push-1', action: 'git push origin main' })).toEqual({ ok: false, reason: 'already-done' });
    expect(await confirmMutation({ ...lib(c), id: 'push-1', outcome: 'absent' })).toEqual({ ok: false, reason: 'already-success' });
  });
  // V5-02 #264
  it('a replayed host start of the same call is recognised and launches nothing new', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    await agent(c, 'w1', { run_in_background: true });
    await agent(c, 'w1', { run_in_background: true });
    expect(kinds(c, 'dispatch')).toHaveLength(1);
    expect(kinds(c, 'job.start')).toHaveLength(1);
  });
});

describe('launch and activation accounting', () => {
  // V5-02 #425
  it('physical launches are counted separately from logical Goal activations', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    for (const id of ['w1', 'w2', 'w3']) await agent(c, id);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(kinds(c, 'dispatch')).toHaveLength(3);
    expect(scheduleReport(lib(c))).toMatchObject({ dispatches: 3, admitted: 3 });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches).toHaveLength(3);
  });
  // V5-02 #424
  it('the next action from the live plan equals a deterministic replay of the recorded events', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'impl' }, { id: 'B', title: 'docs' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await updateMilestone({ ...lib(c), id: 'A', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'B', now: 1_800_000_000_000, deadlineMs: 60_000 });
    const now = 1_800_000_010_000;
    const live = nextStep(readPlan(c.projectRoot, c.missionId, { now }));
    const replay = nextStep(foldPlan(readEvents(c.projectRoot, c.missionId), { now }));
    expect(live).toEqual(replay);
    expect(live).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'suite', blocks: 'B' }] });
    expect(nextStep(foldPlan(readEvents(c.projectRoot, c.missionId), { now }))).toEqual(replay);
  });
  // V5-02 #457
  it('baseline and candidate runs of the same workload are compared field by field with deltas', async () => {
    const run = async (dupes) => {
      const c = await setup();
      await say(c, 'Add a CSV export to the reports page.');
      const t = Object.values((await loadGraph(c)).state.tasks)[0];
      for (let i = 0; i <= dupes; i += 1) await agent(c, `w${i}`, { task_id: t.id });
      return continuationEfficiency(lib(c));
    };
    const base = await run(2);
    const cand = await run(0);
    const cmp = compareEfficiency(base, cand);
    expect(cmp.baseline).toMatchObject({ turns: 1, duplicateDispatches: 2 });
    expect(cmp.candidate).toMatchObject({ turns: 1, duplicateDispatches: 0 });
    expect(cmp.delta).toMatchObject({ turns: 0, duplicateDispatches: -2, turnsToCompletion: null });
  });
});

describe('release authority bound to the exact candidate and action', () => {
  async function shipping() {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'publish' }], releaseGates: ['release-verify', 'release-grant'] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0', ref: 'abc1234 v1.0.0' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    await grantRelease({ ...lib(c), version: '1.0.0', by: 'owner' });
    return c;
  }
  // V5-02 #464
  it('the release record keeps the git commit and the candidate it was cut from', async () => {
    const c = await shipping();
    expect(plan(c).candidate).toMatchObject({ id: 'cand-1', ref: 'abc1234 v1.0.0' });
    await recordRelease({ ...lib(c), version: '1.0.0', gitHead: 'abc1234def', integrity: 'sha512-x' });
    expect(plan(c).releases[0]).toMatchObject({ version: '1.0.0', gitHead: 'abc1234def', candidate: 'cand-1', integrity: 'sha512-x' });
    await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'npm view 1.0.0' });
    expect(plan(c).releases[0]).toMatchObject({ gitHead: 'abc1234def', verifiedRef: 'npm view 1.0.0' });
  });
  // V5-02 #469
  it('an existing grant is reused while the action, version and candidate still match', async () => {
    const c = await shipping();
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS rerun' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    expect(plan(c).evidence.filter((e) => e.kind === 'release-grant')).toHaveLength(1);
    expect(publishDecision(plan(c), { version: '1.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
  });
  // V5-02 #471
  it('a source change makes the proof and the grant stale and names what must be renewed', async () => {
    const c = await shipping();
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0', ref: 'fff9999' });
    const st = plan(c);
    expect(publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'release-grant'] });
    expect(explainMissing(st, { version: '1.0.0' })).toEqual([
      'release-verify: bound to superseded candidate cand-1, current is cand-2',
      'release-grant: bound to superseded candidate cand-1, current is cand-2',
    ]);
  });
  // V5-02 #471
  it('a package version change needs its own grant even on the same candidate', async () => {
    const c = await shipping();
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.1' });
    expect(explainMissing(plan(c), { version: '1.0.1' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.1']);
  });
});
