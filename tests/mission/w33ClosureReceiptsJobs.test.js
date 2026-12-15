// Wave 3 (N=3) V5-10, part 2 (split from w33ClosureReceipts for the per-file time budget): exit observations, failures,
// waiting/blockers/resume triggers, recomputation, release without authorization and bash jobs under STOP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordPrompt, getPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, setPlanBlocker, readPlan, nextStep, renderPlan, publishDecision, explainMissing, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, argv, sessionKey = c.sessionKey) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey }); return lines.join('\n'); };
const write = (c, rel, body) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), body); };
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });

// one prompt -> one requirement with one task + AC
async function req(c, text, { paths = ['src/a.js'] } = {}) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 40) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq, t, ac };
}
async function evidence(c, acId, ev) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(acId, ev);
  const why = g.lastRejection;
  await persistGraph(g, c);
  return { ok, why };
}


describe('exit observations and failures', () => {
  async function receipt(out, key = 'tool_output') {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'w33-exit-'));
    try {
      fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
      await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 's', tool_input: { command: 'npx vitest run tests/a.test.js' }, [key]: out } });
      const l = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/exec-ledger/s.json'), 'utf8'));
      return { r: l.receipts.find((x) => x.kind === 'verification'), failed: l.verificationFailed };
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }

  // V5-10 #84
  it('a nonzero exit is a failed verification; no exit observation carries no exit proof; exit 0 carries native-exit proof', async () => {
    const nz = await receipt({ output: 'FAIL', exitCode: 1 });
    expect(nz.r).toMatchObject({ success: false, exitCode: 1 });
    expect(nz.r.verdict.kind).toBe('failed');
    expect(nz.failed).toBe(true);
    const none = await receipt({ output: 'ok' });
    expect(none.r.exitCode).toBeUndefined();
    expect(none.r.exitProof).toBeUndefined();
    expect(none.failed).toBe(false);
    const zero = await receipt({ output: 'ok', exitCode: 0 });
    expect(zero.r).toMatchObject({ exitCode: 0, exitProof: 'native-exit' });
    const host = await receipt({ stdout: 'ok', interrupted: false }, 'tool_response');
    expect(host.r.exitProof).toBe('host-contract');
  });

  // V5-10 #284
  it('a genuine failure keeps the affected requirement unverified and drives recovery, not completion', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    await startJob(A(c, { jobId: 'suite', kind: 'tests' }));
    await endJob(A(c, { jobId: 'suite', outcome: 'failure', ref: 'exit 1' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs[0]).toMatchObject({ status: 'failure', ref: 'exit 1' });
    expect(nextStep(st).kind).toBe('recover-job');
    const r = await check(c);
    expect(r.unverified).toEqual([{ id: a.rq.id, reason: 'unverified-ac' }]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-10 #285
  it('a lost notification leaves the job unresolved: past its deadline it must be reconciled, never silently retried', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    const t0 = Date.now();
    await startJob(A(c, { jobId: 'suite', kind: 'tests', hostId: 'bq9', deadlineMs: 1000, now: t0 }));
    let st = readPlan(c.projectRoot, c.missionId, { now: t0 + 500 });
    expect(nextStep(st).kind).toBe('await-job');
    st = readPlan(c.projectRoot, c.missionId, { now: t0 + 5000 });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'suite', hostId: 'bq9' } });
    expect(await startJob(A(c, { jobId: 'suite-2', kind: 'tests', now: t0 + 5000 }))).toEqual({ ok: false, reason: 'unreconciled-timeout' });
    // reading the real outcome (it succeeded) settles it
    expect((await endJob(A(c, { jobId: 'suite', outcome: 'success', ref: 'bq9 output: 12 passed' }))).ok).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('milestone');
  });
});

describe('waiting, blockers and resume triggers', () => {
  // V5-10 #287
  it('records the waiting reason and the independent milestone that is ready from actual job state', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'docs' }, { id: 'M2', title: 'ship' }] }));
    await startJob(A(c, { jobId: 'suite', kind: 'tests', blocks: 'M2' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'suite', blocks: 'M2' }], ready: { milestone: 'M1' } });
    expect(renderPlan(st)).toContain('next (await-job): await suite (host notification), then validate result; meanwhile Start M1: docs');
  });

  // V5-10 #497
  // V5-09 #497
  // V5-09 #226
  it('each remaining blocker in the closure report names its actual cause and its safe resume trigger', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    await setPlanBlocker(A(c, { id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'owner runs npm login' }));
    await setPlanBlocker(A(c, { id: 'db', cause: 'test database unreachable' }));
    const r = await check(c);
    expect(r.items).toContain('plan blocker npm-auth: npm credential missing; resume when: owner runs npm login');
    expect(r.items).toContain('plan blocker db: test database unreachable; resume trigger not recorded');
    const out = await cli(c, ['close-check']);
    expect(out).toContain('- plan blocker npm-auth: npm credential missing; resume when: owner runs npm login');
  });

  // V5-10 #87
  it('genuinely unavailable proof is never accepted and stays open with an explicit resume condition', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    expect(await evidence(c, a.ac.id, { kind: 'receipt', ref: 'unavailable: gateway timeout' })).toEqual({ ok: false, why: 'unavailable-evidence' });
    await setPlan(A(c, { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] }));
    await setPlanBlocker(A(c, { id: 'gateway', cause: 'live gateway unreachable', prerequisite: 'gateway answers a health probe' }));
    const r = await check(c);
    expect(r.unverified).toEqual([{ id: a.rq.id, reason: 'unverified-ac' }]);
    expect(r.items).toContain('plan blocker gateway: live gateway unreachable; resume when: gateway answers a health probe');
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'gateway', prerequisite: 'gateway answers a health probe' }] });
  });
});

describe('semantics and recomputation', () => {
  // V5-10 #46
  // V5-10 #204
  it('verified, pending, failed, blocked and inapplicable conditions are reported separately, each by its own source', async () => {
    const c = await setup();
    const v = await req(c, 'Add the export button to the report page.');
    const p = await req(c, 'Add pagination to the report table.');
    const x = await req(c, 'Add dark mode to the settings page.');
    await evidence(c, v.ac.id, { kind: 'test', ref: 'true # vitest#export' });
    const g = await loadGraph(c); g.cancelRequirement(x.rq.id, 'owner: dark mode is out of scope'); await persistGraph(g, c);
    await setPlan(A(c, { objective: 'reports', milestones: [{ id: 'M1', title: 'impl' }] }));
    await startJob(A(c, { jobId: 'e2e', kind: 'tests' }));
    await endJob(A(c, { jobId: 'e2e', outcome: 'failure', ref: 'playwright exit 1' }));
    await setPlanBlocker(A(c, { id: 'db', cause: 'test database unreachable', prerequisite: 'DB_URL reachable' }));
    const r = await check(c);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.unverified).toEqual([{ id: p.rq.id, reason: 'unverified-ac' }]);
    expect(r.cancelled).toEqual([{ id: x.rq.id, reason: 'owner: dark mode is out of scope' }]);
    expect(r.blockers).toEqual([{ id: 'db', cause: 'test database unreachable' }]);
    expect((await loadGraph(c)).state.acs[v.ac.id].evidence[0].ref).toBe('true # vitest#export');
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'failure', ref: 'playwright exit 1' });
  });

  // V5-10 #403
  it('the close-check summary matches the underlying evidence records', async () => {
    const c = await setup();
    const reqs = [];
    for (const t of ['Add the export button to the report page.', 'Add pagination to the report table.', 'Add a total row to the report.']) reqs.push(await req(c, t));
    await evidence(c, reqs[0].ac.id, { kind: 'test', ref: 'vitest#1' });
    await evidence(c, reqs[2].ac.id, { kind: 'test', ref: 'vitest#3' });
    const g = await loadGraph(c);
    const proven = Object.values(g.state.reqs).filter((rq) => Object.values(g.state.acs).some((ac) => ac.reqId === rq.id && ac.status === 'verified' && ac.evidence?.length)).length;
    const out = await cli(c, ['close-check']);
    expect(out).toContain(`not-closable (${proven}/3 requirement(s) satisfied)`);
    expect(proven).toBe(2);
    expect(out).toContain(`${reqs[1].rq.id}: no verified AC evidence`);
    expect(out).not.toContain(`${reqs[0].rq.id}:`);
  });

  // V5-10 #406
  it('providing the actual missing result recomputes the decision on the next check', async () => {
    const c = await setup();
    const a = await req(c, 'Add the export button to the report page.');
    expect((await check(c)).verdict).toBe('not-closable');
    expect(await cli(c, ['verify', a.ac.id, 'test', 'true # vitest#export', '--run'])).toMatch(/verified/);
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'closable', status: 'ok', unverified: [] });
  });
});

describe('release case without authorization', () => {
  // V5-10 #343
  // V5-10 #344
  it('a release missing its grant is refused with the exact gap while independent work keeps progressing', async () => {
    const c = await setup('s1');
    await say(c, 'Implement the CSV export and publish it to npm.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'ship' }], releaseGates: ['tests', 'release-grant'] }));
    await setCandidate(A(c, { id: 'c1', version: '1.2.0' }));
    await addEvidence(A(c, { kind: 'tests', ref: 'vitest' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.2.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st, { version: '1.2.0' })).toEqual(['release-grant: none recorded']);
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    const r = await check(c);
    expect(r.release).toMatchObject({ code: 'release-receipt-missing' });
    expect(r.verdict).toBe('not-closable');
    expect(nextStep(st)).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
  });
});

describe('bash jobs under STOP', () => {
  // V5-09 #287
  it('a background bash job that finishes after STOP keeps its genuine result beside the cancelled disposition', async () => {
    const c = await setup('s1');
    await say(c, 'Run the full test suite and fix failures.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    await setPlan(A(c, { objective: 'tests', milestones: [{ id: 'M1', title: 'fix' }] }));
    await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tb1', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bq1' } });
    await say(c, 'stop');
    await say(c, '<task-notification> <task-id>bq1</task-id> <status>failed</status> <summary>x</summary> </task-notification>');
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-bq1');
    expect(job).toMatchObject({ status: 'cancelled', reported: 'failure', hostId: 'bq1' });
    expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0].status).toBe('failed');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.end')).toHaveLength(1);
  });
});
