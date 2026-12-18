// Wave 8 (N=6) V5-10: applicability and existing gates (each requirement closes against its real condition; inapplicable
// cases carry recorded reasons; optional suggestions keep their force) and the independent final claim audit (every claim
// matches the verification record; plans, logs and unavailable results never stand in for proof).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { setPlan, setCandidate, startJob, endJob, readPlan, nextStep, setPlanBlocker, intendMutation } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const acEvents = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'ac.update' && e.data?.evidence);

const MIXED = 'Fix the rounding bug in src/totals.js. You could also add a CSV export if you have time. If the reports page uses pagination, keep the page size. Do not change the public API.';
async function mission(text = MIXED) {
  const c = await setup('s1');
  await cli(c, 'capture', text);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}

describe('applicability against actual requirements', () => {
  // V5-10 #142
  // V5-10 #346
  // V5-10 #243
  it('the obligation inventory keeps the optional suggestion at its force and the prohibition as a restriction, not as work', async () => {
    const c = await mission();
    const g = await loadGraph(c);
    const kinds = Object.values(g.state.reqs).map((r) => [r.id, r.kind]);
    expect(kinds).toEqual([['R-1', 'defect'], ['R-2', 'suggestion'], ['R-3', 'ui'], ['R-4', 'prohibition']]);
    const r = await check(c);
    expect(r.audit.map((a) => a.id)).toEqual(['R-1', 'R-3']);
    expect(r.requirements.total).toBe(2);
  });

  // V5-10 #145
  // V5-10 #245
  // V5-10 #351
  // V5-10 #328
  it('a genuinely inapplicable conditional case is recorded with its rationale and reported, not silently dropped', async () => {
    const c = await mission();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 4 passed', '--run');
    expect((await check(c)).verdict).toBe('not-closable');
    await mutateGraph(A(c), (g) => g.cancelRequirement('R-3', 'not applicable: the reports page has no pagination'));
    const r = await check(c);
    expect(r.cancelled).toEqual([{ id: 'R-3', reason: 'not applicable: the reports page has no pagination' }]);
    expect(r.verdict).toBe('closable');
    const out = (await cli(c, 'close-check')).out;
    expect(out).toContain('cancelled: R-3 (not applicable: the reports page has no pagination)');
  });

  // V5-10 #148
  // V5-10 #357
  it('a requirement cancelled without a reason, or left in an unknown status, is a dropped item that blocks closure', async () => {
    const c = await mission();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 6 passed', '--run');
    await mutateGraph(A(c), (g) => { g.apply('req.update', { id: 'R-3', patch: { status: 'cancelled', reason: '' } }); g.setReqStatus('R-1', 'parked'); });
    const r = await check(c);
    expect(r.dropped).toEqual([{ id: 'R-1', reason: 'unknown-status' }, { id: 'R-3', reason: 'cancelled-without-reason' }]);
    expect(r.items).toContain('R-3: dropped requirement (cancelled-without-reason); satisfy, defer or cancel it with an owner-visible reason');
    expect(r.verdict).toBe('not-closable');
  });

  // V5-10 #149
  // V5-10 #210
  it('the installed verify keeps its input and failure semantics: unknown target, unknown kind, missing ref, unavailable result', async () => {
    const c = await mission();
    let r = await cli(c, 'verify', 'AC-9', 'test', 'true # x', '--run');
    expect([r.code, r.out]).toEqual([1, '[UKit] mission: unknown target AC-9 (expected AC-n, T-n or all).']);
    r = await cli(c, 'verify', 'AC-1', 'bogus', 'x');
    expect(r.out).toBe('[UKit] mission: unknown evidence kind bogus (expected receipt|test|commit|review).');
    r = await cli(c, 'verify', 'AC-1', 'test');
    expect(r.out).toContain('verify needs a target, kind and ref');
    r = await cli(c, 'verify', 'AC-1', 'test', 'UNKNOWN: gateway timed out');
    expect([r.code, r.out]).toEqual([1, '[UKit] mission: refused AC-1 (unavailable-evidence)']);
    expect(acEvents(c)).toHaveLength(0);
  });

  // V5-10 #147
  // V5-10 #154
  it('closure keeps the current STOP authority: verified work does not close a task while the owner STOP stands', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    await cli(c, 'capture', 'stop');
    const r = await check(c);
    expect(r.requirements).toEqual({ total: 1, satisfied: 1 });
    expect([r.verdict, r.status]).toEqual(['not-closable', 'stopped']);
    expect((await cli(c, 'close-check', '--close')).out).not.toContain('goal closed');
  });

  // V5-10 #153
  // V5-10 #341
  // V5-10 #349
  it('a development task closes on its requirements alone while a release task also needs its receipt, kept as the remaining dependency', async () => {
    const dev = await mission('Fix the rounding bug in src/totals.js.');
    await cli(dev, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    expect((await check(dev)).verdict).toBe('closable');
    const rel = await mission('Fix the rounding bug in src/totals.js and publish the fix to npm.');
    await cli(rel, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    await setPlan({ ...A(rel), objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }] });
    const r = await check(rel);
    expect(r.requirements.satisfied).toBe(r.requirements.total);
    expect(r.release).toEqual({ code: 'release-receipt-missing', requirement: 'R-1', unreceipted: null });
    expect(r.verdict).toBe('not-closable');
  });

  // V5-10 #157
  // V5-10 #353
  it('validation happens before the downstream effect: a success on another scope cannot satisfy the gate it was started for', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    await setPlan({ ...A(c), objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }], releaseGates: ['tests'] });
    await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
    await startJob({ ...A(c), jobId: 't', kind: 'tests', scope: 'tests/totals' });
    expect(await endJob({ ...A(c), jobId: 't', outcome: 'success', scope: 'tests/unrelated' })).toMatchObject({ outcome: 'failure' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'recover-job', job: { jobId: 't' } });
  });

  // V5-10 #158
  // V5-10 #358
  it('unchanged evidence is reused across checks, while a revision bump forces a recheck instead of reusing the old result', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest 4 passed', '--run');
    expect((await check(c)).verdict).toBe('closable');
    expect((await check(c)).verdict).toBe('closable');
    expect(acEvents(c)).toHaveLength(1);
    await mutateGraph(A(c), (g) => g.apply('task.update', { id: 'T-1', patch: { revision: 2 } }));
    expect((await check(c)).stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed rev2', '--run');
    expect((await check(c)).verdict).toBe('closable');
  });
});

describe('independent final claim audit', () => {
  // V5-10 #214
  // V5-10 #401
  // V5-10 #418
  it('every satisfied requirement in the audit is linked to the exact verified result; unverified ones carry none', async () => {
    const c = await mission();
    await cli(c, 'verify', 'AC-1', 'commit', 'abc1234 fix rounding');
    const r = await check(c);
    expect(r.audit).toEqual([
      { id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'commit', ref: 'abc1234 fix rounding', taskRevision: 1 }] },
      { id: 'R-3', promptId: 'P-1', outcome: 'unverified', results: [] },
    ]);
  });

  // V5-10 #410
  // V5-10 #433
  it('a plan milestone marked done, a job log or a planned verification never stands in for requirement evidence', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    await setPlan({ ...A(c), objective: 'fix', milestones: [{ id: 'M1', title: 'fix', status: 'done' }] });
    await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
    await startJob({ ...A(c), jobId: 'v', kind: 'tests' });
    await endJob({ ...A(c), jobId: 'v', outcome: 'success', ref: 'log: 4 passed' });
    await intendMutation({ ...A(c), id: 'verify-later', action: 'run vitest' });
    const r = await check(c);
    expect(r.audit).toEqual([{ id: 'R-1', promptId: 'P-1', outcome: 'unverified', results: [] }]);
    expect(r.items).toContain('R-1: no verified AC evidence');
  });

  // V5-10 #409
  // V5-10 #432
  // V5-10 #257
  it('a replayed verification is credited once: the same kind and ref on one AC records a single evidence event', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    for (let i = 0; i < 3; i += 1) await cli(c, 'verify', 'AC-1', 'test', 'true # vitest 4 passed', '--run');
    expect(acEvents(c)).toHaveLength(1);
    expect((await check(c)).audit[0].results).toHaveLength(1);
  });

  // V5-10 #408
  // V5-10 #431
  // V5-10 #256
  it('a partially verified master is discriminated: one unverified requirement among many keeps the verdict open', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js. Add a CSV export button to the reports page. Write docs for the reports page.');
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest a', '--run');
    await cli(c, 'verify', 'AC-2', 'test', 'true # vitest b', '--run');
    let r = await check(c);
    expect([r.verdict, r.requirements.satisfied, r.requirements.total]).toEqual(['not-closable', 2, 3]);
    expect(r.items).toEqual(['R-3: no verified AC evidence']);
    await cli(c, 'verify', 'AC-3', 'review', 'docs reviewed APPROVED');
    r = await check(c);
    expect(r.verdict).toBe('closable');
  });

  // V5-10 #209
  // V5-10 #212
  it('a material failure stays recoverable with its exact recovery condition attributed to the blocker that holds it', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    await setPlan({ ...A(c), objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }] });
    await setPlanBlocker({ ...A(c), id: 'ci', cause: 'CI runner offline', prerequisite: 'CI runner back online' });
    const r = await check(c);
    expect(r.blockers).toEqual([{ id: 'ci', cause: 'CI runner offline' }]);
    expect(r.items).toEqual(['plan blocker ci: CI runner offline; resume when: CI runner back online']);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-10 #213
  // V5-10 #414
  // V5-10 #437
  it('the json close-check records the trigger inputs and return value for the audit as a structured report', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js.');
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    const expected = { verdict: 'closable', status: 'ok', requirements: { total: 1, satisfied: 1 } };
    const r = await cli(c, 'close-check', '--json');
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ...expected, missionId: c.missionId, goalClosed: false, items: [] });
  });

  // V5-10 #215
  // V5-10 #218
  it('evidence for one task never verifies another: a receipt bound to a foreign task is refused', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js. Add a CSV export button to the reports page.');
    let rejected = null;
    await mutateGraph(A(c), (g) => { g.recordEvidence('AC-1', { kind: 'receipt', ref: 'yarn test csv', taskId: 'T-2' }); rejected = g.lastRejection; return false; }, { shouldPersist: () => false });
    expect(rejected).toBe('foreign-task');
    expect((await check(c)).requirements.satisfied).toBe(0);
  });
});
