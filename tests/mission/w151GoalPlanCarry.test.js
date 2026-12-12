// @test-size medium
// V5-14 mission runtime: goal identity through background jobs and integration, decisions and proof reusable across plan
// revisions, recoverable work finished before the summary, and the owner report bound to the ledger.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { TWO, send, agent, base, status, liveProbe } from './w82GoalNestedWorkHarness.js';
import { jobStart, jobEnd, stopGoal, resumeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  setPlan, setCandidate, addEvidence, recordDecision, startJob, endJob, readPlan, nextStep, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(() => { cleanRoots(); });
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const codes = (r) => r.findings.map((f) => f.code);
const GOOD = 'Đã làm: sửa lỗi làm tròn trong `src/totals.js`.\nĐã kiểm chứng: chạy vitest tests/totals.test.js, 3 test đạt trên ứng viên abc1234.\nCần làm thêm: không có việc nào chỉ chủ dự án làm được.';

describe('V5-14 goal identity through background jobs and integration', () => {
  // V5-14 #8
  it('a background job started under the goal is a plan job owned by that goal and is settled as cancelled after a stop and resume with the same goal id', async () => {
    const c = await setup();
    await setPlan({ ...A(c), objective: "v5", milestones: [{ id: "a", title: "slice a" }] });
    await send(c, TWO);
    const first = await agent(c, 'w1', { task_id: 'T-1' });
    const goalId = first.goalId;
    const started = await jobStart({ ...base(c), taskId: 'bg1', command: 'yarn test' });
    expect(started).toMatchObject({ ok: true, goalId, jobStarted: true });
    const planJob = st(c).jobs.find((j) => j.jobId === 'bash-bg1');
    expect(planJob).toMatchObject({ kind: 'bash', status: 'running', hostId: 'bg1' });
    await stopGoal({ ...base(c), probe: liveProbe(null) });
    expect((await resumeGoal(base(c))).resumed).toBe(true);
    expect(status(c).goalId).toBe(goalId);
    await jobEnd({ ...base(c), taskId: 'bg1' });
    expect(st(c).jobs.find((j) => j.jobId === 'bash-bg1').status).toBe('cancelled');
  });

  // V5-14 #8
  it('integration reads the same mission: the closure check after the job end reports the same mission id and keeps both requirements open', async () => {
    const c = await setup();
    await setPlan({ ...A(c), objective: "v5", milestones: [{ id: "a", title: "slice a" }] });
    await send(c, TWO);
    const g = (await agent(c, 'w1', { task_id: 'T-1' })).goalId;
    await jobStart({ ...base(c), taskId: 'bg2', command: 'yarn build' });
    await jobEnd({ ...base(c), taskId: 'bg2' });
    const rep = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(rep.missionId).toBe(c.missionId);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.requirements).toEqual({ total: 2, satisfied: 0 });
    expect(status(c).goalId).toBe(g);
  });
});

describe('V5-14 evidence and decisions stay reusable across plan revisions', () => {
  const ms = [{ id: 'a', title: 'slice a' }, { id: 'b', title: 'slice b' }];
  // V5-14 #498
  it('a decision and passing evidence survive a plan revision on the same candidate and are listed in the rendered plan', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'v5', milestones: ms });
    await setCandidate({ ...A(c), id: 'cand-1', version: '9.0.0' });
    await recordDecision({ ...A(c), id: 'D-1', decision: 'keep legacy flag', scope: 'config' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify PASS' });
    await setPlan({ ...A(c), objective: 'v5', milestones: [...ms, { id: 'c', title: 'next workstream' }] });
    const s = st(c);
    expect(s.revision).toBe(2);
    expect(s.decisions.find((d) => d.id === 'D-1')).toMatchObject({ decision: 'keep legacy flag', scope: 'config', stale: false });
    expect(s.evidence.find((e) => e.kind === 'release-verify')).toMatchObject({ ok: true, stale: false, candidate: 'cand-1' });
    expect(renderPlan(s)).toContain('decision D-1: keep legacy flag [scope: config]');
  });

  // V5-14 #498
  it('after the candidate changes the old proof and decision are marked superseded instead of silently reused', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'v5', milestones: ms });
    await setCandidate({ ...A(c), id: 'cand-1', version: '9.0.0' });
    await recordDecision({ ...A(c), id: 'D-1', decision: 'ship slice a' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify PASS' });
    await setCandidate({ ...A(c), id: 'cand-2', version: '9.0.1' });
    const s = st(c);
    expect(s.evidence.find((e) => e.kind === 'release-verify').stale).toBe(true);
    expect(s.decisions.find((d) => d.id === 'D-1')).toMatchObject({ stale: true, candidate: 'cand-1' });
    expect(renderPlan(s)).toContain('made on superseded candidate cand-1');
  });

  // V5-14 #462
  it('the verified candidate and its proof stay current while a sibling milestone is still being integrated', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'v5', releaseGates: ['release-verify'], milestones: [{ id: 'w14', title: 'V5-14' }, { id: 'w15', title: 'sibling' }, { id: 'release', title: 'release', after: ['w14', 'w15'] }] });
    await setCandidate({ ...A(c), id: 'cand-1', version: '9.0.0' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify PASS' });
    const s = st(c);
    expect(s.candidate.id).toBe('cand-1');
    expect(s.evidence.find((e) => e.kind === 'release-verify')).toMatchObject({ stale: false, candidate: 'cand-1' });
    expect(nextStep(s)).toMatchObject({ kind: 'milestone', milestone: 'w14' });
  });
});

describe('V5-14 recoverable work is finished before the summary', () => {
  // V5-14 #499
  it('a failed recoverable job keeps the plan out of complete and names the recovery strategy instead of a summary', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'v5', milestones: [{ id: 'a', title: 'slice a', status: 'done' }] });
    await setCandidate({ ...A(c), id: 'cand-1' });
    expect(nextStep(st(c))).toEqual({ kind: 'complete' });
    await startJob({ ...A(c), jobId: 'j1', kind: 'verify', candidate: 'cand-1' });
    await endJob({ ...A(c), jobId: 'j1', outcome: 'failure', candidate: 'cand-1' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: 'j1', kind: 'verify', status: 'failure' } });
  });

  // V5-14 #499
  it('an owner report that leaves the open ledger item under Cần làm thêm is refused as hiding it', () => {
    const open = { verdict: 'not-closable', status: 'open', requirements: { satisfied: 1, total: 2 }, items: ['R-2: no evidence'] };
    const hidden = 'Đã làm: sửa lỗi làm tròn trong mô-đun tổng.\nĐã kiểm chứng: chạy bộ test đơn vị đạt.\nCần làm thêm: tất cả yêu cầu đã đạt.';
    expect(codes(checkOwnerReport({ reply: hidden, closure: open }))).toEqual(['open-items-hidden']);
  });
});

describe('V5-14 owner report is bound to the ledger and the exact candidate', () => {
  // V5-14 #482
  it('the covered-requirement count in the report must equal the ledger count', () => {
    const closure = { verdict: 'closable', status: 'ok', requirements: { satisfied: 3, total: 4 }, items: [] };
    expect(checkOwnerReport({ reply: `${GOOD}\nĐạt 4/4 yêu cầu.`, closure }).findings).toEqual([{ code: 'count-mismatch', detail: 'report 4/4, ledger 3/4' }]);
    expect(checkOwnerReport({ reply: `${GOOD}\nĐạt 3/4 yêu cầu.`, closure }).findings.map((f) => f.code)).not.toContain('count-mismatch');
  });

  // V5-14 #494
  it('the exact final candidate must appear verbatim in the report; a changed candidate is reported by name', () => {
    expect(checkOwnerReport({ reply: GOOD, requiredLiterals: ['abc1234'] })).toEqual({ ok: true, findings: [] });
    expect(checkOwnerReport({ reply: GOOD, requiredLiterals: ['abc1299'] }).findings).toEqual([{ code: 'literal-altered', detail: 'abc1299' }]);
  });

  // V5-14 #486
  it('the summary must be Vietnamese with the three sections: English text is refused and a missing section is named', () => {
    expect(checkOwnerReport({ reply: GOOD }).ok).toBe(true);
    const en = 'Done: fixed the rounding bug in the totals module.\nVerified: ran the unit tests and all of them pass.\nRemaining: nothing is outstanding for the owner here.';
    expect(codes(checkOwnerReport({ reply: en }))).toContain('wrong-language');
    const r = checkOwnerReport({ reply: 'Đã làm: sửa lỗi làm tròn trong mô-đun tổng, kiểm tra bằng bộ test đơn vị của dự án.' });
    expect(r.findings.find((f) => f.code === 'missing-section').detail).toBe('Đã kiểm chứng, Cần làm thêm');
  });

  // V5-14 #496
  it('an npm release claim without a post-publish verified record is refused and passes once the record carries the verified ref', () => {
    const claim = `${GOOD}\nĐã publish @ngockhoale/ukit lên npm.`;
    expect(codes(checkOwnerReport({ reply: claim, releases: [{ version: '1.0.0' }] }))).toContain('unobserved-release-claim');
    expect(codes(checkOwnerReport({ reply: claim, releases: [{ version: '1.0.0', verifiedRef: 'verify-release --post-publish' }] }))).not.toContain('unobserved-release-claim');
  });
});
