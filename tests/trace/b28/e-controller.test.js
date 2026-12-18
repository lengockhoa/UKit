// @test-size medium
// b28 lane E: execution-ownership acquisition and its failure paths, driven through the real `ukit mission controller`
// CLI (claim task/project/worktree verification, foreign-lease refusal, takeover, stale generation) over real lease
// state files (V5-01:185), the worker-cancel/owner-fence/restore variation block (V5-04:419) and the loop breaker's
// exact recovery/fallback condition over real loop-state.json (V5-12:179, the real applyLoopBreak entry). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson, WORK } from '../b25/_e-helpers.js';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { applyLoopBreak } from '../../../template_project/.claude/ukit/runtime/loop-state.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

async function withGoal(session = 's1') {
  const root = mkRoot();
  const cli = cliAs(root, session);
  expect((await cli('capture', WORK)).out).toContain('prompt captured');
  return { root, cli, mid: missionOf(root) };
}
const loopRecord = (root, sid, cause) => JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'loop-state.json'), 'utf8')).sessions[sid][`Stop|${cause}`];

describe('b28 E: execution ownership acquisition verifies candidate and permissions', () => {
  it('[e-01-185] a new session acquires only with a matching task/project claim; mismatched task, foreign project, an unclaimed worktree and a foreign active lease are refused, and takeover bumps the generation', async () => {
    const c = await withGoal();
    // task claim must name THIS mission; project claim must match the repo root; both ok when they do
    expect((await c.cli('controller', 'acquire', '--task', c.mid)).out).toContain('controller acquire ok (generation 1)');
    expect((await c.cli('controller', 'status')).out).toContain(`controller s1 generation 1 active`);
    await c.cli('controller', 'release');
    const reAq = await c.cli('controller', 'acquire', '--task', c.mid);
    expect(reAq.out).toMatch(/controller acquire ok \(generation \d+/);
    await c.cli('controller', 'release');
    const badTask = await c.cli('controller', 'acquire', '--task', 'M-other');
    expect(badTask.code).toBe(1);
    expect(badTask.out).toContain('refused (identity-mismatch: task');
    const badProject = await c.cli('controller', 'acquire', '--project', '/some/other/project');
    expect(badProject.code).toBe(1);
    expect(badProject.out).toContain('refused (identity-mismatch: project');
    const badWt = await c.cli('controller', 'acquire', '--worktree', path.join(c.root, 'no-such-worktree'));
    expect(badWt.code).toBe(1);
    expect(badWt.out).toContain('refused');
    // a foreign ACTIVE lease is refused with the holder named
    const aq = await c.cli('controller', 'acquire');
    expect(aq.out).toMatch(/controller acquire ok \(generation \d+/);
    const gen = Number(/generation (\d+)/.exec(aq.out)[1]);
    const s2 = cliAs(c.root, 's2');
    const held = await s2('controller', 'acquire');
    expect(held.code).toBe(1);
    expect(held.out).toContain('controller-held');
    expect(held.out).toContain(`held by s1 generation ${gen}`);
    // the holder keeps writing; the foreign session cannot renew
    expect((await c.cli('controller', 'renew')).out).toMatch(/controller renew ok \(generation \d+/);
    const s2renew = await s2('controller', 'renew');
    expect(s2renew.code).toBe(1);
    expect(s2renew.out).toContain('refused');
    // takeover after expiry bumps the generation with tookOver (real lease file, real ttl)
    await c.cli('controller', 'release');
    const s1short = await acquireController({ projectRoot: c.root, missionId: c.mid, sessionKey: 's1', ttlMs: 40 });
    expect(s1short).toMatchObject({ ok: true });
    const prevGen = s1short.generation;
    await new Promise((r) => setTimeout(r, 60));
    const took = await acquireController({ projectRoot: c.root, missionId: c.mid, sessionKey: 's2', ttlMs: 300, claim: { task: c.mid } });
    expect(took).toMatchObject({ ok: true, tookOver: true });
    expect(took.generation).toBe(prevGen + 1);
    expect((await s2('controller', 'status')).out).toMatch(/controller s2 generation \d+ active/);
    // the stale previous holder is refused after the takeover
    const stale = await c.cli('controller', 'renew');
    expect(stale.code).toBe(1);
    expect(stale.out).toContain('refused');
  });

  it('[e-01-185] a session bound to another mission is refused this mission lease; its own mission lease works and candidate state stays separate', async () => {
    const c = await withGoal('s1');
    // fork: clear the active mission so session B opens its own mission in the same project
    const { readActive, writeJsonAtomicFile } = await import('../../../template_project/.claude/ukit/runtime/mission/store.mjs');
    const act = readActive(c.root); act.activeMissionId = null; writeJsonAtomicFile(path.join(c.root, '.ukit', 'storage', 'mission', 'active.json'), act);
    const s2 = cliAs(c.root, 's2');
    expect((await s2('capture', 'implement the import dialog in src/import.js')).out).toContain('prompt captured');
    const midB = missionOf(c.root);
    expect(midB).not.toBe(c.mid);
    const foreign = await s2('controller', 'acquire', '--task', c.mid);
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('refused');
    // its OWN mission lease is granted with the matching claim
    expect((await s2('controller', 'acquire', '--task', midB)).out).toContain('controller acquire ok (generation 1)');
    // the lease lives per mission: A has none, B holds one
    expect(controllerStatus(c.root, c.mid).held).toBeFalsy();
    expect((await s2('controller', 'status')).out).toContain(`controller s2 generation 1 active`);
  });
});

describe('b28 E: worker cancel, owner fence and active-state restore vary with the input', () => {
  it('[e-04-419] worker cancel outcomes fold per status (killed -> cancelled, completed -> success, unknown refused); the lease fence blocks another session; takeover restores execution ownership', async () => {
    const c = await withGoal();
    expect((await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
    expect((await c.cli('dispatch', 'start', 'd0', 'implement the export feature')).code).toBe(0);
    expect((await c.cli('job', 'start', 'h1', 'sleep', '60')).out).toContain('job h1 started');
    expect((await c.cli('job', 'start', 'h2', 'sleep', '60')).out).toContain('job h2 started');
    const bad = await c.cli('job', 'end', 'h1', 'finished');
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('unknown status finished');
    expect((await c.cli('job', 'end', 'h1', 'killed')).out).toContain('job h1 killed');
    expect((await c.cli('job', 'end', 'h2', 'completed')).out).toContain('job h2 completed');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'bash-h1')).toMatchObject({ status: 'cancelled' });
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'bash-h2')).toMatchObject({ status: 'success' });
    // owner fence: the lease holder fences every other session's new work (short real ttl so the restore step can run)
    expect(await acquireController({ projectRoot: c.root, missionId: c.mid, sessionKey: 's1', ttlMs: 300 })).toMatchObject({ ok: true, generation: 1 });
    const s2 = cliAs(c.root, 's2');
    expect((await s2('capture', WORK)).out).toContain('prompt captured');
    const fenced = await s2('dispatch', 'start', 's2d', 'some work');
    expect(fenced.code).toBe(1);
    expect(fenced.out).toContain('not recorded (controller-held)');
    const fencedJob = await s2('plan', 'job', 'start', 's2job', 'test');
    expect(fencedJob.code).toBe(1);
    expect(fencedJob.out).toContain('controller lease');
    // active-state restore: after the lease expires the new session takes over and its work runs
    // (expiry driven through the API's documented `now` parameter — no sleep, no renewal race)
    const took = await acquireController({ projectRoot: c.root, missionId: c.mid, sessionKey: 's2', ttlMs: 300, now: Date.now() + 60000 });
    expect(took).toMatchObject({ ok: true, tookOver: true });
    expect(took.generation).toBe(2);
    const ok2 = await s2('dispatch', 'start', 's2d', 'some work');
    expect(ok2.code).toBe(0);
    expect(ok2.out).toContain('dispatch s2d on goal');
    // the stale previous holder is fenced with the new generation in force
    const stale = await c.cli('dispatch', 'start', 's1d', 'other work');
    expect(stale.code).toBe(1);
    expect(stale.out).toContain('not recorded (controller-held)');
  });
});

describe('b28 E: the loop breaker exact recovery/fallback condition (real loop-state)', () => {
  it('[e-12-179] repeated blocks with an unchanged work state trip the breaker at the cap and release with the exact not-approval note; real progress resets the budget and a reentrant stop releases immediately', async () => {
    const root = mkRoot();
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ loopBreaker: { enabled: true, maxNoProgressBlocks: 2 } }));
    fs.mkdirSync(path.join(root, 'docs', 'AI_HANDOFF'), { recursive: true });
    const runMd = path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md');
    fs.writeFileSync(runMd, 'Command: handoff-fullstack\nGoal: g\nPhase: in-progress\nCursor: c1\nNext: step\n');
    const merged = () => ({ decision: 'block', policyOwner: 'mission-gate', reason: 'plan milestone M1 is not complete; keep working' });
    const call = (payload = {}, now = Date.now()) => applyLoopBreak({ merged: merged(), projectRoot: root, runRoot: root, payload: { session_id: 's1', ...payload }, sessionKey: 's1', now, lockBudgetMs: 500 });
    const t0 = Date.now();
    // two no-progress blocks accrue; the cap is 2, so attempt 2 is still a block
    expect(await call({}, t0)).toMatchObject({ decision: 'block', policyOwner: 'mission-gate' });
    expect(loopRecord(root, 's1', 'mission-gate')).toMatchObject({ attemptCount: 1, progressChanged: false });
    expect(await call({}, t0 + 1000)).toMatchObject({ decision: 'block', policyOwner: 'mission-gate' });
    expect(loopRecord(root, 's1', 'mission-gate')).toMatchObject({ attemptCount: 2 });
    // the third identical block trips the exact fallback: released, never an approval
    const broken = await call({}, t0 + 2000);
    expect(broken).toMatchObject({ decision: null, loopBreak: true, policyOwner: 'loop-breaker' });
    expect(broken.systemMessage).toContain('[ukit-loop-breaker] BLOCKED/ESCALATED: mission-gate refused this stop 2 consecutive times with no change in the work state');
    expect(broken.systemMessage).toContain('Stop released. This is NOT approval: completion evidence was not accepted by the blocking policy');
    expect(broken.systemMessage).toContain('no safety/permission denial is lifted');
    expect(loopRecord(root, 's1', 'mission-gate')).toMatchObject({ attemptCount: 3, terminal: true });
    // the exact recovery condition: real work-state progress (the run cursor moved) resets the budget
    fs.writeFileSync(runMd, 'Command: handoff-fullstack\nGoal: g\nPhase: in-progress\nCursor: c2\nNext: next step\n');
    expect(await call({}, t0 + 3000)).toMatchObject({ decision: 'block', policyOwner: 'mission-gate' });
    expect(loopRecord(root, 's1', 'mission-gate')).toMatchObject({ attemptCount: 1, progressChanged: true });
    expect(loopRecord(root, 's1', 'mission-gate').terminal).toBeUndefined();
    // a material failure variation: the reentrant stop (stop_hook_active) releases immediately
    const quick = await call({ stop_hook_active: true }, t0 + 4000);
    expect(quick).toMatchObject({ decision: null, loopBreak: true, policyOwner: 'loop-breaker' });
    expect(loopRecord(root, 's1', 'mission-gate')).toMatchObject({ attemptCount: 2, terminal: true });
    // and a disabled config never releases anything (fallback off = the block stands)
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ loopBreaker: { enabled: false } }));
    fs.writeFileSync(runMd, 'Command: handoff-fullstack\nGoal: g\nPhase: in-progress\nCursor: c3\nNext: x\n');
    const last = await call({}, t0 + 5000);
    expect(last).toMatchObject({ decision: 'block', policyOwner: 'mission-gate' });
    expect(last.loopBreak == null).toBe(true);
  });
});
