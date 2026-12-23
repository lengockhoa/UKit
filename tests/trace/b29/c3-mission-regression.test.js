// @test-size small
// b29 lane C3 focused regression + mission dependency recheck (stop-coordinator.mjs,
// mission/plan.mjs, mission/journal.mjs via the b26 shared helpers): the pre-execution
// denial/block-breaker reconciliation had NO coverage at all, so its release-as-unenforceable
// break-down is proven here exactly — the exact-cause releasable block is released, an
// independent obligation or a non-releasable owner vetoes the release, and a denial against an
// allowed stop stays truthful (V5-11:031, V5-13:031, V5-13:127, V5-16:031). The plan <-> stop
// integration dependency is rechecked through real state: owner STOP recorded by the journal
// governs stop-coordinator's view of the session (V5-13:224), and primary/worker session
// handoff keeps results attributable to the session that produced them (V5-06:120). Cases: 3
import { describe, expect, it } from 'vitest';
import { coordinateStopDecisions, reconcilePretoolDenial } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { setPlan, addEvidence, readPlan, missionOwnerStopFor } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { cleanRoots, setup } from '../b26/_laneB-helpers.js';

const WATCHDOG_PROVENANCE = '[ukit-stop-coordinator] task-watchdog also requested a block: ';
const DENIAL = { tool: 'Bash', count: 3, reason: 'yarn release gate is unmet: release-verify' };
const merge = (over = {}) => ({ decision: 'block', reason: DENIAL.reason, policyOwner: 'task-watchdog', policies: ['task-watchdog'], ...over });

describe('b29 C3: focused regression and mission dependencies', () => {
  it('[C3-pretool-denial-regression-031] the pre-execution denial break-down is proven exactly: the releasable exact-cause block is released as unenforceable, while an independent obligation, a foreign cause or a fail-closed owner veto the release', () => {
    // releasable: same primary cause, releasable owner, no independent obligation
    const released = reconcilePretoolDenial(merge(), DENIAL);
    expect(released).toMatchObject({ decision: null, pretoolBlocked: true, policyOwner: 'pretool-block-breaker' });
    expect(released.systemMessage).toContain('denied 3 time(s) by Bash');
    expect(released.systemMessage).toContain('NOT approval');
    // regression guard: a provenance segment in the merged reason is an INDEPENDENT obligation — the release is vetoed
    const vetoed = reconcilePretoolDenial(merge({ reason: `${DENIAL.reason}\n${WATCHDOG_PROVENANCE}second obligation` }), DENIAL);
    expect(vetoed).toMatchObject({ decision: 'block', policyOwner: 'task-watchdog' });
    expect(vetoed.pretoolBlocked).toBeUndefined();
    // a different cause is never treated as the denied obligation
    const foreign = reconcilePretoolDenial(merge({ reason: 'a different blocker entirely' }), DENIAL);
    expect(foreign.decision).toBe('block');
    // fail-closed infrastructure blockers are never released by a denial
    const failClosed = reconcilePretoolDenial(merge({ policyOwner: 'fail-closed' }), DENIAL);
    expect(failClosed).toMatchObject({ decision: 'block', policyOwner: 'fail-closed' });
    // an allowed (non-block) stop with an exhausted denial stays truthful: BLOCKED_AND_STOP, never COMPLETE
    const allowed = reconcilePretoolDenial({ decision: null, policyOwner: 'none' }, DENIAL);
    expect(allowed.pretoolBlocked).toBe(true);
    expect(allowed.decision).toBe(null);
    expect(allowed.systemMessage).toContain('BLOCKED — not COMPLETE');
    // no denial: the merge is returned unchanged
    const untouched = merge({ systemMessage: 'note' });
    expect(reconcilePretoolDenial(untouched, null)).toEqual(untouched);
    // coordination precondition: the same merge really is the watchdog's coordinated block
    expect(coordinateStopDecisions({ watchdog: { kind: 'block', reason: DENIAL.reason } })).toMatchObject({ decision: 'block', policyOwner: 'task-watchdog' });
  });

  it('[C3-mission-stop-dependency-224] the plan <-> stop integration dependency is rechecked on real state: a journal owner STOP is visible to the stop coordinator for that session only, and plan records read back through the same reader', async () => {
    const c = setup('s1');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship the release', milestones: [{ id: 'A', title: 'implement' }] });
    expect(readPlan(c.projectRoot, c.missionId).objective).toBe('ship the release');
    // dependency recheck: an owner STOP recorded through the journal governs the stop coordinator's session view
    expect(missionOwnerStopFor(c.projectRoot, ['s1'])).toBe(false);
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'dừng lại', ownerStop: true });
    expect(missionOwnerStopFor(c.projectRoot, ['s1'])).toBe(true);
    // a different session is not governed by another session's STOP
    expect(missionOwnerStopFor(c.projectRoot, ['s2'])).toBe(false);
    // the plan reader still sees the milestone state after the STOP record landed (integration, not corruption)
    expect(readPlan(c.projectRoot, c.missionId).milestones.map((m) => m.id)).toEqual(['A']);
  });

  it('[C3-primary-worker-handoff-120] primary and worker Skill handoff stays attributable: a non-holder cannot write results while the primary holds the lease, the worker takeover stamps its own generation, and the primary\'s records keep theirs', async () => {
    const c = setup('s1');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'handoff proof', milestones: [{ id: 'A' }] });
    // the primary session holds the controller lease
    const { acquireController } = await import('../../../template_project/.claude/ukit/runtime/mission/controller.mjs');
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', ttlMs: 60_000 });
    // primary session writes evidence: attributed to s1 WITH the held lease generation
    await addEvidence({ projectRoot: c.projectRoot, missionId: c.missionId, kind: 'release-verify', ref: 'rv-1', sessionKey: 's1' });
    // worker session (no lease) cannot write results while the primary holds the lease: refused, nothing recorded
    const refused = await addEvidence({ projectRoot: c.projectRoot, missionId: c.missionId, kind: 'review', ref: 'rev-1', sessionKey: 'worker-2' });
    expect(refused).toMatchObject({ ok: false, reason: 'controller-held' });
    // the worker takes over after the primary's lease expires (driven through the documented `now`, no sleep): a NEW generation is minted,
    // the worker's result carries worker + its own generation (a live lease is never stolen)
    const takeover = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'worker-2', ttlMs: 60000, now: Date.now() + 3_600_000 });
    expect(takeover).toMatchObject({ ok: true, tookOver: true });
    expect(takeover.generation).toBeGreaterThan(1);
    await addEvidence({ projectRoot: c.projectRoot, missionId: c.missionId, kind: 'review', ref: 'rev-1', sessionKey: 'worker-2' });
    const st = readPlan(c.projectRoot, c.missionId);
    const byKind = Object.fromEntries(st.evidence.map((e) => [e.kind, e.by ?? {}]));
    expect(byKind['release-verify'].session).toBe('s1');
    expect(byKind['release-verify'].generation).toBe(1); // the prior controller's record keeps ITS generation
    expect(byKind.review.session).toBe('worker-2');
    expect(byKind.review.generation).toBe(takeover.generation); // never borrows the primary's generation
  });
});
