// @test-size medium
// V5-04 W5-4: readiness and reconcile around the worker ledger: candidate/requirement changes, independent ready work
// while a job is pending, visible UNKNOWN observations, captured provenance per host, the Codex CLI heavy budget, and
// the Director role flow.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup as baseSetup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchStart, dispatchEnd, goalStatus, staleDispatches } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readPlan, setPlan, setCandidate, startJob, endJob, addEvidence, setPlanBlocker, nextStep, reconcile, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { selectRoleFlow } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const MS = [{ id: 'verify', title: 'verify unit scope' }, { id: 'release', title: 'release gate' }];
const setup = async (k, milestones = MS) => { const c = await baseSetup(k); await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'parallel work', milestones }); return c; };
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const agent = (c, id, extra = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...extra } });
const start = (c, id, more = {}) => dispatchStart({ ...P(c), sessionKey: c.sessionKey, toolUseId: id, description: `work ${id}`, ...more });
const dispatchEv = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const endEv = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id);

describe('candidate and requirement changes reconcile before reuse', () => {
  // V5-04 #77
  it('a worker result bound to a superseded candidate is stale and reconcile names the candidate mismatch before use', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'cand-old' });
    await start(c, 'w1', { background: true });
    await setCandidate({ ...P(c), id: 'cand-new' });
    await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 'w1', force: true });
    const st = readPlan(c.projectRoot, c.missionId);
    const j = st.jobs.find((x) => x.jobId === 'dispatch-w1');
    expect(j).toMatchObject({ candidate: 'cand-old', stale: true, status: 'success' });
    const r = reconcile(st, { candidate: 'cand-other' });
    expect(r.mismatches[0]).toMatch(/candidate changed \(cand-new -> cand-other\)/);
    expect(r.actions[0]).toMatch(/become stale; rerun required verification/);
  });

  // V5-04 #76
  it('a candidate change never frees slots: running launches still count so the cap admits no extra worker', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'cand-a' });
    await start(c, 'a1', { cap: 2, background: true });
    await start(c, 'a2', { cap: 2, background: true });
    await setCandidate({ ...P(c), id: 'cand-b' });
    expect(readPlan(c.projectRoot, c.missionId).jobs.filter((j) => j.stale).map((j) => j.jobId).sort()).toEqual(['dispatch-a1', 'dispatch-a2']);
    const r = await start(c, 'a3', { cap: 2 });
    expect(r).toMatchObject({ overCap: true, running: 2, cap: 2 });
    expect(endEv(c, 'a3').data.reason).toBe('over-cap');
  });

  // V5-04 #268
  it('a requirement change before integration flags the running worker as stale while a new launch binds the new revision', async () => {
    const c = await setup();
    await say(c, 'Add a CSV export to the reports page.');
    await agent(c, 'r1');
    await say(c, 'Update the CSV export on the reports page to use semicolons.');
    await agent(c, 'r2');
    const g = await loadGraph(c);
    const all = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches;
    expect(staleDispatches(g, all).map((x) => [x.toolUseId, x.launchedRevision, x.currentRevision])).toEqual([['r1', 1, 2]]);
    expect(dispatchEv(c, 'r2').data.taskRevision).toBe(2);
  });

  // V5-04 #93
  it('a launch decision records the task, its revision and the candidate it was made for', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'cand-93' });
    await say(c, 'Add a CSV export to the reports page.');
    await agent(c, 'd1');
    expect(dispatchEv(c, 'd1').data).toMatchObject({ taskId: 'T-1', taskRevision: 1, candidate: 'cand-93' });
  });

  // V5-04 #274
  it('valid unaffected state stays usable after a candidate change: unbound evidence, done milestones and new-candidate jobs', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'c1' });
    await addEvidence({ ...P(c), kind: 'test', ref: 'bound', candidate: 'c1' });
    await addEvidence({ ...P(c), kind: 'note', ref: 'unbound', candidate: '' });
    await updateMilestone({ ...P(c), id: 'verify', status: 'done' });
    await setCandidate({ ...P(c), id: 'c2' });
    await startJob({ ...P(c), jobId: 'j-new', kind: 'test', candidate: 'c2' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence.map((e) => [e.ref, e.stale])).toEqual([['bound', true], ['unbound', false]]);
    expect(st.milestones.find((m) => m.id === 'verify').status).toBe('done');
    expect(st.jobs.find((j) => j.jobId === 'j-new').stale).toBe(false);
    expect(nextStep(st)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'j-new' }] });
  });
});

describe('readiness from current inputs', () => {
  // V5-04 #85
  it('readiness follows authorization, resources and jobs: blocker parks, STOP halts, a gating job leaves the free branch ready', async () => {
    const c = await setup();
    await startJob({ ...P(c), jobId: 'suite', kind: 'test', blocks: 'release' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).ready).toMatchObject({ milestone: 'verify' });
    await setPlanBlocker({ ...P(c), id: 'B1', cause: 'no runner memory', prerequisite: 'free 4 GB' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked' });
    const c2 = await setup('s2');
    await say(c2, 'implement the export feature in src/export.js');
    await say(c2, 'stop');
    expect(nextStep(readPlan(c2.projectRoot, c2.missionId)).kind).toBe('stopped');
  });

  // V5-04 #454
  it('independent eligible verification continues while a job gating another milestone is still pending', async () => {
    const c = await setup('s1', [{ id: 'release', title: 'publish' }, { id: 'lint', title: 'lint scope', after: [] }, { id: 'unit', title: 'unit tests', after: ['done-a'] }, { id: 'done-a', title: 'prep', status: 'done' }]);
    await startJob({ ...P(c), jobId: 'grant', kind: 'grant-wait', blocks: 'release' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toEqual({ milestone: 'unit', action: 'Start unit: unit tests' });
    await endJob({ ...P(c), jobId: 'grant', outcome: 'success' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'release' });
  });
});

describe('missing observations stay visible', () => {
  // V5-04 #273
  it('a slot with no recorded end is reported as UNKNOWN end and running-or-unrecorded, never as a completed pass', async () => {
    const c = await setup();
    await start(c, 'open1', { cap: 8, heavyCap: 1 });
    await start(c, 'done1', { cap: 8, heavyCap: 1 });
    await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 'done1' });
    const ev = scheduleEvidence(P(c));
    expect(ev.dispatchRows.find((r) => r.toolUseId === 'open1')).toMatchObject({ endedAt: 'UNKNOWN', durationMs: 'UNKNOWN', outcome: 'running-or-unrecorded-end' });
    expect(ev.dispatchRows.find((r) => r.toolUseId === 'done1').outcome).toBe('completed');
    expect(ev.unknown).toContain('end time (dispatch still running or end never recorded)');
  });

  // V5-04 #250
  it('effective concurrency caps not in the journal stay UNKNOWN with the missing prerequisite named, and the CLI prints it', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w54-ev-'));
    try {
      const lines = [];
      const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
      await run('capture', 'Audit two modules.');
      const { readActive } = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
      const mid = readActive(root).activeMissionId;
      await dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'codex', toolUseId: 'nocap', description: 'x' });
      const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
      expect(ev.caps).toEqual({ dispatchCap: 'UNKNOWN', heavyJobCap: 'UNKNOWN' });
      lines.length = 0;
      await run('schedule-report', '--evidence');
      expect(lines.join('\n')).toMatch(/UNKNOWN: heavyJobCap and dispatch cap values in force \(not recorded in the journal\)/);
      expect(lines.join('\n')).toMatch(/UNKNOWN: end time/);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('captured provenance per host', () => {
  // V5-04 #253
  it('a launch captures candidate, host engine, inputs and the terminal result', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'cand-253' });
    await say(c, 'implement the export feature in src/export.js');
    await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'p1', tool_input: { description: 'Edit src/export.js header', prompt: 'Edit src/export.js header row', subagent_type: 'general' } });
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'p1', tool_response: { content: 'failed', is_error: true } });
    const d = dispatchEv(c, 'p1');
    expect(d.engine).toBe('claude');
    expect(d.data).toMatchObject({ candidate: 'cand-253', description: 'Edit src/export.js header', subagentType: 'general', files: ['src/export.js'] });
    expect(endEv(c, 'p1').data.status).toBe('failed');
  });

  // V5-04 #276
  it('a denied launch records its candidate, inputs and the denial reason as its terminal result', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'cand-276' });
    await start(c, 'own', { cap: 4, files: ['src/a.js'] });
    const r = await start(c, 'clash', { cap: 4, files: ['src/a.js'] });
    expect(r.fileConflict).toBeTruthy();
    expect(dispatchEv(c, 'clash').data).toMatchObject({ candidate: 'cand-276', files: ['src/a.js'] });
    expect(endEv(c, 'clash').data).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'own', file: 'src/a.js' });
  });

  // V5-04 #69
  it('each event keeps its own source: host engine and session stay distinct per launch in one task', async () => {
    const c = await setup();
    const base = { hook_event_name: 'PreToolUse', tool_name: 'Agent', session_id: c.sessionKey, tool_input: { description: 'review', subagent_type: 'general' } };
    await dispatchStep({ projectRoot: c.projectRoot, payload: { ...base, tool_use_id: 'cl1' } });
    await dispatchStep({ projectRoot: c.projectRoot, payload: { ...base, tool_use_id: 'om1', ukit_harness: 'omp' } });
    await dispatchStep({ projectRoot: c.projectRoot, payload: { ...base, tool_use_id: 'cx1', ukit_harness: 'codex' } });
    expect(['cl1', 'om1', 'cx1'].map((id) => dispatchEv(c, id).engine)).toEqual(['claude', 'omp', 'codex']);
    expect(['cl1', 'om1', 'cx1'].every((id) => dispatchEv(c, id).sessionKey === c.sessionKey)).toBe(true);
  });

  // V5-04 #72
  it('host differences are preserved: an omp batch task becomes one slot per item, a Claude Agent call one slot', async () => {
    const c = await setup();
    await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'ob', session_id: c.sessionKey, ukit_harness: 'omp', tool_input: { tasks: [{ agent: 'feature-implementer', task: 'Implement the parser' }, { agent: 'code-reviewer', assignment: 'Review it' }], async: true } } });
    await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'ca', session_id: c.sessionKey, tool_input: { description: 'one', subagent_type: 'general' } } });
    const d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches;
    expect(d.map((x) => x.toolUseId)).toEqual(['ob:0', 'ob:1', 'ca']);
    expect(d.map((x) => x.subagentType)).toEqual(['feature-implementer', 'code-reviewer', 'general']);
  });
});

describe('Codex CLI heavy budget shares the primary shell', () => {
  const mk = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w54-cx-'));
    const lines = [];
    const run = async (...argv) => { lines.length = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return lines.join('\n'); };
    return { root, run };
  };
  // V5-04 #371
  it('through the installed CLI caller a heavy primary job refuses a heavy dispatch while light work is admitted', async () => {
    const { root, run } = mk();
    try {
      process.exitCode = 0;
      await run('capture', 'Run the suite and review the export module.');
      await run('dispatch', 'start', 'd1', 'Map the export module');
      expect(await run('job', 'start', 'bg1', 'yarn test')).toMatch(/job bg1 started on goal/);
      const out = await run('dispatch', 'start', 'h1', 'run the full test suite');
      expect(out).toMatch(/dispatch h1 REFUSED - 1 heavy job\(s\) already running \(heavyJobCap 1, owner dispatch job:bg1\)/);
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
      expect(await run('dispatch', 'start', 'l1', 'Review the export module')).not.toMatch(/REFUSED/);
    } finally { process.exitCode = 0; fs.rmSync(root, { recursive: true, force: true }); }
  });

  // V5-04 #372
  it('the heavy refusal names the cap requirement and its remaining dependency; ending the job satisfies it', async () => {
    const { root, run } = mk();
    try {
      process.exitCode = 0;
      await run('capture', 'Run the suite and build.');
      await run('dispatch', 'start', 'd1', 'Map the module');
      await run('job', 'start', 'bg2', 'yarn build');
      expect(await run('dispatch', 'start', 'b1', 'yarn build')).toMatch(/heavyJobCap 1, owner dispatch job:bg2\); wait for it to finish/);
      process.exitCode = 0;
      await run('job', 'end', 'bg2', 'completed');
      expect(await run('dispatch', 'start', 'b2', 'yarn build')).not.toMatch(/REFUSED/);
      expect(process.exitCode).toBe(0);
    } finally { process.exitCode = 0; fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('Director role flow', () => {
  // V5-04 #102
  it('BA, Tester, Implement and QC run only where separation helps: a trivial task keeps Implement alone', async () => {
    const full = selectRoleFlow({ ambiguous: true, highRisk: true });
    expect(full.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    const trivial = selectRoleFlow({ trivial: true });
    expect(trivial.order).toEqual(['Implement']);
    expect(trivial.flow.filter((f) => f.status === 'skip').map((f) => [f.role, f.reason])).toEqual([['BA', 'trivial task'], ['Tester', 'trivial task'], ['QC', 'trivial task: Director verifies directly']]);
  });

  // V5-04 #103
  it('the Director picks a supported combination, keeps owner-requested roles and skips passes beyond the worker cap', async () => {
    const rf = selectRoleFlow({ ambiguous: true, maxWorkers: 2, requestedRoles: ['tester'] });
    expect(rf.order).toEqual(['Implement', 'Tester']);
    expect(rf.flow.find((f) => f.role === 'BA')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
    expect(rf.flow.find((f) => f.role === 'QC')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
    expect(rf.director.owns).toEqual(['integration', 'canonical-state']);
    const c = await setup();
    await setPlan({ ...P(c), objective: 'small fix', milestones: [{ id: 'm' }], roleSignals: { trivial: true } });
    expect(readPlan(c.projectRoot, c.missionId).roleFlow.order).toEqual(['Implement']);
  });

  // V5-04 #282
  it('discovery, implementation and verification assignments are prepared independent: Tester does not wait on Implement', async () => {
    const rf = selectRoleFlow({ newBehavior: true });
    const by = Object.fromEntries(rf.flow.map((f) => [f.role, f]));
    expect(by.Implement.after).toEqual(['BA']);
    expect(by.Tester.after).toEqual(['BA']);
    expect(by.QC).toMatchObject({ after: ['BA', 'Implement', 'Tester'], target: 'integrated-candidate' });
  });
});
