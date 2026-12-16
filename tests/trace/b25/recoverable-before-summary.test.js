// @test-size small
// Proves recoverable work is finished before a summary (Stop gate + owner-report check) and that a verified slice is classified intermediate vs final delivery. 3 cases.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, planned, stopOnce, verdictOf, readPlan, A } from '../../mission/w161GateLoopHarness.js';
import { loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { startJob, endJob, updateMilestone, recordRelease } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const SUMMARY = 'Đã làm: sửa lỗi làm tròn trong `src/totals.js`.\nĐã kiểm chứng: chạy vitest tests/totals.test.js, 3 test đạt.\nCần làm thêm: không có việc nào còn lại.';

describe('recoverable-before-summary', () => {
  it('recoverable-before-summary: a failed recoverable verification holds Stop on a retry until it passes, and an open requirement refuses the summary', async () => {
    const c = await planned([{ id: 'M1', title: 'implement and verify', status: 'in_progress' }]);
    const text = 'fix the totals rounding bug';
    const r = await recordPrompt({ ...A(c), sessionKey: c.sessionKey, text });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    g.addAc({ taskId: g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/totals.js'] }).id, reqId: rq.id });
    await persistGraph(g, c);

    await startJob({ ...A(c), jobId: 'v1', kind: 'verify', candidate: 'c1' });
    await endJob({ ...A(c), jobId: 'v1', outcome: 'failure', candidate: 'c1' });
    const held = await stopOnce(c);
    expect(verdictOf(held)).toBe('block');
    expect(held.reason).toMatch(/next \(recover-job\): retry verify \(v1 failure\)/);
    // the summary is refused while the requirement is not verified, even though the text claims nothing is left
    const closure = await closureCheck({ ...A(c), sessionKey: c.sessionKey });
    expect(closure.verdict).toBe('not-closable');
    expect(checkOwnerReport({ reply: SUMMARY, closure }).findings.map((f) => f.code)).toContain('open-items-hidden');
    // the retry passes and the milestone completes: Stop is released and nothing recoverable is left
    await startJob({ ...A(c), jobId: 'v2', kind: 'verify', candidate: 'c1' });
    await endJob({ ...A(c), jobId: 'v2', outcome: 'success', candidate: 'c1' });
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    expect(await stopOnce(c)).toBeNull();
  });

  it('recoverable-before-summary: a verified release of a slice stays intermediate while another milestone is open and only the last one releases Stop', async () => {
    const c = await planned([{ id: 'M1', title: 'slice one' }, { id: 'M2', title: 'rest of v5' }]);
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    const o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/last release 1\.0\.0@latest.*intermediate unless all milestones are done/);
    expect(o.reason).toMatch(/Start M2: rest of v5/);
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(false);
    await updateMilestone({ ...A(c), id: 'M2', status: 'done' });
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(true);
    expect(await stopOnce(c)).toBeNull();
  });

  it('recoverable-before-summary: after repeated failures the strategy escalates instead of the plan reporting complete', async () => {
    const c = await planned([{ id: 'M1', title: 'verify', status: 'in_progress' }]);
    for (const id of ['a', 'b']) {
      await startJob({ ...A(c), jobId: id, kind: 'verify', candidate: 'c1' });
      await endJob({ ...A(c), jobId: id, outcome: 'failure', candidate: 'c1' });
    }
    const o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/reassign verify/);
  });
});
