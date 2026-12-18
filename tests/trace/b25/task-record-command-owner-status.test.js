// @test-size medium
// Proves, per ledger row, that the real `ukit mission` command (and the runtime hook step where the Stop path owns it) leaves
// its command, its evidence owner (session + channel) and its exact resulting status in the EXISTING mission event journal
// (`events`), driven in a temp project with real state files. Cases: 10 (rows V5-08:329 .. V5-10:375, plus the --session receipt case); the rest are in
// task-record-command-owner-status-2.test.js.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, events, receipts, receiptFor, writeJson, WORK } from './_e-helpers.js';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordStopContinuation } from '../../../template_project/.claude/ukit/runtime/mission/native-goal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const OWNER_CHANNEL = 'cli';

describe('command, evidence owner and exact status stay in the existing task record (events journal)', () => {
  it('[V5-08:329] a lease take is retained with owner and generation, and another session refused by it is retained with the holder it named', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA'); const B = cliAs(root, 'ownerB');
    await A('capture', WORK);
    expect((await A('controller', 'acquire')).code).toBe(0);
    const refused = await B('controller', 'acquire');
    expect(refused.code).toBe(1);
    const writeByB = await B('plan', 'evidence', 'test', 'vitest');
    expect(writeByB.code).toBe(1);
    const [take] = receiptFor(root, 'ownerA', /^controller acquire/);
    expect(take).toMatchObject({ engine: OWNER_CHANNEL, data: { command: 'controller acquire', status: 'ok', exitCode: 0 } });
    expect(take.data.detail).toMatch(/controller acquire ok \(generation 1\)/);
    const [deny] = receiptFor(root, 'ownerB', /^controller acquire/);
    expect(deny).toMatchObject({ engine: OWNER_CHANNEL, data: { status: 'refused', exitCode: 1 } });
    expect(deny.data.detail).toMatch(/refused \(controller-held; held by ownerA generation 1\)/);
    const [fenced] = receiptFor(root, 'ownerB', /^plan evidence test/);
    expect(fenced.data).toMatchObject({ status: 'refused', exitCode: 1 });
    expect(fenced.data.detail).toMatch(/another session holds the controller lease/);
    expect(events(root, 'evidence.add')).toHaveLength(0);
  });

  it('[V5-08:375] an owner STOP and the explicit resume are retained as owner prompts, and the command refused or allowed between them keeps its exact status', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('capture', 'stop');
    const blocked = await A('guard', 'git', 'push', 'origin', 'main');
    expect(blocked.code).toBe(1);
    await A('capture', 'implement the settings page in src/settings.js');
    const resumed = await A('guard', 'git', 'push', 'origin', 'main');
    expect(resumed.code).toBe(0);
    const users = listPrompts(root, missionOf(root), { origin: 'user' });
    expect(users.map((p) => [p.ownerStop, p.sessionKey])).toEqual([[false, 'ownerA'], [true, 'ownerA'], [false, 'ownerA']]);
    const guards = receiptFor(root, 'ownerA', /^guard git push/);
    expect(guards.map((r) => [r.engine, r.data.status, r.data.exitCode])).toEqual([[OWNER_CHANNEL, 'refused', 1], [OWNER_CHANNEL, 'ok', 0]]);
    expect(guards[0].data.detail).toMatch(/REFUSED - owner STOP is in effect/);
    expect(guards[1].data.detail).toMatch(/allowed \(git command; no STOP, gates met\)/);
    // the three records are in one journal order: STOP prompt < refused guard < resume prompt < allowed guard
    const seqOfPrompt = (id) => events(root, 'prompt').find((e) => e.ref.promptId === id).seq;
    expect(seqOfPrompt('P-2')).toBeLessThan(guards[0].seq);
    expect(guards[0].seq).toBeLessThan(seqOfPrompt('P-3'));
    expect(seqOfPrompt('P-3')).toBeLessThan(guards[1].seq);
  });

  it('[V5-08:398] a controller claim naming another project or task is retained as an identity mismatch, the matching claim as taken', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const mid = missionOf(root);
    const wrongProject = await A('controller', 'acquire', '--project', `${root}-elsewhere`);
    const wrongTask = await A('controller', 'acquire', '--task', 'M-not-this-one');
    const right = await A('controller', 'acquire', '--project', root, '--task', mid);
    expect([wrongProject.code, wrongTask.code, right.code]).toEqual([1, 1, 0]);
    const rows = receiptFor(root, 'ownerA', /^controller acquire/);
    expect(rows.map((r) => r.data.status)).toEqual(['refused', 'refused', 'ok']);
    expect(rows[0].data.command).toContain('--project');
    expect(rows[0].data.detail).toMatch(/identity-mismatch: project - claimed .*-elsewhere, mission repository is /);
    expect(rows[1].data.detail).toMatch(/identity-mismatch: task - claimed M-not-this-one, mission is M-/);
    expect(rows[2].data.detail).toMatch(/controller acquire ok \(generation 1\)/);
    expect(rows.every((r) => r.engine === OWNER_CHANNEL && r.sessionKey === 'ownerA')).toBe(true);
  });

  it('[V5-08:352] prompt steering, the effective plan revision and the reconciliation mismatch are retained with their owner and result', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.');
    await A('capture', 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.');
    await A('plan', 'set', writeJson(root, 'p1.json', { objective: 'export', revision: 1, milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'set', writeJson(root, 'p2.json', { objective: 'export', revision: 2, milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'c1');
    const rec = await A('plan', 'reconcile', '--candidate', 'c9');
    expect(rec.code).toBe(0);
    const steer = events(root, 'task.revise');
    expect(steer).toHaveLength(1);
    expect(steer[0].data).toMatchObject({ id: 'T-1', promptId: 'P-2' });
    expect(events(root, 'prompt').find((e) => e.ref.promptId === 'P-2')).toMatchObject({ sessionKey: 'ownerA', engine: expect.any(String) });
    expect(events(root, 'plan.set').map((e) => e.data.revision)).toEqual([1, 2]);
    expect(readPlan(root, missionOf(root)).revision).toBe(2);
    const sets = receiptFor(root, 'ownerA', /^plan set/);
    expect(sets.map((r) => r.data.status)).toEqual(['ok', 'ok']);
    const [rc] = receiptFor(root, 'ownerA', /^plan reconcile/);
    expect(rc).toMatchObject({ engine: OWNER_CHANNEL, data: { command: 'plan reconcile --candidate c9', status: 'ok', exitCode: 0 } });
    expect(rc.data.detail).toMatch(/candidate changed \(c1 -> c9\).*rerun required verification/);
  });

  it('[V5-09:375] a guard refusal naming the missing grant, the grant with its candidate, the allow, and the refusal after the candidate changed are each retained', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['release-grant'], milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'c1', '1.0.0');
    const publish = ['guard', 'npm', 'publish', '--tag', 'latest'];
    const before = await A(...publish);
    await A('plan', 'grant', '1.0.0', '--by', 'owner');
    const granted = await A(...publish);
    await A('plan', 'candidate', 'c2', '1.0.1');
    const after = await A(...publish);
    expect([before.code, granted.code, after.code]).toEqual([1, 0, 1]);
    const g = receiptFor(root, 'ownerA', /^guard npm publish/);
    expect(g.map((r) => [r.engine, r.sessionKey, r.data.status, r.data.exitCode])).toEqual([[OWNER_CHANNEL, 'ownerA', 'refused', 1], [OWNER_CHANNEL, 'ownerA', 'ok', 0], [OWNER_CHANNEL, 'ownerA', 'refused', 1]]);
    expect(g[0].data.detail).toMatch(/release gate unmet \(not-eligible; missing: release-grant\)/);
    expect(g[1].data.detail).toMatch(/allowed \(publish command; no STOP, gates met\)/);
    expect(g[2].data.detail).toMatch(/release gate unmet .*missing: release-grant/);
    const grant = events(root, 'evidence.add').find((e) => e.data.kind === 'release-grant');
    expect(grant.data).toMatchObject({ ref: 'publish@1.0.0', ok: true, by: { session: 'ownerA' } });
    // the candidate: each set is retained with its command receipt (owner + status) and the session that set it
    expect(events(root, 'candidate.set').map((e) => [e.data.id, e.data.version, e.data.by?.session])).toEqual([['c1', '1.0.0', 'ownerA'], ['c2', '1.0.1', 'ownerA']]);
    const cands = receiptFor(root, 'ownerA', /^plan candidate/);
    expect(cands.map((r) => [r.data.command, r.sessionKey, r.engine, r.data.status, r.data.exitCode])).toEqual([
      ['plan candidate c1 1.0.0', 'ownerA', OWNER_CHANNEL, 'ok', 0], ['plan candidate c2 1.0.1', 'ownerA', OWNER_CHANNEL, 'ok', 0]]);
    expect(cands[1].data.detail).toMatch(/candidate c2/);
    const [gr] = receiptFor(root, 'ownerA', /^plan grant 1\.0\.0/);
    expect(gr).toMatchObject({ sessionKey: 'ownerA', engine: OWNER_CHANNEL, data: { command: 'plan grant 1.0.0 --by owner', status: 'ok', exitCode: 0 } });
    // a candidate change by a session that does not hold the controller lease is refused and retained as refused
    await A('controller', 'acquire');
    const other = await cliAs(root, 'ownerB')('plan', 'candidate', 'c3', '1.0.2');
    expect(other.code).toBe(1);
    expect(receiptFor(root, 'ownerB', /^plan candidate c3/)[0].data).toMatchObject({ status: 'refused', exitCode: 1 });
    expect(events(root, 'candidate.set').map((e) => e.data.id)).toEqual(['c1', 'c2']);
  });

  it('[V5-09:398] a native-exit verification run, the package candidate and the publication gate keep their exit status; a passing run alone does not authorize publication', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['release-verify'], milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'pkg-1', '1.0.0');
    const failed = await A('verify', 'AC-1', 'test', 'node -e "process.exit(3)"', '--run');
    const passed = await A('verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run');
    const stillRefused = await A('guard', 'npm', 'publish', '--tag', 'latest');
    await A('plan', 'evidence', 'release-verify', 'yarn release:verify');
    const authorized = await A('guard', 'npm', 'publish', '--tag', 'latest');
    expect([failed.code, passed.code, stillRefused.code, authorized.code]).toEqual([1, 0, 1, 0]);
    const runs = events(root, 'verify.run');
    expect(runs.map((e) => [e.sessionKey, e.data.status, e.data.observed.exitCode])).toEqual([['ownerA', 'failed', 3], ['ownerA', 'passed', 0]]);
    expect(runs[0].data.invocation).toBe('node -e "process.exit(3)"');
    const v = receiptFor(root, 'ownerA', /^verify AC-1 test/);
    expect(v.map((r) => [r.data.status, r.data.exitCode])).toEqual([['refused', 1], ['ok', 0]]);
    expect(v[0].data.detail).toMatch(/exited 3/);
    const g = receiptFor(root, 'ownerA', /^guard npm publish/);
    expect(g[0].data.detail).toMatch(/missing: release-verify/);
    expect(g.map((r) => [r.sessionKey, r.engine, r.data.command, r.data.status, r.data.exitCode])).toEqual([
      ['ownerA', OWNER_CHANNEL, 'guard npm publish --tag latest', 'refused', 1], ['ownerA', OWNER_CHANNEL, 'guard npm publish --tag latest', 'ok', 0]]);
    expect(g[1].data.detail).toMatch(/allowed \(publish command; no STOP, gates met\)/);
    expect(v.map((r) => [r.sessionKey, r.engine])).toEqual([['ownerA', OWNER_CHANNEL], ['ownerA', OWNER_CHANNEL]]);
    // the package candidate: its command receipt (owner + status) and the session that set it
    expect(events(root, 'candidate.set')[0].data).toMatchObject({ id: 'pkg-1', version: '1.0.0', by: { session: 'ownerA' } });
    const [cand] = receiptFor(root, 'ownerA', /^plan candidate pkg-1/);
    expect(cand).toMatchObject({ sessionKey: 'ownerA', engine: OWNER_CHANNEL, data: { command: 'plan candidate pkg-1 1.0.0', status: 'ok', exitCode: 0 } });
    expect(cand.data.detail).toMatch(/candidate pkg-1/);
  });

  it('a command addressed with --session <key> leaves its receipt under that session (subcommand read after the flag)', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    await A('capture', 'stop');
    const X = cliAs(root, 'default-key'); // the flag, not the caller's default key, names the owner
    const viaFlag = await X('--session', 'ownerA', 'guard', 'git', 'push', 'origin', 'main');
    expect(viaFlag.code).toBe(1);
    const [r] = receiptFor(root, 'ownerA', /guard git push/);
    expect(r).toMatchObject({ engine: OWNER_CHANNEL, sessionKey: 'ownerA', data: { status: 'refused', exitCode: 1 } });
    expect(r.data.command).toBe('--session ownerA guard git push origin main');
    expect(r.data.detail).toMatch(/owner STOP is in effect/);
    // a read addressed the same way stays a read (no receipt)
    await X('--session', 'ownerA', 'plan', 'show');
    expect(receipts(root, 'default-key')).toHaveLength(0);
    expect(receipts(root).filter((x) => /plan show/.test(x.data.command))).toHaveLength(0);
  });

  it('[V5-09:352] a repeated Stop-hook entry records one continuation owner with its inputs and terminal outcome, and a release hands the owner to the host goal', async () => {
    const root = mkRoot(); const A = cliAs(root, 's1');
    await A('capture', WORK);
    const native = { status: 'active', condition: 'finish the export', observedAt: '2026-01-01T00:00:00Z', version: '2.1.0' };
    const stop = (merged) => recordStopContinuation({ projectRoot: root, payload: { session_id: 's1' }, merged, readImpl: () => native });
    const first = await stop({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    const reentry = await stop({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    expect([first.owner, reentry.owner]).toEqual(['ukit-stop-gate', 'ukit-stop-gate']);
    expect(events(root, 'goal.continuation')).toHaveLength(1);
    const release = await stop({ terminalOutcome: 'COMPLETE_AND_STOP' });
    expect(release.owner).toBe('host-native-goal');
    const rows = events(root, 'goal.continuation');
    expect(rows.map((e) => [e.sessionKey, e.engine, e.data.owner, e.data.terminalOutcome])).toEqual([
      ['s1', 'claude', 'ukit-stop-gate', 'CONTINUE_REQUIRED'], ['s1', 'claude', 'host-native-goal', 'COMPLETE_AND_STOP']]);
    expect(rows[0].data.inputs).toEqual(['ukit-stop:block(mission-gate)', 'native-goal:active']);
    expect(rows[0].data.native).toMatchObject({ status: 'active', observedAt: native.observedAt, version: '2.1.0' });
  });

  it('[V5-09:329] a close-check refusal lists each unmet master requirement, and the closable verdict after review evidence is retained with its owner', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const open = await A('close-check');
    const verified = await A('verify', 'all', 'review', 'owner reviewed export and import');
    const closed = await A('close-check');
    expect([open.code, verified.code, closed.code]).toEqual([1, 0, 0]);
    const [no, yes] = receiptFor(root, 'ownerA', /^close-check/);
    expect(no).toMatchObject({ engine: OWNER_CHANNEL, data: { status: 'refused', exitCode: 1 } });
    expect(no.data.detail).toMatch(/not-closable \(0\/2 requirement\(s\) satisfied\).*R-1: no verified AC evidence.*R-2: no verified AC evidence/);
    expect(yes).toMatchObject({ sessionKey: 'ownerA', data: { status: 'ok', exitCode: 0 } });
    expect(yes.data.detail).toMatch(/closable/);
    expect(receiptFor(root, 'ownerA', /^verify all review/)[0].data.detail).toMatch(/verified AC-1, AC-2 by review/);
  });

  it('[V5-10:375] a failed and a passed release verifier run are retained with the platform they ran on, and the gate verdict follows each', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA'); const V = cliAs(root, 'verifier');
    await A('capture', WORK);
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'ship', releaseGates: ['release-verify'], milestones: [{ id: 'M1', title: 'impl' }] }));
    await A('plan', 'candidate', 'c1', '1.0.0');
    await V('plan', 'evidence', 'release-verify', 'yarn release:verify', '--fail');
    const afterFail = await A('guard', 'npm', 'publish', '--tag', 'latest');
    const run = await A('verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run');
    await V('plan', 'evidence', 'release-verify', 'yarn release:verify');
    const afterPass = await A('guard', 'npm', 'publish', '--tag', 'latest');
    await A('plan', 'release', '1.0.0', 'latest', '--verified-ref', 'npm view 1.0.0');
    expect([afterFail.code, run.code, afterPass.code]).toEqual([1, 0, 0]);
    const ev = events(root, 'evidence.add').filter((e) => e.data.kind === 'release-verify');
    expect(ev.map((e) => [e.data.ok, e.data.by.session])).toEqual([[false, 'verifier'], [true, 'verifier']]);
    expect(receiptFor(root, 'verifier', /^plan evidence release-verify/).map((r) => r.data.status)).toEqual(['ok', 'ok']);
    expect(receiptFor(root, 'ownerA', /^guard npm publish/).map((r) => r.data.status)).toEqual(['refused', 'ok']);
    expect(receiptFor(root, 'ownerA', /^guard npm publish/)[0].data.detail).toMatch(/missing: release-verify/);
    expect(events(root, 'verify.run')[0]).toMatchObject({ sessionKey: 'ownerA', data: { env: { platform: process.platform }, status: 'passed' } });
    expect(events(root, 'release.record')[0].data).toMatchObject({ version: '1.0.0', verifiedRef: 'npm view 1.0.0' });
    expect(receipts(root, 'ownerA').some((r) => /^plan release 1\.0\.0/.test(r.data.command) && r.data.status === 'ok')).toBe(true);
  });
});
