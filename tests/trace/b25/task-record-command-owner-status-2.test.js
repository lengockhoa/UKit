// @test-size medium
// Proves, per ledger row, that the real `ukit mission` command (and the playbook hook step) leaves its command, its evidence
// owner (session + channel) and its exact resulting status in the EXISTING mission event journal. Cases: 8 (rows V5-10:329 .. V5-20:329);
// the first nine rows are in task-record-command-owner-status.test.js.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, events, receiptFor, writeJson, WORK } from './_e-helpers.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { playbookStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { getPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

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

  it('[V5-10:352] the task classification, the injected playbook and the completion policy verdict are retained with their session, engine and status', async () => {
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
    // the policy: the completion policy verdict for this task set (closure refused without verified AC evidence, then
    // closable after it) is retained as the close-check command with its owner and exact status
    const refused = await A('close-check');
    await A('verify', 'all', 'review', 'owner reviewed export and import');
    const closable = await A('close-check');
    expect([refused.code, closable.code]).toEqual([1, 0]);
    const cc = receiptFor(root, 'ownerA', /^close-check/);
    expect(cc.map((r) => [r.sessionKey, r.engine, r.data.status, r.data.exitCode])).toEqual([['ownerA', 'cli', 'refused', 1], ['ownerA', 'cli', 'ok', 0]]);
    expect(cc[0].data.detail).toMatch(/not-closable \(0\/2 requirement\(s\) satisfied\).*R-1: no verified AC evidence/);
    expect(cc[1].data.detail).toMatch(/closable/);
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

  it('[V5-07:329] a decision with its task and candidate, the code change (declared write set and changed-file hash), a job, and the affected verification are retained with owner and status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'candidate', 'c1', '1.0.0');
    await A('plan', 'decision', 'D1', 'use plan B', '--task', 'T-1', '--req', 'R-1');
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'export.js'), 'export const toCsv = (rows) => rows.join(";");\n');
    await A('dispatch', 'start', 'd1', 'implement T-1 export', '--agent', 'worker', '--files', 'src/export.js');
    await A('job', 'start', 'j1', 'yarn build');
    await A('job', 'end', 'j1', 'completed');
    const v = await A('verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run', '--files', 'src/export.js');
    expect(v.code).toBe(0);
    // the code change: the worker's declared write set (dispatch receipt + record) and the changed file's content hash the
    // affected verification is bound to
    const [disp] = receiptFor(root, 'ownerA', /^dispatch start d1/);
    expect(disp).toMatchObject({ sessionKey: 'ownerA', engine: 'cli', data: { status: 'ok', exitCode: 0 } });
    expect(disp.data.command).toContain('--files src/export.js');
    expect(events(root, 'dispatch')[0]).toMatchObject({ sessionKey: 'ownerA', data: { toolUseId: 'd1', files: ['src/export.js'], taskId: 'T-1' } });
    const upd = events(root, 'ac.update').find((e) => e.data.id === 'AC-1');
    const blob = createHash('sha1').update(fs.readFileSync(path.join(root, 'src', 'export.js'))).digest('hex');
    expect(upd.data.evidence).toMatchObject({ kind: 'test', files: ['src/export.js'], hashes: { 'src/export.js': blob }, runBound: { exitCode: 0, via: 'run' } });
    expect(events(root, 'decision.record')[0].data).toMatchObject({ id: 'D1', decision: 'use plan B', taskId: 'T-1', reqId: 'R-1', taskRev: 1 });
    expect(events(root, 'goal.job')[0]).toMatchObject({ sessionKey: 'ownerA', data: { taskId: 'j1', command: 'yarn build' } });
    const rows = receiptFor(root, 'ownerA', /^(job|plan decision|verify)/);
    expect(rows.map((r) => [r.data.command.split(' ').slice(0, 2).join(' '), r.data.status])).toEqual([
      ['plan decision', 'ok'], ['job start', 'ok'], ['job end', 'ok'], ['verify AC-1', 'ok']]);
    expect(events(root, 'verify.run')[0]).toMatchObject({ sessionKey: 'ownerA', data: { target: 'AC-1', status: 'passed' } });
    expect(receiptFor(root, 'ownerA', /^verify AC-1/)[0].data.command).toContain('--files src/export.js');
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

  it('[V5-03:352] dispatches bound to open tasks of the ready queue and routed by the configured worker route keep their command, owner and exact status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    // the ready queue: both captured tasks are open and eligible
    const queue = Object.values((await loadGraph({ projectRoot: root, missionId: missionOf(root) })).state.tasks).map((t) => [t.id, t.status]);
    expect(queue).toEqual([['T-1', 'pending'], ['T-2', 'pending']]);
    const first = await A('dispatch', 'start', 'd1', 'implement the export feature in src/export.js', '--agent', 'worker', '--files', 'src/export.js');
    // owner configuration: the code tier is unavailable, so the worker route is resolved to the configured fallback
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ orchestration: { routeFallback: { unavailable: { code: true } } } }));
    const second = await A('dispatch', 'start', 'd2', 'implement the import dialog in src/import.js', '--agent', 'worker', '--task', 'T-2', '--files', 'src/import.js');
    const clash = await A('dispatch', 'start', 'd3', 'implement T-1 again', '--agent', 'worker', '--files', 'src/export.js');
    expect([first.code, second.code, clash.code]).toEqual([0, 0, 1]);
    const disp = events(root, 'dispatch');
    expect(disp.map((e) => [e.sessionKey, e.data.toolUseId, e.data.taskId, e.data.taskRevision, e.data.lane, e.data.tier, e.data.routeFallback?.to])).toEqual([
      ['ownerA', 'd1', 'T-1', 1, 'local-build', 'code', undefined], ['ownerA', 'd2', 'T-2', 1, 'local-build', 'smart', 'smart'], ['ownerA', 'd3', 'T-1', 1, 'local-build', 'smart', 'smart']]);
    expect(disp[1].data.routeFallback).toEqual({ from: 'code', to: 'smart', reason: 'unavailable' });
    expect(events(root, 'dispatch.end').find((e) => e.data.toolUseId === 'd3').data).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'd1' });
    const rows = receiptFor(root, 'ownerA', /^dispatch start/);
    expect(rows.map((r) => [r.engine, r.data.status, r.data.exitCode])).toEqual([['cli', 'ok', 0], ['cli', 'ok', 0], ['cli', 'refused', 1]]);
    expect(rows[1].data.detail).toMatch(/T-2 r1 applicable requirement excerpts/);
    expect(rows[2].data.detail).toMatch(/REFUSED - File src\/export\.js is being written by running dispatch d1/);
  });

  it('[V5-20:352] a steering amendment is normalized once with its owner, an identical repeat is handled once, and the effective revision is the one work binds to', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.');
    const steer = 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.';
    await A('capture', steer);
    await A('capture', steer);
    expect(events(root, 'task.revise')).toHaveLength(1);
    expect(events(root, 'task.revise')[0].data).toMatchObject({ id: 'T-1', promptId: 'P-2' });
    // the amendment's owner is the session that sent the prompt
    expect(events(root, 'prompt').find((e) => e.ref.promptId === 'P-2')).toMatchObject({ sessionKey: 'ownerA' });
    fs.writeFileSync(path.join(root, 'en.md'), 'Update the CSV export button on the report page to use semicolons.\n');
    const stored = await A('normalize', '--prompt', 'P-2', '--file', 'en.md');
    const again = await A('normalize', '--prompt', 'P-2', '--file', 'en.md');
    expect([stored.code, again.code]).toEqual([0, 1]);
    const rows = receiptFor(root, 'ownerA', /^normalize --prompt P-2/);
    expect(rows.map((r) => [r.engine, r.sessionKey, r.data.status, r.data.exitCode])).toEqual([['cli', 'ownerA', 'ok', 0], ['cli', 'ownerA', 'refused', 1]]);
    expect(rows[0].data.detail).toMatch(/English representation stored for P-2\. \| .*mapping 1\/1 source block\(s\) mapped/);
    expect(rows[1].data.detail).toMatch(/normalization for P-2 already stored \(budget 1\); reuse it/);
    const rec = getPrompt(root, missionOf(root), 'P-2');
    const norm = getNormalized(root, missionOf(root), rec.textSha256);
    expect(norm).toMatchObject({ english: 'Update the CSV export button on the report page to use semicolons.\n', calls: 1 });
    expect(norm.producer).toMatch(/^ownerA-\d+$/);
    // the effective revision: T-1 is now at revision 2 and new work binds to it, with its own receipt
    const d = await A('dispatch', 'start', 'd1', 'implement the CSV export change', '--agent', 'worker', '--task', 'T-1');
    expect(d.code).toBe(0);
    expect(events(root, 'dispatch')[0]).toMatchObject({ sessionKey: 'ownerA', data: { taskId: 'T-1', taskRevision: 2 } });
    expect(receiptFor(root, 'ownerA', /^dispatch start d1/)[0].data).toMatchObject({ status: 'ok', exitCode: 0 });
    expect(receiptFor(root, 'ownerA', /^dispatch start d1/)[0].data.detail).toMatch(/T-1 r2 applicable requirement excerpts/);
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
