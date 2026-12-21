// @test-size large — honest resource profile: 2 app-heavy row drives that each build the real
// installed copy once per worker (npm pack → npm i -g into an isolated npm prefix + isolated HOME,
// no registry, no machine state) and drive the INSTALLED runtime modules. All mission state lives
// in per-test temp project roots; no sleeps, no network, no process.env mutation.
//
// Batch 40 lane 4 (pool-plan §"Lane 4 — Sol-review admission recorded evidence artifacts — b39
// lane-3 continuation (V5-01, class=report)", part c/3): one literal it(title('NNN', …)) per
// ledger row, every title byte-contains `[V5-01:NNN]` and the exact master sentence (the composer
// throws on any byte drift); the identity bar (sha16(sentence) === ledger textSha, flip-safe gap
// tie) is asserted in-test via expectRowIdentity. This part carries the 2 installed-copy rows
// V5-01:371/394; the sol/packet rows live in lane4-admission-v501-a.test.js and the mission rows
// in lane4-admission-v501-b.test.js.
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  GOAL_ENTRY, MID, SENTENCES, SOL_REVIEW_ENTRY, SOL_REVIEW_SHIPPED_ENTRY, disposeInstalled,
  ensureInstalled, expectEntryPoints, expectRowIdentity, gitShortHead, insideInstalledPrefix,
  makeTmpTracker, pathOf, seedMission, solTaskState, title,
} from './helpers-lane4.js';
import { addEvidence, readPlan, setCandidate, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);
afterAll(disposeInstalled);

const identity = (id) => {
  expect(expect.getState().currentTestName, `${id} the it() title carries the item id prefix`).toContain(`[V5-01:${id}]`);
  expect(expect.getState().currentTestName, `${id} the it() title byte-contains the master sentence`).toContain(SENTENCES[id]);
  return expectRowIdentity(id);
};

// A temp mission store with a folded plan, used as the recorded-evidence sink for the
// installed-consumer label (the evidence artifact the gap asks for).
const seedPlanRoot = async (name, candidate) => {
  const root = tmp(name);
  seedMission(root, ['s1']);
  await setPlan({ projectRoot: root, missionId: MID, objective: `b40 lane4 ${name} mission` });
  await setCandidate({ projectRoot: root, missionId: MID, id: candidate });
  return root;
};

describe('b40 lane 4 (c/3) — sol-review admission recorded evidence artifacts (V5-01)', () => {
  it(title('371', SENTENCES['371'], 'caller resolution and artifact version are verified before the obligations scoping is trusted as installed-consumer evidence: the INSTALLED sol-review module resolves inside the isolated prefix and is byte-identical to the shipped copy, installed package.json = worktree package.json = the packed tarball name, and the installed obligations mapping changes only the affected obligation and its own evidence (plan-only state misses exactly the final approval; a fingerprint-matched final resolves exactly it; a stale fingerprint reopens exactly it; a foreign task is inactive)'), { timeout: 420_000 }, async () => {
    identity('371');
    const ctx = await ensureInstalled();
    // ACTUAL CALLER RESOLUTION: the driven surface is the installed copy, not source
    const installedSolReview = ctx.installedRel(path.join('template_project', '.claude', 'ukit', 'runtime', 'sol-review.mjs'));
    expect(insideInstalledPrefix(ctx, installedSolReview), 'the driven module is the installed copy, not source').toBe(true);
    expect(insideInstalledPrefix(ctx, pathOf(SOL_REVIEW_ENTRY)), 'a source-level caller never carries the installed-consumer label').toBe(false);
    // ARTIFACT VERSION: installed package.json === worktree package.json === the packed tarball name
    const worktreePkg = JSON.parse(fs.readFileSync(pathOf('package.json'), 'utf8'));
    const installedPkg = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8'));
    expect(installedPkg.name).toBe(worktreePkg.name);
    expect(installedPkg.version).toBe(worktreePkg.version);
    expect(ctx.tarballName).toBe(`ngockhoale-ukit-${worktreePkg.version}.tgz`);
    // packaging completeness: the installed module is byte-identical to the shipped copy
    expect(fs.readFileSync(installedSolReview), 'the installed copy ships the real runtime module').toEqual(fs.readFileSync(pathOf(SOL_REVIEW_SHIPPED_ENTRY)));

    const mod = await import(pathToFileURL(installedSolReview).href);
    const srcMod = await import(pathToFileURL(pathOf(SOL_REVIEW_ENTRY)).href);
    const sid = 's1';
    // the state file is written through the real schema the runtime reads back (schema-tagged)
    const root = tmp('b40-l4-371-');
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });

    // ONLY THE AFFECTED OBLIGATION CHANGES: with only the plan phase recorded, the plan approval
    // is resolved and exactly the final approval is missing — nothing else is claimed missing
    const iso = (t) => new Date(t).toISOString();
    const fp = 'b40-371-final-fingerprint';
    const writeState = (task) => {
      fs.mkdirSync(path.join(root, '.ukit', 'storage', 'sol-review'), { recursive: true });
      fs.writeFileSync(path.join(root, '.ukit', 'storage', 'sol-review', `${sid}.json`),
        JSON.stringify({ schema: 'ukit-sol-review/1', sessionId: sid, activeTaskId: 'T-371', tasks: { 'T-371': task } }));
    };
    writeState(solTaskState(sid, 'T-371', { plan: { verdict: 'ĐỒNG Ý', at: iso(1700000000000) } }).tasks['T-371']);
    expect(mod.solObligations(root, sid, 'T-371').wouldMiss, 'plan-only: exactly the final approval is missing').toEqual(['sol-review-final-approval']);
    expect(mod.solObligations(root, sid, 'T-371')).toMatchObject({ active: true, advisoryOnly: true, degraded: [] });

    // adding the fingerprint-matched final phase changes exactly the final obligation (→ resolved)
    const withFinal = solTaskState(sid, 'T-371', { plan: { verdict: 'ĐỒNG Ý', at: iso(1700000000000) }, final: { verdict: 'ĐẠT', fingerprint: fp, at: iso(1700000001000) } });
    writeState(withFinal.tasks['T-371']);
    expect(mod.solObligations(root, sid, 'T-371', { fingerprint: fp }).wouldMiss, 'matched final: nothing missing').toEqual([]);
    // the evidence (the recorded task record) changed only in its final phase
    expect(mod.readSolState(root, sid).tasks['T-371'].plan).toEqual(withFinal.tasks['T-371'].plan);
    expect(mod.readSolState(root, sid).tasks['T-371'].final).toEqual(withFinal.tasks['T-371'].final);

    // a STALE fingerprint is not the actual final source: exactly the final obligation reopens
    expect(mod.solObligations(root, sid, 'T-371', { fingerprint: 'b40-371-stale' }).wouldMiss, 'stale fingerprint: exactly the final approval reopens').toEqual(['sol-review-final-approval']);
    // parity: the installed mapping behaves identically to source on the same inputs
    expect(mod.solObligations(root, sid, 'T-371', { fingerprint: fp })).toEqual(srcMod.solObligations(root, sid, 'T-371', { fingerprint: fp }));
    // a foreign/absent task is inactive (scoping never leaks across tasks)
    expect(mod.solObligations(root, sid, 'T-absent')).toMatchObject({ active: false, missing: [], advisory: [] });

    // the installed-consumer evidence label is recorded as a plan-evidence artifact (the gap's
    // recorded evidence), and the source-level caller provably cannot satisfy the same label
    const planRoot = await seedPlanRoot('b40-l4-371-plan-', 'c-371');
    const label = {
      callerResolvedInsidePrefix: insideInstalledPrefix(ctx, installedSolReview),
      sourceCallerInsidePrefix: insideInstalledPrefix(ctx, pathOf(SOL_REVIEW_ENTRY)),
      artifactVersionMatch: installedPkg.version === worktreePkg.version && ctx.tarballName === `ngockhoale-ukit-${worktreePkg.version}.tgz`,
      installedBytesMatchShipped: fs.readFileSync(installedSolReview).equals(fs.readFileSync(pathOf(SOL_REVIEW_SHIPPED_ENTRY))),
      planOnlyWouldMiss: mod.solObligations(root, sid, 'T-371').wouldMiss,
      matchedWouldMiss: mod.solObligations(root, sid, 'T-371', { fingerprint: fp }).wouldMiss,
      staleWouldMiss: mod.solObligations(root, sid, 'T-371', { fingerprint: 'b40-371-stale' }).wouldMiss,
    };
    expect(label.callerResolvedInsidePrefix).toBe(true);
    expect(label.sourceCallerInsidePrefix, 'the source-level caller can never satisfy the same precondition').toBe(false);
    expect(label).toMatchObject({ artifactVersionMatch: true, installedBytesMatchShipped: true, planOnlyWouldMiss: ['sol-review-final-approval'], matchedWouldMiss: [], staleWouldMiss: ['sol-review-final-approval'] });
    expect(await addEvidence({
      projectRoot: planRoot, missionId: MID, kind: 'verification', ref: 'b40-lane4-371', ok: true,
      summary: `installed-consumer evidence for obligations scoping: caller inside prefix=${label.callerResolvedInsidePrefix} (source caller=${label.sourceCallerInsidePrefix}), artifact version match=${label.artifactVersionMatch}, installed bytes match shipped=${label.installedBytesMatchShipped}, wouldMiss plan-only=${JSON.stringify(label.planOnlyWouldMiss)} matched=${JSON.stringify(label.matchedWouldMiss)} stale=${JSON.stringify(label.staleWouldMiss)}`,
      candidate: 'c-371',
    })).toMatchObject({ ok: true });
    const ev = readPlan(planRoot, MID).evidence.find((e) => e.ref === 'b40-lane4-371');
    expect(ev).toMatchObject({ kind: 'verification', ref: 'b40-lane4-371', ok: true, candidate: 'c-371', stale: false });
    expect(ev.summary).toContain('caller inside prefix=true');
    expectEntryPoints();
  }, 420_000);

  it(title('394', SENTENCES['394'], 'caller resolution and artifact version are verified before the goal replay is trusted as installed-consumer evidence: the INSTALLED goal module resolves inside the isolated prefix and is byte-identical to the shipped copy, installed package.json = worktree package.json = the packed tarball name, and the installed replay behaves identically to source on the same store (own dispatches replay exactly, and after an actual session change the resuming session recognizes the previous session as a predecessor with its open work)'), { timeout: 420_000 }, async () => {
    identity('394');
    const ctx = await ensureInstalled();
    // ACTUAL CALLER RESOLUTION + ARTIFACT VERSION for the goal module
    const installedGoal = ctx.installedRel(path.join('template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'));
    expect(insideInstalledPrefix(ctx, installedGoal), 'the driven goal module is the installed copy, not source').toBe(true);
    expect(insideInstalledPrefix(ctx, pathOf(GOAL_ENTRY)), 'a source-level caller never carries the installed-consumer label').toBe(false);
    const worktreePkg = JSON.parse(fs.readFileSync(pathOf('package.json'), 'utf8'));
    const installedPkg = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8'));
    expect(installedPkg.name).toBe(worktreePkg.name);
    expect(installedPkg.version).toBe(worktreePkg.version);
    expect(ctx.tarballName).toBe(`ngockhoale-ukit-${worktreePkg.version}.tgz`);
    expect(fs.readFileSync(installedGoal), 'the installed goal module is byte-identical to the shipped copy').toEqual(fs.readFileSync(pathOf(GOAL_ENTRY)));

    const mod = await import(pathToFileURL(installedGoal).href);
    const srcMod = await import(pathToFileURL(pathOf(GOAL_ENTRY)).href);

    // ORIGINAL REPLAY through the INSTALLED module: s1's own view replays its recorded dispatch
    const root = tmp('b40-l4-394-');
    seedMission(root, ['s1', 's2']);
    await setPlan({ projectRoot: root, missionId: MID, objective: 'b40 lane4 394 mission' });
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-394' });
    expect(await mod.dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-394', description: 'b40 installed replay drive', background: true, now: 1700000000000 })).toMatchObject({ ok: true, activated: true });
    const s1 = mod.goalStatus(root, MID, 's1');
    expect(s1.goalId).toMatch(/^G-/);
    expect(s1.dispatches).toEqual([expect.objectContaining({ toolUseId: 'tu-394', status: 'running', background: true })]);
    expect(s1.openJobs, 'the running handoff is recognized as open work').toHaveLength(1);
    // parity: the installed replay is identical to source on the same store
    expect(s1).toEqual(srcMod.goalStatus(root, MID, 's1'));

    // ACTUAL SESSION CHANGE: work resumes under s2 — s1 is recognized as a predecessor WITH its
    // open work, through the installed module, identically to source
    const preds = mod.predecessorGoals(root, MID, { exclude: 's2' });
    expect(preds.map((p) => p.sessionKey)).toEqual(['s1']);
    expect(preds[0].goal.dispatches).toEqual([expect.objectContaining({ toolUseId: 'tu-394', status: 'running' })]);
    expect(preds[0].goal.openJobs).toHaveLength(1);
    expect(preds).toEqual(srcMod.predecessorGoals(root, MID, { exclude: 's2' }));
    // the resuming session has nothing of its own yet; s2 only appears once it has goal work
    expect(mod.goalStatus(root, MID, 's2')).toBeNull();
    expect(mod.predecessorGoals(root, MID, { exclude: null }).map((p) => p.sessionKey)).toEqual(['s1']);

    // the installed-consumer evidence label is recorded as a plan-evidence artifact
    const planRoot = await seedPlanRoot('b40-l4-394-plan-', 'c-394');
    const label = {
      callerResolvedInsidePrefix: insideInstalledPrefix(ctx, installedGoal),
      sourceCallerInsidePrefix: insideInstalledPrefix(ctx, pathOf(GOAL_ENTRY)),
      artifactVersionMatch: installedPkg.version === worktreePkg.version && ctx.tarballName === `ngockhoale-ukit-${worktreePkg.version}.tgz`,
      installedBytesMatchShipped: fs.readFileSync(installedGoal).equals(fs.readFileSync(pathOf(GOAL_ENTRY))),
      replayParity: JSON.stringify(s1) === JSON.stringify(srcMod.goalStatus(root, MID, 's1')),
      predecessorParity: JSON.stringify(preds) === JSON.stringify(srcMod.predecessorGoals(root, MID, { exclude: 's2' })),
      predecessorOpenJobs: preds[0]?.goal.openJobs.length ?? 0,
    };
    expect(label).toMatchObject({ callerResolvedInsidePrefix: true, sourceCallerInsidePrefix: false, artifactVersionMatch: true, installedBytesMatchShipped: true, replayParity: true, predecessorParity: true, predecessorOpenJobs: 1 });
    expect(await addEvidence({
      projectRoot: planRoot, missionId: MID, kind: 'verification', ref: 'b40-lane4-394', ok: true,
      summary: `installed-consumer evidence for goal replay: caller inside prefix=${label.callerResolvedInsidePrefix} (source caller=${label.sourceCallerInsidePrefix}), artifact version match=${label.artifactVersionMatch}, installed bytes match shipped=${label.installedBytesMatchShipped}, replay parity=${label.replayParity}, predecessor parity=${label.predecessorParity} with ${label.predecessorOpenJobs} open job(s) recognized after the session change`,
      candidate: 'c-394',
    })).toMatchObject({ ok: true });
    expectEntryPoints();
  }, 420_000);
});
