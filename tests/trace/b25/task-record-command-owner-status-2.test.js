// @test-size medium
// Proves, per ledger row, that the real `ukit mission` command (and the playbook hook step) leaves its command, its evidence
// owner (session + channel) and its exact resulting status in the EXISTING mission event journal. Cases: 8 (rows V5-10:329 .. V5-20:329);
// the first nine rows are in task-record-command-owner-status.test.js.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, events, receiptFor, writeJson, WORK } from './_e-helpers.js';
import { playbookStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const gatePlan = (root, gates) => writeJson(root, 'p.json', { objective: 'ship', releaseGates: gates, milestones: [{ id: 'M1', title: 'impl' }] });

describe('command, evidence owner and exact status stay in the existing task record (events journal), part 2', () => {
  it('[V5-10:329] a failed and then an approved independent review keep their reviewer session, and the gate verdict follows each', async () => {
    const root = mkRoot(); const A = cliAs(root, 'impl'); const R = cliAs(root, 'reviewer');
    await A('capture', WORK);
    await A('plan', 'set', gatePlan(root, ['review']));
    await A('plan', 'candidate', 'c1', '1.0.0');
    await R('plan', 'evidence', 'review', 'CHANGES_REQUESTED', '--fail');
    const afterFail = await A('guard', 'npm', 'publish', '--tag', 'latest');
    await R('plan', 'evidence', 'review', 'APPROVED');
    const afterOk = await A('guard', 'npm', 'publish', '--tag', 'latest');
    expect([afterFail.code, afterOk.code]).toEqual([1, 0]);
    const ev = events(root, 'evidence.add').filter((e) => e.data.kind === 'review');
    expect(ev.map((e) => [e.data.ref, e.data.ok, e.data.by.session])).toEqual([['CHANGES_REQUESTED', false, 'reviewer'], ['APPROVED', true, 'reviewer']]);
    const rows = receiptFor(root, 'reviewer', /^plan evidence review/);
    expect(rows.map((r) => [r.engine, r.data.status])).toEqual([['cli', 'ok'], ['cli', 'ok']]);
    expect(receiptFor(root, 'impl', /^guard npm publish/).map((r) => r.data.status)).toEqual(['refused', 'ok']);
    expect(receiptFor(root, 'impl', /^guard npm publish/)[0].data.detail).toMatch(/missing: review/);
  });

  it('[V5-10:352] the task classification and the injected playbook are retained with their session, engine and status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const reqs = events(root, 'req.add');
    expect(reqs.length).toBeGreaterThan(0);
    expect(reqs[0].data.req).toMatchObject({ kind: 'feature', promptId: 'P-1' });
    await playbookStep({ projectRoot: root, payload: { session_id: 'ownerA', ukit_harness: 'omp' }, playbookId: 'small-feature', playbookFile: 'small-feature.md' });
    await playbookStep({ projectRoot: root, payload: { session_id: 'ownerA', ukit_harness: 'omp' }, playbookId: 'bug-fix', playbookFile: 'bug-fix.md' });
    const pb = events(root, 'playbook.injected');
    expect(pb.map((e) => [e.sessionKey, e.engine, e.data.playbookId, e.data.status, e.data.replaced])).toEqual([
      ['ownerA', 'omp', 'small-feature', 'injected', undefined], ['ownerA', 'omp', 'bug-fix', 'injected', 'small-feature']]);
  });

  it('[V5-07:398] a publish to a channel the grant was not issued for is refused and retained, the matching channel allowed', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'set', gatePlan(root, ['release-grant']));
    await A('plan', 'candidate', 'c1', '1.0.0');
    await A('plan', 'grant', '1.0.0', '--by', 'owner', '--channel', 'next');
    const latest = await A('guard', 'npm', 'publish', '--tag', 'latest');
    const next = await A('guard', 'npm', 'publish', '--tag', 'next');
    expect([latest.code, next.code]).toEqual([1, 0]);
    const g = receiptFor(root, 'ownerA', /^guard npm publish/);
    expect(g.map((r) => [r.data.command, r.data.status])).toEqual([['guard npm publish --tag latest', 'refused'], ['guard npm publish --tag next', 'ok']]);
    expect(g[0].data.detail).toMatch(/release gate unmet/);
    expect(receiptFor(root, 'ownerA', /^plan grant 1\.0\.0/)[0].data.command).toContain('--channel next');
  });

  it('[V5-07:329] a decision with its task and candidate, a background job start and its end, and verification evidence are retained with their status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'candidate', 'c1', '1.0.0');
    await A('plan', 'decision', 'D1', 'use plan B', '--task', 'T-1', '--req', 'R-1');
    await A('dispatch', 'start', 'd1', 'implement T-1 export', '--agent', 'worker', '--files', 'src/export.js');
    await A('job', 'start', 'j1', 'yarn build');
    await A('job', 'end', 'j1', 'completed');
    const v = await A('verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run');
    expect(v.code).toBe(0);
    expect(events(root, 'decision.record')[0].data).toMatchObject({ id: 'D1', decision: 'use plan B', taskId: 'T-1', reqId: 'R-1', taskRev: 1 });
    expect(events(root, 'goal.job')[0]).toMatchObject({ sessionKey: 'ownerA', data: { taskId: 'j1', command: 'yarn build' } });
    const rows = receiptFor(root, 'ownerA', /^(job|plan decision|verify)/);
    expect(rows.map((r) => [r.data.command.split(' ').slice(0, 2).join(' '), r.data.status])).toEqual([
      ['plan decision', 'ok'], ['job start', 'ok'], ['job end', 'ok'], ['verify AC-1', 'ok']]);
    expect(events(root, 'verify.run')[0]).toMatchObject({ sessionKey: 'ownerA', data: { target: 'AC-1', status: 'passed' } });
  });

  it('[V5-03:329] the classification of each prompt line and the guidance it produced are retained against the owning prompt', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    const cap = await A('capture', WORK);
    expect(cap.out).toMatch(/prompt captured/);
    expect(cap.out).toMatch(/Final report to owner/);
    const reqs = events(root, 'req.add');
    expect(reqs.map((e) => e.data.req.kind)).toEqual(['feature', 'feature']);
    expect(reqs.every((e) => e.data.req.promptId === 'P-1')).toBe(true);
    const prompt = events(root, 'prompt').find((e) => e.ref.promptId === 'P-1');
    expect(prompt).toMatchObject({ sessionKey: 'ownerA' });
    expect(events(root, 'task.add').map((e) => e.data.task.reqIds)).toEqual([['R-1'], ['R-2']]);
    expect(cap.code).toBe(0);
  });

  it('[V5-03:352] a dispatch admitted to the ready queue and one refused for a file conflict are retained with the worker route and exact status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const ok = await A('dispatch', 'start', 'd1', 'implement T-1 export', '--agent', 'worker', '--files', 'src/export.js');
    const clash = await A('dispatch', 'start', 'd2', 'implement T-1 again', '--agent', 'worker', '--files', 'src/export.js');
    expect([ok.code, clash.code]).toEqual([0, 1]);
    const disp = events(root, 'dispatch');
    expect(disp.map((e) => [e.sessionKey, e.data.toolUseId, e.data.subagentType])).toEqual([['ownerA', 'd1', 'worker'], ['ownerA', 'd2', 'worker']]);
    expect(events(root, 'dispatch.end').find((e) => e.data.toolUseId === 'd2').data).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'd1' });
    const rows = receiptFor(root, 'ownerA', /^dispatch start/);
    expect(rows.map((r) => r.data.status)).toEqual(['ok', 'refused']);
    expect(rows[1].data.detail).toMatch(/REFUSED - File src\/export\.js is being written by running dispatch d1/);
  });

  it('[V5-20:352] a steering prompt is normalized into one effective task revision, an identical repeat is handled once, and the normalize command keeps its status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.');
    const steer = 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.';
    await A('capture', steer);
    await A('capture', steer);
    expect(events(root, 'task.revise')).toHaveLength(1);
    const n = await A('normalize');
    const rows = receiptFor(root, 'ownerA', /^normalize/);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ engine: 'cli', data: { status: n.code ? 'refused' : 'ok', exitCode: n.code } });
    expect(events(root, 'task.revise')[0].data).toMatchObject({ id: 'T-1', promptId: 'P-2' });
  });

  it('[V5-20:329] the goal, the injected playbook, the dispatched worker and the plan review gate are retained for one mission under one owner', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'set', gatePlan(root, ['review']));
    await A('dispatch', 'start', 'd1', 'implement T-1 export', '--agent', 'worker', '--files', 'src/export.js');
    await playbookStep({ projectRoot: root, payload: { session_id: 'ownerA', ukit_harness: 'codex' }, playbookId: 'feature-implementation', playbookFile: 'f.md' });
    await cliAs(root, 'reviewer')('plan', 'evidence', 'review', 'APPROVED');
    const kinds = new Set(events(root).map((e) => e.kind));
    for (const k of ['goal.activate', 'dispatch', 'playbook.injected', 'evidence.add', 'plan.set']) expect(kinds.has(k)).toBe(true);
    expect(events(root, 'goal.activate')[0]).toMatchObject({ sessionKey: 'ownerA', engine: 'codex' });
    expect(events(root, 'playbook.injected')[0]).toMatchObject({ sessionKey: 'ownerA', engine: 'codex', data: { playbookId: 'feature-implementation', status: 'injected' } });
    expect(events(root, 'evidence.add')[0].data).toMatchObject({ kind: 'review', ok: true, by: { session: 'reviewer' } });
    expect(events(root, 'dispatch')[0].data).toMatchObject({ subagentType: 'worker' });
  });
});
