// @test-size medium
// b23 lane D — V5-08 candidate drift AND owner steering: decisions bound to real task/requirement/candidate and made stale by each,
// retained references across source/prompt revision, exact recovery/wait status, receipt-vs-result-vs-scope reconcile. 6 cases.
// Real capture hook (steering), real graph entities, real plan store and closureCheck.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import {
  setPlan, setCandidate, addEvidence, readPlan, publishDecision, explainMissing, reconcile, recordDecision, decisionValidity, startJob, endJob, nextStep,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER_CSV = 'Update the CSV export on the reports page to use semicolons.';
const base = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const rec = (c, acId, ev) => mutateGraph(c, (g) => ({ ok: g.recordEvidence(acId, { kind: 'test', ...ev }), why: g.lastRejection })).then((r) => r.value);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const validity = async (c) => Object.fromEntries((await decisionValidity(base(c))).map((d) => [d.id, d]));
async function start() {
  const c = await setup();
  await send(c, MASTER); // R-1/T-1/AC-1 CSV, R-2/T-2/AC-2 audit
  await setPlan({ ...base(c), objective: 'export', milestones: [{ id: 'A', title: 'a' }] });
  await setCandidate({ ...base(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
async function shippable(c) {
  await addEvidence({ ...base(c), kind: 'release-verify', ref: 'rv1' });
  await addEvidence({ ...base(c), kind: 'review', ref: 'APPROVED' });
}

describe('b23 D: candidate drift and owner steering decisions', () => {
  it('[b23D-154] a decision is bound to a real task, requirement and candidate and goes stale when owner steering changes the task, the requirement is superseded, or the candidate changes', async () => {
    const c = await start();
    await recordDecision({ ...base(c), id: 'D1', decision: 'reuse the existing CSV writer', taskId: 'T-1', reqId: 'R-1', scope: 'src/csv' });
    await recordDecision({ ...base(c), id: 'D2', decision: 'paginate server side', taskId: 'T-2', reqId: 'R-2', scope: 'src/audit' });
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].reqIds).toEqual(['R-1']); // the ids are real graph entities
    expect(g.state.reqs['R-2'].status).toBe('active');
    expect(readPlan(c.projectRoot, c.missionId).decisions.find((d) => d.id === 'D1')).toMatchObject({ taskId: 'T-1', reqId: 'R-1', candidate: 'cand-1', taskRev: 1, stale: false });
    expect(await validity(c)).toMatchObject({ D1: { valid: true, reasons: [] }, D2: { valid: true, reasons: [] } });
    // owner steering of T-1 changes an input D1 depends on; D2 depends on none of it
    await send(c, STEER_CSV);
    expect(await validity(c)).toMatchObject({ D1: { valid: false, reasons: ['task-revised'] }, D2: { valid: true } });
    expect((await check(c)).staleDecisions).toEqual([{ id: 'D1', valid: false, reasons: ['task-revised'] }]);
    // the requirement the decision depends on is withdrawn by the owner
    await mutateGraph(c, (gr) => gr.cancelRequirement('R-2', 'owner dropped the audit viewer'));
    expect((await validity(c)).D2).toMatchObject({ valid: false, reasons: expect.arrayContaining(['requirement-not-live']) });
    // a new candidate invalidates every decision bound to the old one
    await setCandidate({ ...base(c), id: 'cand-2', version: '1.0.1' });
    expect((await validity(c)).D1.reasons).toEqual(['candidate-changed', 'task-revised']);
    expect((await validity(c)).D2.reasons).toContain('candidate-changed');
  });

  it('[b23D-159] explicit requirement, task and scope references are retained while source and prompt revision change; re-deciding rebinds to the current revision', async () => {
    const c = await start();
    fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, 'src/csv.js'), 'v1');
    await recordDecision({ ...base(c), id: 'D1', decision: 'comma separated', taskId: 'T-1', reqId: 'R-1', scope: 'src/csv.js' });
    const reqsBefore = Object.fromEntries(Object.values((await loadGraph(c)).state.reqs).map((r) => [r.id, { text: r.text, promptId: r.promptId, span: r.span }]));
    fs.writeFileSync(path.join(c.projectRoot, 'src/csv.js'), 'v2 semicolons'); // current source changes
    await send(c, STEER_CSV); // prompt revision
    const reqsAfter = Object.fromEntries(Object.values((await loadGraph(c)).state.reqs).map((r) => [r.id, { text: r.text, promptId: r.promptId, span: r.span }]));
    expect(reqsAfter['R-1']).toEqual(reqsBefore['R-1']); // the explicit requirement reference is untouched
    expect(reqsAfter['R-2']).toEqual(reqsBefore['R-2']);
    expect(readPlan(c.projectRoot, c.missionId).decisions[0]).toMatchObject({ reqId: 'R-1', taskId: 'T-1', scope: 'src/csv.js', taskRev: 1 });
    expect((await validity(c)).D1.reasons).toEqual(['task-revised']); // reconciled: flagged, references still there
    await recordDecision({ ...base(c), id: 'D1', decision: 'semicolon separated' }); // re-decide with no references repeated
    expect(readPlan(c.projectRoot, c.missionId).decisions[0]).toMatchObject({ decision: 'semicolon separated', revisedFrom: 'comma separated', reqId: 'R-1', taskId: 'T-1', scope: 'src/csv.js', taskRev: 2 });
    expect((await validity(c)).D1).toMatchObject({ valid: true, reasons: [] });
  });

  it('[b23D-148] a material failure of candidate drift names its exact recovery action, and so does a failure of owner steering; with no failure there is none', async () => {
    const c = await start();
    await shippable(c);
    await rec(c, 'AC-1', { ref: 'csv', taskId: 'T-1', missionId: c.missionId });
    await rec(c, 'AC-2', { ref: 'audit', taskId: 'T-2', missionId: c.missionId });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(reconcile(st, { candidate: 'cand-1' })).toEqual({ mismatches: [], actions: [] });
    expect((await check(c)).recovery).toBeUndefined();
    // candidate drift
    expect(reconcile(st, { candidate: 'cand-9' }).actions).toEqual(['ukit mission plan candidate <id> [version]: evidence and jobs bound to the old candidate become stale; rerun required verification/review']);
    // owner steering whose proof no longer holds
    await send(c, STEER_CSV);
    expect((await check(c)).unverified.map((u) => u.id)).toContain('R-1'); // steering alone reopens the requirement
    await rec(c, 'AC-1', { ref: 'csv-late', taskId: 'T-1', taskRevision: 1, missionId: c.missionId }); // result from before the steering
    const r = await check(c);
    expect(r.recovery).toEqual([{ id: 'R-1', taskId: 'T-1', provenRevision: 1, currentRevision: 2, steeredBy: 'P-2' }]);
    // the exact recovery condition is the closure item, then disappears once the condition is met
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
    await rec(c, 'AC-1', { ref: 'csv-r2', taskId: 'T-1', taskRevision: 2, missionId: c.missionId });
    expect((await check(c)).recovery).toBeUndefined();
  });

  it('[b23D-357] when candidate drift or owner steering cannot reach its passing outcome the actual wait/recovery status is captured, never a pass', async () => {
    const c = await start();
    await shippable(c);
    await rec(c, 'AC-1', { ref: 'csv', taskId: 'T-1', missionId: c.missionId });
    await rec(c, 'AC-2', { ref: 'audit', taskId: 'T-2', missionId: c.missionId });
    await setCandidate({ ...base(c), id: 'cand-2', version: '1.0.1' });
    expect(explainMissing(readPlan(c.projectRoot, c.missionId), { version: '1.0.1' })).toEqual([
      'release-verify: bound to superseded candidate cand-1, current is cand-2',
      'review: bound to superseded candidate cand-1, current is cand-2',
    ]);
    // owner steering: the proof for the steered task cannot pass; the closure says what it is waiting for
    await send(c, STEER_CSV);
    const late = await rec(c, 'AC-1', { ref: 'late-worker-result', taskId: 'T-1', taskRevision: 1, missionId: c.missionId }); // result from before the steering
    expect(late.ok).toBe(true);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.status).toBe('unverified');
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
    expect(r.items).toContain('R-1: stale evidence (revision-changed); re-verify T-1 on revision 2 (steered by P-2), the proof recorded for revision 1 is not reused');
    // the actual error of a receipt that cannot pass is captured on the AC with its true association
    expect(await rec(c, 'AC-1', { ref: 'wrong-owner', taskId: 'T-2', missionId: c.missionId })).toEqual({ ok: false, why: 'foreign-task' });
    expect((await loadGraph(c)).state.acs['AC-1'].rejected.at(-1)).toMatchObject({ reason: 'foreign-task', ref: 'wrong-owner', association: { taskId: 'T-1' } });
  });

  it('[b23D-353] a result is reconciled against its receipt and the requested scope before it is finalized, for both candidate drift and owner steering', async () => {
    const c = await start();
    await startJob({ ...base(c), jobId: 'rv', kind: 'release-verify', scope: 'full' });
    const jr = await endJob({ ...base(c), jobId: 'rv', outcome: 'success', candidate: 'cand-B', scope: 'full' });
    expect(jr).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-B' } });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'recover-job', job: { jobId: 'rv' } });
    // owner steering: a worker finishes AFTER the owner changed the request; its receipt names revision 1, the requested scope is revision 2
    await rec(c, 'AC-2', { ref: 'audit', taskId: 'T-2', missionId: c.missionId });
    await send(c, STEER_CSV);
    await rec(c, 'AC-1', { ref: 'worker-old', taskId: 'T-1', taskRevision: 1, missionId: c.missionId });
    let r = await check(c);
    expect(r.recovery).toEqual([{ id: 'R-1', taskId: 'T-1', provenRevision: 1, currentRevision: 2, steeredBy: 'P-2' }]); // not finalized
    expect(r.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'stale', results: [] });
    // a receipt for the requested scope (revision 2) is finalized
    await rec(c, 'AC-1', { ref: 'worker-new', taskId: 'T-1', taskRevision: 2, missionId: c.missionId });
    await rec(c, 'AC-3', { ref: 'semicolon', taskId: 'T-3', missionId: c.missionId });
    r = await check(c);
    expect(r.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'satisfied', results: [{ ref: 'worker-new', taskRevision: 2 }] });
    expect(r.verdict).toBe('closable');
  });

  it('[b23D-358] after a corrective candidate switch AND a corrective prompt revision the accepted proof is re-checked on the current inputs, not reused', async () => {
    const c = await start();
    await shippable(c);
    await setCandidate({ ...base(c), id: 'cand-2', version: '1.0.1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.1' }).missing).toEqual(['release-verify', 'review']);
    await addEvidence({ ...base(c), kind: 'release-verify', ref: 'rv1', candidate: 'cand-1' }); // replay of the old result
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.1' }).missing).toContain('release-verify');
    await addEvidence({ ...base(c), kind: 'release-verify', ref: 'rv2' });
    await addEvidence({ ...base(c), kind: 'review', ref: 'APPROVED-2' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.1' }).decision).toBe('eligible');
    // prompt revision: the corrective prompt changes the requirement; the accepted proof is rechecked and fails until re-run
    await rec(c, 'AC-1', { ref: 'csv', taskId: 'T-1', missionId: c.missionId });
    await rec(c, 'AC-2', { ref: 'audit', taskId: 'T-2', missionId: c.missionId });
    await send(c, STEER_CSV);
    await rec(c, 'AC-3', { ref: 'semicolon', taskId: 'T-3', missionId: c.missionId });
    expect((await check(c)).verdict).toBe('not-closable');
    await rec(c, 'AC-1', { ref: 'csv', taskId: 'T-1', missionId: c.missionId }); // replay of the pre-revision result is not a recheck
    expect((await check(c)).unverified.map((u) => u.id)).toEqual(['R-1']);
    await rec(c, 'AC-1', { ref: 'csv-rerun', taskId: 'T-1', taskRevision: 2, missionId: c.missionId });
    expect((await check(c)).verdict).toBe('closable');
  });
});
