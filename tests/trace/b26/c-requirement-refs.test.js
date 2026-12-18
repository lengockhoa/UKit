// @test-size medium
// Lane C family 9: steering, re-verification, the closure report and native-exit/review/package proof keep requirement ids, source prompt ids and task/file scope refs (3 cases).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e.x', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const SRC = 'src/report.js';
const BASE = 'Add a CSV export to src/report.js.';
const STEER = 'Update the CSV export in src/report.js to use semicolons.';
const pick = (e) => ({ kind: e.kind, ref: e.ref, taskId: e.taskId, reqId: e.reqId, taskRevision: e.taskRevision });

async function world() {
  const c = await setup('s1');
  git(c.projectRoot, 'init', '-q');
  fs.mkdirSync(path.join(c.projectRoot, 'src'));
  fs.writeFileSync(path.join(c.projectRoot, ...SRC.split('/')), 'export const sep = ",";\n');
  git(c.projectRoot, 'add', '.');
  git(c.projectRoot, 'commit', '-qm', 'init');
  await send(c, BASE);
  return c;
}
// The requirement and scope references every case checks after its change.
async function expectRefs(c) {
  const g = await loadGraph(c);
  expect(g.state.reqs['R-1']).toMatchObject({ id: 'R-1', promptId: 'P-1', text: 'Add a CSV export to src/report.js', status: 'active', span: { promptId: 'P-1' } });
  expect(g.state.reqs['R-2']).toMatchObject({ id: 'R-2', promptId: 'P-2', parent: 'R-1', status: 'active', span: { promptId: 'P-2' } });
  expect(g.state.tasks['T-1']).toMatchObject({ reqIds: ['R-1'], paths: [SRC], acIds: ['AC-1'], revision: 2, revisedBy: 'P-2' });
  expect(g.state.tasks['T-1'].revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: 'P-2', reqIds: ['R-2'] }]);
  expect(g.state.tasks['T-2']).toMatchObject({ reqIds: ['R-2'], paths: [SRC], acIds: ['AC-2'] });
  expect([g.state.acs['AC-1'].reqId, g.state.acs['AC-1'].taskId, g.state.acs['AC-2'].reqId, g.state.acs['AC-2'].taskId]).toEqual(['R-1', 'T-1', 'R-2', 'T-2']);
  return g;
}

describe('family 9: requirement and scope references survive the change', () => {
  it('[V5-07:159] changing revision and evidence applicability keeps the requirement id, its source prompt id and the scope refs', async () => {
    const c = await world();
    expect((await cli(c, 'verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', SRC)).code).toBe(0);
    const r1 = (await loadGraph(c)).state.acs['AC-1'].evidence[0];
    expect(r1).toMatchObject({ kind: 'test', ref: 'node -e 0', taskId: 'T-1', reqId: 'R-1', taskRevision: 1, missionId: c.missionId, files: [SRC] });
    // Change: owner steering moves T-1 to revision 2, so the revision-1 proof stops applying.
    await send(c, STEER);
    const stale = JSON.parse((await cli(c, 'close-check', '--json')).out);
    expect(stale.verdict).toBe('not-closable');
    expect(stale.unverified).toEqual([{ id: 'R-1', reason: 'unverified-ac' }, { id: 'R-2', reason: 'unverified-ac' }]);
    const steered = (await loadGraph(c)).state;
    expect([steered.tasks['T-1'].status, steered.acs['AC-1'].status]).toEqual(['invalidated', 'stale']);
    expect(steered.acs['AC-1'].evidence).toEqual([r1]);
    // Fresh proof on the new revision through the task id.
    expect((await cli(c, 'verify', 'T-1', 'test', 'node -e 1', '--run', '--files', SRC)).code).toBe(0);
    const g = await expectRefs(c);
    const evs = g.state.acs['AC-1'].evidence;
    expect(evs[0]).toEqual(r1); // the superseded revision-1 record stays on file, unchanged
    expect(evs.map(pick)).toEqual([
      { kind: 'test', ref: 'node -e 0', taskId: 'T-1', reqId: 'R-1', taskRevision: 1 },
      { kind: 'test', ref: 'node -e 1', taskId: 'T-1', reqId: 'R-1', taskRevision: 2 },
    ]);
    expect(evs[1].files).toEqual([SRC]);
    const audit = JSON.parse((await cli(c, 'close-check', '--json')).out).audit.find((a) => a.id === 'R-1');
    expect(audit).toEqual({ id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'node -e 1', taskRevision: 2 }] });
  });

  it('[V5-10:220] changing evidence-derived owner report keeps the requirement id, its source prompt id and the scope refs', async () => {
    const c = await world();
    await cli(c, 'verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', SRC);
    const before = JSON.parse((await cli(c, 'close-check', '--json')).out);
    expect(before.audit).toEqual([{ id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'node -e 0', taskRevision: 1 }] }]);
    // Change: steering plus new evidence reshape the owner report.
    await send(c, STEER);
    await cli(c, 'verify', 'T-1', 'test', 'node -e 1', '--run', '--files', SRC);
    await cli(c, 'verify', 'T-2', 'test', 'node -e 2', '--run', '--files', SRC);
    const after = JSON.parse((await cli(c, 'close-check', '--json')).out);
    expect(after.verdict).toBe('closable');
    expect(after.audit).toEqual([
      { id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'node -e 1', taskRevision: 2 }] },
      { id: 'R-2', promptId: 'P-2', outcome: 'satisfied', results: [{ acId: 'AC-2', kind: 'test', ref: 'node -e 2', taskRevision: 1 }] },
    ]);
    const restore = (await cli(c, 'restore')).out;
    expect(restore).toMatch(/- R-1 \(P-1\) \[active\] Add a CSV export to src\/report\.js/);
    expect(restore).toMatch(/- R-2 \(P-2\) \[active\] Update the CSV export in src\/report\.js to use semicolons/);
    const g = await expectRefs(c);
    // Scope refs behind each report line: the AC's task and its file binding; the earlier proof is kept, not overwritten.
    expect(g.state.acs['AC-1'].evidence.map((e) => [e.ref, e.taskRevision, e.files])).toEqual([['node -e 0', 1, [SRC]], ['node -e 1', 2, [SRC]]]);
    expect(g.state.acs['AC-2'].evidence.map((e) => [e.ref, e.taskId, e.reqId, e.files])).toEqual([['node -e 2', 'T-2', 'R-2', [SRC]]]);
  });

  it('[V5-11:159] changing applicable native-exit verifier, review, and package provenance keeps the requirement id, its source prompt id and the scope refs', async () => {
    const c = await world();
    await send(c, STEER);
    // Native exit: a failing command is refused and logged with its exit code and the AC it targeted; no evidence is recorded.
    const fail = await cli(c, 'verify', 'T-1', 'test', 'node -e "process.exit(3)"', '--run');
    expect(fail.code).toBe(1);
    expect(fail.out).toContain('exited 3; no evidence recorded');
    expect((await loadGraph(c)).state.acs['AC-1'].evidence).toBeUndefined();
    const runs = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'verify.run').map((e) => e.data);
    expect(runs).toEqual([expect.objectContaining({ target: 'T-1', expected: [expect.objectContaining({ ac: 'AC-1' })], observed: expect.objectContaining({ exitCode: 3 }), status: 'failed' })]);
    // Passing native exit, a review and a package receipt, each through the verifier entry point.
    expect((await cli(c, 'verify', 'T-1', 'test', 'node -e 0', '--run', '--files', SRC)).code).toBe(0);
    expect((await cli(c, 'verify', 'T-1', 'review', 'review: csv separator ok')).code).toBe(0);
    expect((await cli(c, 'verify', 'T-2', 'receipt', 'npm pack ukit-1.0.0.tgz sha512-abc')).code).toBe(0);
    const g = await expectRefs(c);
    const ac1 = g.state.acs['AC-1'].evidence;
    expect(ac1.map(pick)).toEqual([
      { kind: 'test', ref: 'node -e 0', taskId: 'T-1', reqId: 'R-1', taskRevision: 2 },
      { kind: 'review', ref: 'review: csv separator ok', taskId: 'T-1', reqId: 'R-1', taskRevision: 2 },
    ]);
    expect(ac1[0].runBound).toMatchObject({ exitCode: 0, via: 'run' });
    expect(ac1[0].files).toEqual([SRC]);
    expect(ac1[1].runBound).toBeUndefined();
    expect(g.state.acs['AC-2'].evidence.map(pick)).toEqual([{ kind: 'receipt', ref: 'npm pack ukit-1.0.0.tgz sha512-abc', taskId: 'T-2', reqId: 'R-2', taskRevision: 1 }]);
    // Every record of the mission is bound to it, and the failed run stays logged after the passing one.
    expect([...ac1, ...g.state.acs['AC-2'].evidence].every((e) => e.missionId === c.missionId)).toBe(true);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'verify.run').map((e) => e.data.status)).toEqual(['failed', 'passed']);
  });
});
