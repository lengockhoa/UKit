// @test-size medium
// b26 lane D, family 13: one component (the controller lease holder, the heavy-slot owner or the job owner) writes the
// persistent effect along X and is named on the record; a non-owner attempt is refused and the effect stays byte-identical
// (sha256 digest of the persisted record). Real mission runtime and `ukit mission` CLI on temp projects. 6 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts, getPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, addEvidence, readPlan, intendMutation, confirmMutation, reconcile, startJob, endJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const digest = (v) => sha(JSON.stringify(v));
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const as = (c, sessionKey) => ({ ...lib(c), sessionKey });
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const events = (c) => readEvents(c.projectRoot, c.missionId);
// State rows only: a `cli.command` row is the audit receipt of a CLI call (ok or refused), not a state write.
const stateEvents = (c) => events(c).filter((e) => e.kind !== 'cli.command');
const receipts = (c) => events(c).filter((e) => e.kind === 'cli.command');
// The refusal leaves exactly one audit receipt: status refused, the intruder's session, the refused command.
const expectOneRefusedReceipt = (c, n0, argv) => {
  const r = receipts(c);
  expect(r).toHaveLength(n0 + 1);
  expect(r[n0]).toMatchObject({ kind: 'cli.command', sessionKey: 'intruder', data: { status: 'refused', exitCode: 1, command: expect.stringContaining(argv[0]) } });
  expect(r[n0].data.detail).toContain('refused (controller-held)');
};
const cli = async (c, argv, sessionKey) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), ...(sessionKey ? { sessionKey } : {}) });
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const extraDirs = [];

beforeEach(() => { process.exitCode = 0; });
afterEach(() => {
  cleanRoots();
  for (const d of extraDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  process.exitCode = 0;
});

describe('family 13: the persistent effect along X has one named owner and a non-owner write is refused', () => {
  it('[V5-01:195] the persistent effect along task restore, original lookup and receipt reconciliation has one named owner and a non-owner write is refused', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    const jfile = path.join(missionDir(c.projectRoot, c.missionId), 'journal.jsonl');
    const journal = fs.readFileSync(jfile, 'utf8');
    const p1 = listPrompts(c.projectRoot, c.missionId)[0];
    expect(await acquireController({ ...as(c, 's1'), ttlMs: 60000 })).toMatchObject({ ok: true, generation: 1 });
    await setPlan({ ...as(c, 's1'), objective: 'release', milestones: [{ id: 'R', title: 'release' }] });
    await setCandidate({ ...as(c, 's1'), id: 'cand-1', version: '1.0.0' });
    expect((await intendMutation({ ...as(c, 's1'), id: 'op-1', action: 'git tag v1.0.0', target: 'v1.0.0', head: 'aaaa1111' })).ok).toBe(true);

    // task restore reads the state back and names the open operation; it rewrites no journal byte
    const restored = await renderRestore({ ...lib(c), sessionKey: 's1' });
    expect(restored.text).toContain('op-1');
    expect(restored.mismatches).toEqual([]);
    // a restore by another session is told who owns the writes (named holder and generation)
    expect((await renderRestore({ ...lib(c), sessionKey: 's2' })).mismatches).toContain('controller lease held by s1 (generation 1), not by this session');
    expect(fs.readFileSync(jfile, 'utf8')).toBe(journal);
    // original lookup returns the stored record of the exact original (hash of the owner's bytes)
    expect(getPrompt(c.projectRoot, c.missionId, 'P-1')).toEqual(p1);
    expect(p1).toMatchObject({ promptId: 'P-1', sessionKey: 's1', origin: 'user', textSha256: sha(MASTER) });

    // receipt reconciliation: a non-owner receipt is refused and no event row is written
    const before = digest(events(c));
    expect(await confirmMutation({ ...as(c, 's2'), id: 'op-1', outcome: 'success', ref: 'forged' })).toMatchObject({ ok: false, controllerHeld: true, reason: 'controller-held' });
    expect(digest(events(c))).toBe(before);
    expect(readPlan(c.projectRoot, c.missionId).mutations[0]).toMatchObject({ id: 'op-1', status: 'unknown' });
    // the lease holder alone settles it and is named on the receipt; reconciliation then has nothing open
    expect((await confirmMutation({ ...as(c, 's1'), id: 'op-1', outcome: 'success', ref: 'tag v1.0.0 exists' })).ok).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).mutations[0]).toMatchObject({ status: 'success', ref: 'tag v1.0.0 exists', by: { session: 's1', generation: 1 }, receiptBy: { session: 's1', generation: 1 } });
    expect(reconcile(readPlan(c.projectRoot, c.missionId), { head: 'aaaa1111' }).mismatches).toEqual([]);
    expect(fs.readFileSync(jfile, 'utf8')).toBe(journal);
  });

  it('[V5-08:195] the persistent effect along current checkout, project identity and owner scope has one named owner and a non-owner write is refused', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'b26d-other-'));
    extraDirs.push(elsewhere);
    // a claim for another project, another task or an unprovable checkout is refused before any lease is written
    expect(await acquireController({ ...as(c, 's1'), claim: { project: elsewhere } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'project' });
    expect(await acquireController({ ...as(c, 's1'), claim: { task: 'M-other' } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'task' });
    expect(await acquireController({ ...as(c, 's1'), claim: { worktree: elsewhere } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'worktree' });
    expect(controllerStatus(c.projectRoot, c.missionId).held).toBeFalsy();
    // the session that proves this task and this project becomes the one named owner
    expect(await acquireController({ ...as(c, 's1'), ttlMs: 60000, claim: { task: c.missionId, project: c.projectRoot } })).toMatchObject({ ok: true, generation: 1 });
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ held: true, owner: 's1', generation: 1 });
    expect((await setPlan({ ...as(c, 's1'), objective: 'reports', milestones: [{ id: 'A', title: 'export' }] })).ok).toBe(true);
    expect((await addEvidence({ ...as(c, 's1'), kind: 'review', ref: 'APPROVED' })).ok).toBe(true);
    const plan = digest(readPlan(c.projectRoot, c.missionId));
    const rows = digest(events(c));
    // another session's plan writes are fenced: nothing is appended and the plan is byte-identical
    expect(await setPlan({ ...as(c, 's2'), objective: 'hijack', milestones: [{ id: 'X', title: 'x' }] })).toMatchObject({ ok: false, controllerHeld: true });
    expect(await addEvidence({ ...as(c, 's2'), kind: 'review', ref: 'forged' })).toMatchObject({ ok: false, controllerHeld: true });
    expect(digest(readPlan(c.projectRoot, c.missionId))).toBe(plan);
    expect(digest(events(c))).toBe(rows);
    expect(readPlan(c.projectRoot, c.missionId).evidence).toEqual([expect.objectContaining({ kind: 'review', ref: 'APPROVED', by: { session: 's1', generation: 1 } })]);
  });

  it('[V5-09:073] the persistent effect along scheduler, review and background operations has one named owner and a non-owner write is refused', async () => {
    const c = await setup('s1');
    expect((await acquireController({ ...as(c, 's1'), ttlMs: 60000 })).generation).toBe(1);
    await setPlan({ ...as(c, 's1'), objective: 'review', milestones: [{ id: 'V', title: 'review' }] });
    const start = (id, more) => dispatchStart({ ...as(c, 's1'), engine: 'claude', toolUseId: id, description: id, ...more });
    // scheduler: the heavy suite slot has one owner; a second heavy run is denied and the denial names that owner
    expect((await start('suite-1', { heavy: 'test-suite', heavyCap: 1 })).ok).toBe(true);
    const suite1 = digest(events(c).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'suite-1'));
    expect(await start('suite-2', { heavy: 'test-suite', heavyCap: 1 })).toMatchObject({ heavyDenied: true, heavyRunning: 1, heavyCap: 1, owner: 'suite-1', jobReason: 'heavy-cap' });
    expect(events(c).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'suite-2').data).toMatchObject({ reason: 'heavy-cap', owner: 'suite-1' });
    expect(digest(events(c).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'suite-1'))).toBe(suite1);
    expect(events(c).some((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'suite-1')).toBe(false);
    // review in the background: its plan job is opened for the dispatching goal of the lease holder and names that goal as owner
    const review = await start('review-1', { subagentType: 'code-reviewer', background: true });
    expect(review).toMatchObject({ ok: true, jobStarted: true });
    const job = () => readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-review-1');
    expect(job()).toMatchObject({ status: 'running', kind: 'dispatch', hostId: 'review-1', owner: review.goalId });
    expect(review.goalId).toBeTruthy();
    const jobDigest = digest(job());
    // another session cannot settle the background review job; the job record stays byte-identical
    expect(await endJob({ ...as(c, 's2'), jobId: 'dispatch-review-1', outcome: 'success', ref: 'forged', owner: review.goalId })).toMatchObject({ ok: false, controllerHeld: true });
    expect(digest(job())).toBe(jobDigest);
    expect(events(c).filter((e) => e.kind === 'job.end')).toEqual([]);
  });

  it('[V5-09:195] the persistent effect along package candidate, native-exit verification and publication authorization has one named owner and a non-owner write is refused', async () => {
    const c = await setup('codex');
    await send(c, MASTER);
    expect((await acquireController({ ...as(c, 'codex'), ttlMs: 60000 })).generation).toBe(1);
    fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'ship 1.0.0', milestones: [{ id: 'R', title: 'release' }], releaseGates: ['release-verify', 'review'] }));
    expect((await cli(c, ['plan', 'set', 'plan.json'])).out).toBe('[UKit] mission plan: set.');
    expect((await cli(c, ['plan', 'candidate', 'cand-1', '1.0.0'])).out).toBe('[UKit] mission plan: candidate cand-1.');
    // native-exit verification: the real exit code of the evaluator decides; a failing exit records no evidence
    const failing = await cli(c, ['verify', 'AC-1', 'test', 'node -e "process.exit(3)"', '--run']);
    expect([failing.code, /exited 3/.test(failing.out), /no evidence recorded/.test(failing.out)]).toEqual([1, true, true]);
    expect(events(c).filter((e) => e.kind === 'verify.run').map((e) => [e.sessionKey, e.data.status, e.data.observed.exitCode])).toEqual([['codex', 'failed', 3]]);
    expect((await loadGraph(c)).state.acs['AC-1'].evidence ?? []).toEqual([]);
    // publication authorization: the guard refuses while the gates are unmet
    const refused = await cli(c, ['guard', 'npm', 'publish', '--tag', 'latest']);
    expect([refused.code, refused.out]).toEqual([1, '[UKit] mission guard: REFUSED - release gate unmet (not-eligible; missing: release-verify, review). Do not publish.\n  release-verify: none recorded\n  review: none recorded']);
    // a non-owner session cannot supply the gate evidence; nothing is written
    const rows = digest(stateEvents(c));
    const n0 = receipts(c).length;
    expect((await cli(c, ['plan', 'evidence', 'release-verify', 'rv-forged'], 'intruder')).out).toContain('refused (controller-held)');
    expect(digest(stateEvents(c))).toBe(rows);
    expectOneRefusedReceipt(c, n0, ['plan evidence release-verify rv-forged']);
    expect((await cli(c, ['plan', 'evidence', 'release-verify', 'rv-1'])).code).toBe(0);
    expect((await cli(c, ['plan', 'evidence', 'review', 'APPROVED'])).code).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).evidence.map((e) => [e.kind, e.candidate, e.by])).toEqual([['release-verify', 'cand-1', { session: 'codex', generation: 1 }], ['review', 'cand-1', { session: 'codex', generation: 1 }]]);
    expect(await cli(c, ['guard', 'npm', 'publish', '--tag', 'latest'])).toEqual({ code: 0, out: '[UKit] mission guard: allowed (publish command; no STOP, gates met).' });
    // the publish intent on the candidate is the owner's; a foreign receipt is refused and leaves the record byte-identical
    expect((await cli(c, ['plan', 'intent', 'pub-1', 'npm publish', 'registry'])).out).toBe('[UKit] mission plan: intent pub-1 recorded.');
    const mut = () => readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === 'pub-1');
    const before = digest(mut());
    expect((await cli(c, ['plan', 'receipt', 'pub-1', 'success', 'npm', '1.0.0'], 'intruder')).out).toContain('refused (controller-held)');
    expect(digest(mut())).toBe(before);
    expect((await cli(c, ['plan', 'receipt', 'pub-1', 'success', 'npm', '1.0.0'])).out).toBe('[UKit] mission plan: receipt pub-1 success.');
    expect(mut()).toMatchObject({ status: 'success', candidate: 'cand-1', ref: 'npm 1.0.0', by: { session: 'codex', generation: 1 }, receiptBy: { session: 'codex', generation: 1 } });
  });

  it('[V5-10:073] the persistent effect along trusted job, attempt, owner and executed scope has one named owner and a non-owner write is refused', async () => {
    const c = await setup('s1');
    expect((await acquireController({ ...as(c, 's1'), ttlMs: 60000 })).generation).toBe(1);
    await setPlan({ ...as(c, 's1'), objective: 'tests', milestones: [{ id: 'T', title: 'tests' }] });
    const job = (id) => readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === id);
    expect(await startJob({ ...as(c, 's1'), jobId: 'j1', kind: 'test', scope: 'tests/a', owner: 'worker-a', command: 'npx vitest run tests/a' })).toMatchObject({ ok: true, attempt: 1 });
    expect(job('j1')).toMatchObject({ status: 'running', owner: 'worker-a', attempt: 1, by: { session: 's1', generation: 1 } });
    const running = digest(job('j1'));
    // another session cannot write the job's result: refused, record byte-identical
    expect(await endJob({ ...as(c, 's2'), jobId: 'j1', outcome: 'success', ref: 'forged', owner: 'worker-a' })).toMatchObject({ ok: false, controllerHeld: true });
    expect(digest(job('j1'))).toBe(running);
    // a success reported by another worker than the job owner is never recorded as success
    expect(await endJob({ ...as(c, 's1'), jobId: 'j1', outcome: 'success', ref: 'out-b.log', owner: 'worker-b', scope: 'tests/a' })).toMatchObject({ outcome: 'failure', ownerMismatch: { requested: 'worker-a', executed: 'worker-b' } });
    expect(job('j1')).toMatchObject({ status: 'failure', ownerMismatch: { requested: 'worker-a', executed: 'worker-b' } });
    // the next attempt by the named owner over the requested scope is the one success, with its executed scope
    expect(await startJob({ ...as(c, 's1'), jobId: 'j2', kind: 'test', scope: 'tests/a', owner: 'worker-a', command: 'npx vitest run tests/a' })).toMatchObject({ ok: true, attempt: 2 });
    expect((await endJob({ ...as(c, 's1'), jobId: 'j2', outcome: 'success', ref: 'out-a.log', owner: 'worker-a', scope: 'tests/a' })).ok).toBe(true);
    expect(job('j2')).toMatchObject({ status: 'success', attempt: 2, owner: 'worker-a', executedScope: 'tests/a', by: { session: 's1', generation: 1 } });
    expect(events(c).filter((e) => e.kind === 'job.end' && e.data.outcome === 'success').map((e) => e.data.jobId)).toEqual(['j2']);
  });

  it('[V5-15:195] the persistent effect along applicable obligation scope and actual tests has one named owner and a non-owner write is refused', async () => {
    const c = await setup('codex');
    await send(c, MASTER);
    expect((await acquireController({ ...as(c, 'codex'), ttlMs: 60000 })).generation).toBe(1);
    fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, 'src', 'export.js'), 'export const sep = ",";\n');
    const argv = ['verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run', '--files', 'src/export.js'];
    const ac = async () => (await loadGraph(c)).state.acs['AC-1'];
    const before = digest(await ac());
    const rows = digest(stateEvents(c));
    const n0 = receipts(c).length;
    // a non-owner session cannot record test evidence: refused before the test runs; no graph or state event change
    const intruder = await cli(c, argv, 'intruder');
    expect([intruder.code, intruder.out]).toEqual([1, '[UKit] mission: refused (controller-held): another session holds the controller lease for this mission; only the controller may record evidence.']);
    expect(digest(await ac())).toBe(before);
    expect(digest(stateEvents(c))).toBe(rows);
    expect(events(c).some((e) => e.kind === 'verify.run')).toBe(false);
    expectOneRefusedReceipt(c, n0, ['verify AC-1 test']);
    // the lease holder runs the actual test and records it against the declared file scope
    const owner = await cli(c, argv);
    expect(owner.code).toBe(0);
    expect(owner.out).toContain('[UKit] mission: verified AC-1 by test node -e "process.exit(0)"');
    const run = events(c).filter((e) => e.kind === 'verify.run');
    expect(run.map((e) => [e.sessionKey, e.data.target, e.data.status, e.data.observed.exitCode])).toEqual([['codex', 'AC-1', 'passed', 0]]);
    const ev = (await ac()).evidence;
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'test', ref: 'node -e "process.exit(0)"', runBound: { exitCode: 0, via: 'run' } });
    expect(JSON.stringify(ev[0])).toContain('src/export.js');
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 'codex', generation: 1 });
    expect((await ac()).status).toBe('verified');
  });
});
