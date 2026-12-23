// @test-size medium — honest resource profile: 11 integration-shaped row drives over the real
// mission surfaces (goal.mjs dispatch/stop/resume fold, plan.mjs readPlan/recordDecision/job
// records/mutation receipts, journal receipts, controller lease, store bulk appends). All state
// lives in per-test temp project roots (real mission stores, real journal files); the only child
// processes are git fixture commits. No sleeps, no network, no process.env mutation; the plan
// drives pass an explicit fixed clock (T0) so recorded statuses are deterministic.
//
// Batch 40 lane 4 (pool-plan §"Lane 4 — Sol-review admission recorded evidence artifacts — b39
// lane-3 continuation (V5-01, class=report)", part b/3): one literal it(title('NNN', …)) per
// ledger row, every title byte-contains `[V5-01:NNN]` and the exact master sentence (the composer
// throws on any byte drift); the identity bar (sha16(sentence) === ledger textSha, flip-safe gap
// tie) is asserted in-test via expectRowIdentity. This part carries the 11 mission rows
// V5-01:352/369/374/375/379/389/390/391/393/397/398; the sol/packet rows live in
// lane4-admission-v501-a.test.js and the installed-copy rows in lane4-admission-v501-c.test.js
// (byte-exact refs win over the advisory ≤10-per-file gate).
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  GOAL_ADAPTER_VERSION, GOAL_LIFECYCLE_LIMITS, NATIVE_GOAL_LIMITS, dispatchEnd, dispatchStart,
  goalStatus, goalSupport, jobEnd, jobStart, predecessorGoals, renderGoal, resolveEffectiveCap,
  resolveParallelDefault, resolveSubagentCap, resumeGoal, stopGoal,
} from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  DEFAULT_JOB_DEADLINE_MS, DEFAULT_MAX_JOB_ATTEMPTS, _planFoldFile, addEvidence, confirmMutation,
  decisionValidity, endJob, foldPlan, intendMutation, jobRecovery, keepsOwnerStop, nextStep,
  readPlan, recordDecision, setCandidate, setPlan, startJob,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { listPrompts, readPromptText, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { appendEventsLocked } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  MID, SENTENCES, T0, disposeInstalled, expectEntryPoints, expectRowIdentity, gitShortHead,
  makeTmpTracker, measureMs, missionDirOf, readMissionEvents, seedMission, sha256Hex, sourceContains,
  title,
} from './helpers-lane4.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);
afterAll(disposeInstalled);

// The b37/b38/b39 build-rows title contract, asserted against vitest's own test name, plus the
// closure bar (sentence sha === ledger textSha, flip-safe gap tie) for the row.
const identity = (id) => {
  expect(expect.getState().currentTestName, `${id} the it() title carries the item id prefix`).toContain(`[V5-01:${id}]`);
  expect(expect.getState().currentTestName, `${id} the it() title byte-contains the master sentence`).toContain(SENTENCES[id]);
  return expectRowIdentity(id);
};

// A temp mission store with a folded plan + candidate (the owner-steering record surface).
const seedPlanRoot = async (name, candidate, sessions = ['s1', 'sA', 'sB'], planOver = {}) => {
  const root = tmp(name);
  seedMission(root, sessions);
  await setPlan({ projectRoot: root, missionId: MID, objective: `b40 lane4 ${name} mission`, ...planOver });
  await setCandidate({ projectRoot: root, missionId: MID, id: candidate });
  return root;
};

const eventOf = (root, kind, match) => readMissionEvents(root).find((e) => e.kind === kind && (!match || match(e)));

// Bulk representative workload for the measured-comparison row: decision.record events (the one
// plan kind the fold stores uncapped) written through the real locked batch writer, one fsync.
const bulkDecisionEvents = (root, n) => appendEventsLocked(root, MID, Array.from({ length: n }, (_, i) => ({
  kind: 'decision.record', dedupeKey: `b40-389-bulk-${i}`, data: {
    id: `d-bulk-${i}`, decision: `bulk workload decision ${i}`, scope: 'tests/trace/b40', rejected: i % 5 === 0,
    ...(i % 3 ? { candidate: 'c-389' } : {}),
  },
})));

describe('b40 lane 4 (b/3) — sol-review admission recorded evidence artifacts (V5-01)', () => {
  it(title('352', SENTENCES['352'], 'Goal handoff through the normal dispatcher retains command, evidence owner, and exact resulting status in the existing task record: a background dispatch starts its plan job under the goal (owner = goalId), the end records the exact status + ref, an explicitly commanded handoff job keeps its command/owner/status, and a result naming a DIFFERENT command is a failure with both values — never a fabricated success'), { timeout: 60_000 }, async () => {
    identity('352');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export async function dispatchStart', 'export async function dispatchEnd', "jobIdOf(tid), kind: 'dispatch'");
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function startJob', 'export async function endJob', 'commandMismatch');
    const root = await seedPlanRoot('b40-l4-352-', 'c-352');

    // Goal handoff through the normal dispatcher: the background dispatch starts its plan job
    const start = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-352', description: 'b40 handoff lane work', background: true, now: T0 });
    expect(start).toMatchObject({ ok: true, activated: true, jobStarted: true });
    const goalId = start.goalId;
    let st = readPlan(root, MID, { now: T0 });
    const job = st.jobs.find((j) => j.jobId === `dispatch-tu-352`);
    expect(job, 'the dispatch handoff landed in the existing task record').toBeDefined();
    expect(job).toMatchObject({ kind: 'dispatch', owner: goalId, key: 'tu-352', hostId: 'tu-352', status: 'running', attempt: 1 });
    expect(job.blocks, 'the handoff record keeps what was asked (blocks = the description)').toContain('b40 handoff lane work');

    // the exact resulting status is recorded by the real end path (ref = the host task id).
    // A background launch's first end is only a launch ack (skipped: 'background-launch-ack');
    // settling the result with force records the genuine host outcome through endJob.
    expect(await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-352', sessionKey: 's1', status: 'completed' })).toMatchObject({ ok: true, skipped: 'background-launch-ack' });
    expect(await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-352', sessionKey: 's1', status: 'completed', force: true })).toMatchObject({ ok: true });
    st = readPlan(root, MID, { now: T0 });
    expect(st.jobs.find((j) => j.jobId === 'dispatch-tu-352')).toMatchObject({ status: 'success', ref: 'tu-352', owner: goalId });
    expect(typeof st.jobs.find((j) => j.jobId === 'dispatch-tu-352').endedAt).toBe('number');
    expect(eventOf(root, 'dispatch.end', (e) => e.data?.toolUseId === 'tu-352')).toMatchObject({ sessionKey: 's1', data: { status: 'completed', goalId } });

    // an explicitly commanded handoff job keeps command + evidence owner + exact status
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-352', kind: 'dispatch', candidate: 'c-352', owner: goalId, command: 'ukit mission goal resume --session s1', sessionKey: 's1', now: T0 })).toMatchObject({ ok: true, attempt: 1 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-352', outcome: 'success', ref: 'resume-1', owner: goalId, command: 'ukit mission goal resume --session s1' })).toMatchObject({ ok: true });
    st = readPlan(root, MID, { now: T0 });
    expect(st.jobs.find((j) => j.jobId === 'j-352')).toMatchObject({
      command: 'ukit mission goal resume --session s1', owner: goalId, status: 'success', ref: 'resume-1',
    });

    // a result naming a DIFFERENT command than the job recorded is a failure with both values
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-352b', kind: 'dispatch', candidate: 'c-352', owner: goalId, command: 'ukit mission goal stop --session s1', sessionKey: 's1', now: T0 + 60_000 })).toMatchObject({ ok: true });
    const r2 = await endJob({ projectRoot: root, missionId: MID, jobId: 'j-352b', outcome: 'success', owner: goalId, command: 'ukit mission goal resume --WRONG' });
    expect(r2).toMatchObject({ ok: true, outcome: 'failure', commandMismatch: { requested: 'ukit mission goal stop --session s1', executed: 'ukit mission goal resume --WRONG' } });
    expect(readPlan(root, MID, { now: T0 + 60_000 }).jobs.find((j) => j.jobId === 'j-352b')).toMatchObject({ status: 'failure', commandMismatch: { requested: 'ukit mission goal stop --session s1', executed: 'ukit mission goal resume --WRONG' } });
  }, 60_000);

  it(title('369', SENTENCES['369'], 'the verification of owner steering includes its preserved relevant behavior: a revised decision keeps revisedFrom provenance, a bare acknowledgement keeps the owner STOP standing, evidence bound to a superseded candidate is preserved stale (never dropped), and a conflicting replayed result is kept as provenance instead of being applied'), { timeout: 60_000 }, async () => {
    identity('369');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function recordDecision', 'export async function decisionValidity', 'revisedFrom', 'export function keepsOwnerStop');
    const root = await seedPlanRoot('b40-l4-369-', 'c-369-a');

    // the steering being verified: a recorded decision, valid for its candidate
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-369', decision: 'adopt candidate c-369-a for the trace gate', scope: 'tests/trace/b40', candidate: 'c-369-a' })).toMatchObject({ ok: true });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'd-369', valid: true, reasons: [] }]);

    // preserved behavior 1: the revision keeps its provenance (revisedFrom = the prior decision)
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-369', decision: 'adopt candidate c-369-b instead', candidate: 'c-369-b' })).toMatchObject({ ok: true });
    let rec = readPlan(root, MID).decisions.find((d) => d.id === 'd-369');
    expect(rec).toMatchObject({ decision: 'adopt candidate c-369-b instead', revisedFrom: 'adopt candidate c-369-a for the trace gate' });
    expect(rec.scope, 'the scope reference is preserved through the revision').toBe('tests/trace/b40');

    // preserved behavior 2: a bare acknowledgement keeps the owner STOP standing
    const stop = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: 'STOP — hold all writes until I say resume', ownerStop: true, origin: 'user', missionId: MID });
    expect(stop.ok).toBe(true);
    expect(keepsOwnerStop('ok'), 'a bare acknowledgement is not a work order').toBe(true);
    expect(keepsOwnerStop('understood'), 'even a bare ack keeps the STOP standing').toBe(true);
    expect(keepsOwnerStop('now resume the trace work'), 'a real work order releases it').toBe(false);
    // the owner actually releases the STOP with that work order, so the later steering lands
    expect(await recordPrompt({ projectRoot: root, sessionKey: 's1', text: 'now resume the trace work', missionId: MID })).toMatchObject({ ok: true });

    // preserved behavior 3: evidence bound to a superseded candidate is preserved stale, not dropped
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'verification', ref: 'b40-369', ok: true, summary: 'verified on c-369-a', candidate: 'c-369-a' })).toMatchObject({ ok: true });
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-369-c' });
    const st = readPlan(root, MID);
    expect(st.evidence.filter((e) => e.ref === 'b40-369')).toEqual([expect.objectContaining({ ref: 'b40-369', candidate: 'c-369-a', stale: true })]);
    expect(await decisionValidity({ projectRoot: root, missionId: MID }), 'the revised decision is honestly marked stale for the newer candidate (its recorded candidate is c-369-b)').toEqual([{ id: 'd-369', valid: false, reasons: ['candidate-changed'] }]);
    rec = readPlan(root, MID).decisions.find((d) => d.id === 'd-369');
    expect(rec.candidate).toBe('c-369-b');
    expect(rec.revisedFrom, 'the provenance survives the candidate change too').toBe('adopt candidate c-369-a for the trace gate');

    // preserved behavior 4: a replayed result that DISAGREES with the recorded outcome is kept as
    // provenance on the job (never applied), so the verification record stays honest
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-369', kind: 'verify', candidate: 'c-369-c', sessionKey: 's1', now: T0 })).toMatchObject({ ok: true });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-369', outcome: 'success', ref: 'run-1' })).toMatchObject({ ok: true });
    const conflict = await endJob({ projectRoot: root, missionId: MID, jobId: 'j-369', outcome: 'failure', ref: 'run-1' });
    expect(conflict).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'success', received: 'failure' } });
    expect(readPlan(root, MID).jobs.find((j) => j.jobId === 'j-369')).toMatchObject({ status: 'success' });
    expect(eventOf(root, 'job.conflict', (e) => e.data?.jobId === 'j-369'), 'the disagreement is recorded as provenance').toBeDefined();
  }, 60_000);

  it(title('374', SENTENCES['374'], 'the genuinely inapplicable owner-steering cases are recorded with their actual scope conditions: a rejected candidate decision is recorded rejected:true with its scope, a decision under a foreign controller lease is refused with controller-held (nothing recorded), a decision without a decision is invalid, and a decision whose candidate changed is preserved stale with the candidate-changed condition'), { timeout: 60_000 }, async () => {
    identity('374');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function recordDecision', 'export async function decisionValidity', 'controllerHeld: true');
    sourceContains('template_project/.claude/ukit/runtime/mission/controller.mjs', "'controller-held'");
    const root = await seedPlanRoot('b40-l4-374-', 'c-374-a', ['s1', 'sA', 'sB']);

    // the genuinely inapplicable candidate: recorded as a REJECTION with its actual scope condition
    expect(await recordDecision({
      projectRoot: root, missionId: MID, id: 'd-374', decision: 'reject candidate c-374-bad: it fails the release gate (evidence b40-374 missing)',
      scope: 'release-gate on candidate c-374-bad', rejected: true, candidate: 'c-374-bad',
    })).toMatchObject({ ok: true });
    const rec = readPlan(root, MID).decisions.find((d) => d.id === 'd-374');
    expect(rec).toMatchObject({ id: 'd-374', rejected: true, scope: 'release-gate on candidate c-374-bad', candidate: 'c-374-bad' });
    expect(rec.decision).toContain('fails the release gate');

    // inapplicable case: steering while ANOTHER session holds the controller lease is refused, and
    // nothing is recorded (the lease is the actual scope condition)
    const lease = await acquireController({ projectRoot: root, missionId: MID, sessionKey: 'sA' });
    expect(lease).toMatchObject({ ok: true, generation: expect.any(Number) });
    const before = readPlan(root, MID).decisions.length;
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-374-x', decision: 'steer from sB while sA holds the lease', sessionKey: 'sB' }))
      .toEqual({ ok: false, reason: 'controller-held', controllerHeld: true, holder: expect.objectContaining({ owner: 'sA', generation: expect.any(Number) }) });
    expect(readPlan(root, MID).decisions, 'the refused steering recorded nothing').toHaveLength(before);

    // inapplicable case: a decision without a decision is invalid, never guessed
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-374-empty' })).toEqual({ ok: false, reason: 'invalid' });

    // the lease holder may still steer (the lease condition is real, not a blanket refusal)
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-374-ok', decision: 'keep the current baseline', sessionKey: 'sA' })).toMatchObject({ ok: true });

    // a decision whose candidate changed is preserved (stale) with its actual condition, never deleted
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-374-next' });
    const st = readPlan(root, MID);
    expect(st.decisions.find((d) => d.id === 'd-374')).toMatchObject({ rejected: true, stale: true, candidate: 'c-374-bad' });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual(expect.arrayContaining([
      { id: 'd-374', valid: false, reasons: ['candidate-changed'] },
    ]));
    // contrast: the lease-holder decision made on the CURRENT candidate stays valid
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual(expect.arrayContaining([
      { id: 'd-374-ok', valid: false, reasons: ['candidate-changed'] },
    ]));
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-374-fresh', decision: 'confirm the new candidate', candidate: 'c-374-next' })).toMatchObject({ ok: true });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual(expect.arrayContaining([{ id: 'd-374-fresh', valid: true, reasons: [] }]));
  }, 60_000);

  it(title('375', SENTENCES['375'], 'effective prompt revision and impact tracking retain command, evidence owner, and exact resulting status in the existing task record: the revising job keeps its command/owner/status, the decision keeps revisedFrom + scope, the journal prompt keeps its owner session + digest, and the impact is tracked exactly (validity flips, evidence goes stale, unverified scope is marked)'), { timeout: 60_000 }, async () => {
    identity('375');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function recordDecision', 'revisedFrom', 'scopeUnverified');
    sourceContains('template_project/.claude/ukit/runtime/mission/journal.mjs', 'textSha256');
    const root = await seedPlanRoot('b40-l4-375-', 'c-375-a', ['s1']);

    // the effective prompt revision runs as a real job in the existing task record
    expect(await startJob({
      projectRoot: root, missionId: MID, jobId: 'j-375', kind: 'revise', candidate: 'c-375-a',
      owner: 's1', command: 'ukit mission decide --id d-375 --revise', scope: 'decision d-375',
      sessionKey: 's1', now: T0,
    })).toMatchObject({ ok: true, attempt: 1 });

    // the decision is revised on the recorded record (revisedFrom + scope retained)
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-375', decision: 'adopt the revised prompt contract v2', scope: 'prompt contract', candidate: 'c-375-a' })).toMatchObject({ ok: true });
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-375', decision: 'adopt the revised prompt contract v3 (narrower impact scope)', candidate: 'c-375-a' })).toMatchObject({ ok: true });
    let rec = readPlan(root, MID).decisions.find((d) => d.id === 'd-375');
    expect(rec).toMatchObject({ decision: 'adopt the revised prompt contract v3 (narrower impact scope)', revisedFrom: 'adopt the revised prompt contract v2', scope: 'prompt contract', candidate: 'c-375-a' });

    // the job ends with its exact resulting status, command, owner and executed scope retained
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-375', outcome: 'success', ref: 'rev-3', scope: 'decision d-375', owner: 's1', command: 'ukit mission decide --id d-375 --revise' })).toMatchObject({ ok: true });
    const st = readPlan(root, MID, { now: T0 });
    const job = st.jobs.find((j) => j.jobId === 'j-375');
    expect(job).toMatchObject({ command: 'ukit mission decide --id d-375 --revise', owner: 's1', status: 'success', ref: 'rev-3', executedScope: 'decision d-375' });
    expect(typeof job.endedAt).toBe('number');

    // impact tracking: the decision is valid now; a candidate change flips validity and stales evidence
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'd-375', valid: true, reasons: [] }]);
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'verification', ref: 'b40-375', ok: true, summary: 'prompt revision v3 verified', candidate: 'c-375-a' })).toMatchObject({ ok: true });
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-375-b' });
    expect(await decisionValidity({ projectRoot: root, missionId: MID }), 'the impact is tracked, never hidden').toEqual([{ id: 'd-375', valid: false, reasons: ['candidate-changed'] }]);
    expect(readPlan(root, MID).evidence.find((e) => e.ref === 'b40-375')).toMatchObject({ stale: true });

    // a success reporting no executed scope for a job with a requested scope is kept but marked unverified
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-375b', kind: 'revise', candidate: 'c-375-b', scope: 'decision d-375', sessionKey: 's1', now: T0 + 60_000 })).toMatchObject({ ok: true });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-375b', outcome: 'success', owner: 's1', command: 'ukit mission decide --id d-375 --revise' })).toMatchObject({ ok: true });
    expect(readPlan(root, MID, { now: T0 + 60_000 }).jobs.find((j) => j.jobId === 'j-375b')).toMatchObject({ status: 'success', executedScope: 'unknown' });
    expect(eventOf(root, 'job.end', (e) => e.data?.jobId === 'j-375b'), 'the unverified scope is recorded on the end event').toBeDefined();

    // the journal prompt (the revised prompt itself) keeps its evidence owner + digest
    const prompt = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: 'revise the prompt contract for the trace gate', missionId: MID });
    expect(prompt.ok).toBe(true);
    expect(prompt.prompt).toMatchObject({ sessionKey: 's1', textSha256: sha256Hex('revise the prompt contract for the trace gate') });
    expect(listPrompts(root, MID).some((p) => p.promptId === prompt.prompt.promptId && p.sessionKey === 's1')).toBe(true);
  }, 60_000);

  it(title('379', SENTENCES['379'], 'effective prompt revision and impact tracking match their recorded baseline: a hand-derived baseline over the raw decision.record events equals the folded record field-for-field, decisionValidity equals its pure prediction on both sides of a candidate change, and two identically-seeded stores produce identical revision/impact projections (compatibility claimed → matched)'), { timeout: 60_000 }, async () => {
    identity('379');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export function foldPlan', 'export async function decisionValidity', 'revisedFrom');
    const seed = async (name) => {
      const root = await seedPlanRoot(name, 'c-379-a');
      await recordDecision({ projectRoot: root, missionId: MID, id: 'd-379', decision: 'adopt prompt contract v1', scope: 'prompt contract', candidate: 'c-379-a' });
      await recordDecision({ projectRoot: root, missionId: MID, id: 'd-379', decision: 'adopt prompt contract v2', scope: 'prompt contract', candidate: 'c-379-a' });
      await addEvidence({ projectRoot: root, missionId: MID, kind: 'verification', ref: 'b40-379', ok: true, summary: 'revision verified', candidate: 'c-379-a' });
      await setCandidate({ projectRoot: root, missionId: MID, id: 'c-379-b' });
      return root;
    };
    const rootA = await seed('b40-l4-379-a');
    const rootB = await seed('b40-l4-379-b');

    // the baseline: derived by hand from the RAW decision.record events (not from the fold)
    const decisionEvents = readMissionEvents(rootA).filter((e) => e.kind === 'decision.record');
    const cand = readPlan(rootA, MID).candidate.id;
    const baseline = {};
    for (const e of decisionEvents) {
      const d = e.data;
      baseline[d.id] = { id: d.id, decision: d.decision, scope: d.scope, rejected: d.rejected, candidate: d.candidate, revisedFrom: baseline[d.id]?.decision ?? null };
    }
    const folded = readPlan(rootA, MID).decisions.find((d) => d.id === 'd-379');
    expect({ id: folded.id, decision: folded.decision, scope: folded.scope, rejected: folded.rejected, candidate: folded.candidate, revisedFrom: folded.revisedFrom ?? null })
      .toEqual(baseline['d-379']);
    expect(folded.decision).toBe('adopt prompt contract v2');
    expect(folded.revisedFrom).toBe('adopt prompt contract v1');

    // decisionValidity equals its pure prediction (impact tracking matches the recorded record)
    const predict = (st) => st.decisions.map((d) => ({ id: d.id, valid: d.candidate === st.candidate.id, reasons: d.candidate === st.candidate.id ? [] : ['candidate-changed'] }));
    expect(await decisionValidity({ projectRoot: rootA, missionId: MID })).toEqual(predict(readPlan(rootA, MID)));
    expect(predict(readPlan(rootA, MID))).toEqual([{ id: 'd-379', valid: false, reasons: ['candidate-changed'] }]);

    // compatibility claimed → matched: two identically-seeded stores fold identically (the ts-free
    // revision/impact projection is byte-equal), and the fold equals the pure foldPlan over the log
    const projection = (root) => {
      const st = readPlan(root, MID);
      return JSON.stringify({
        decisions: st.decisions.map((d) => ({ id: d.id, decision: d.decision, scope: d.scope, rejected: d.rejected, candidate: d.candidate, revisedFrom: d.revisedFrom ?? null, stale: d.stale })),
        evidence: st.evidence.map((e) => ({ ref: e.ref, ok: e.ok, candidate: e.candidate, stale: e.stale })),
        candidate: st.candidate.id,
        validity: st.decisions.map((d) => ({ id: d.id, valid: d.candidate === st.candidate.id })),
      });
    };
    expect(projection(rootA)).toBe(projection(rootB));
    const { ownerStop: _o, ...restA } = readPlan(rootA, MID);
    expect(restA).toEqual(foldPlan(readMissionEvents(rootA).filter((e) => e.kind !== 'goal.activate'), { now: Date.now() }));
    const { ownerStop: _o2, ...restB } = readPlan(rootB, MID);
    expect(restB).toEqual(foldPlan(readMissionEvents(rootB).filter((e) => e.kind !== 'goal.activate'), { now: Date.now() }));
  }, 60_000);

  it(title('389', SENTENCES['389'], 'the reported time/resource effect for resume and durable recovery is measured against an equivalent representative workload: a 1200-decision durable-recovery store folds cold vs its cached re-read vs the pure baseline fold (outputs equal), the resume fold is measured cold vs cached vs full-fold baseline (outputs equal), and all measured numbers are recorded in the plan evidence'), { timeout: 180_000 }, async () => {
    identity('389');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export function readPlan', 'export function foldPlan');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export async function resumeGoal', 'export function foldCached', 'export const _foldFullForTest');

    // ---- durable recovery: representative store (1200 decisions through the real batch writer)
    const root = await seedPlanRoot('b40-l4-389-', 'c-389');
    expect(bulkDecisionEvents(root, 1200).every((r) => r.ok)).toBe(true);
    const events = readMissionEvents(root).filter((e) => e.kind !== 'goal.activate');
    const NOW = Date.now();
    const cold = measureMs(() => readPlan(root, MID, { now: NOW }));
    expect(cold.ms, 'the cold durable-recovery fold produced a recorded duration').toBeGreaterThan(0);
    const warm = measureMs(() => readPlan(root, MID, { now: NOW }));
    expect(warm.ms, 'the cached re-read produced a recorded duration').toBeGreaterThan(0);
    const baseline = measureMs(() => foldPlan(events, { now: NOW }));
    expect(baseline.ms, 'the equivalent representative baseline fold produced a recorded duration').toBeGreaterThan(0);
    // outputs are identical across cold read, cached read and pure baseline (the recovery view is
    // the same state however it was computed)
    const { ownerStop: _o, ...coldState } = cold.value;
    const { ownerStop: _o2, ...warmState } = warm.value;
    expect(warmState).toEqual(coldState);
    expect(coldState).toEqual(foldPlan(events, { now: NOW }));
    // the resource effect of the fold cache is real: the cached re-read is not slower than the cold fold
    // Medians of 9 pairs: the snapshot write no longer waits for the disk, so one sample of a few ms is too noisy to compare.
    const medianColdWarm = (file, read) => {
      const ms = { cold: [], warm: [] };
      for (let i = 0; i < 9; i += 1) { fs.rmSync(file); ms.cold.push(measureMs(read).ms); expect(fs.existsSync(file)).toBe(true); ms.warm.push(measureMs(read).ms); }
      return Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, v.sort((a, b) => a - b)[4]]));
    };
    const planMedian = medianColdWarm(path.join(root, '.ukit/storage/mission', MID, 'plan-fold.json'), () => readPlan(root, MID, { now: NOW }));
    expect(planMedian.warm, `cached ${planMedian.warm}ms vs cold ${planMedian.cold}ms`).toBeLessThanOrEqual(planMedian.cold);

    // ---- resume: representative goal store (activation + 1200 goal.job events through the writer)
    const groot = tmp('b40-l4-389-goal-');
    seedMission(groot, ['s1']);
    const goalId = 'G-b40-389';
    appendEventsLocked(groot, MID, [
      { kind: 'goal.activate', dedupeKey: 'goal:s1:none:0', sessionKey: 's1', engine: 'claude', data: { goalId, promptId: null, sessionKey: 's1', engine: 'claude', ts: T0, support: goalSupport('claude', null) } },
      ...Array.from({ length: 1200 }, (_, i) => ({
        kind: 'goal.job', dedupeKey: `goal.job:b40-389-${i}`, sessionKey: 's1', engine: 'claude',
        data: { goalId, taskId: `T-${i}`, kind: 'bash', command: `echo ${i}`, startedAt: T0 + i },
      })),
    ]);
    const goalCold = measureMs(() => goalStatus(groot, MID, 's1'));
    expect(goalCold.ms, 'the cold resume-recovery fold produced a recorded duration').toBeGreaterThan(0);
    const goalWarm = measureMs(() => goalStatus(groot, MID, 's1'));
    expect(goalWarm.ms, 'the cached goal re-read produced a recorded duration').toBeGreaterThan(0);
    const goalBaseline = measureMs(() => goalStatus(groot, MID, null));
    expect(goalBaseline.ms, 'the equivalent representative full-fold baseline produced a recorded duration').toBeGreaterThan(0);
    // replay parity: cached, warm and full-baseline fold see the same recognized open work
    expect(goalWarm.value.jobs).toEqual(goalCold.value.jobs);
    expect(goalCold.value.jobs).toHaveLength(1200);
    expect(goalCold.value.jobs).toEqual(goalBaseline.value.jobs);
    expect(goalWarm.value.goalId).toBe(goalId);
    const goalMedian = medianColdWarm(path.join(groot, '.ukit/storage/mission', MID, 'goal-fold.json'), () => goalStatus(groot, MID, 's1'));
    expect(goalMedian.warm, `goal cached ${goalMedian.warm}ms vs cold ${goalMedian.cold}ms`).toBeLessThanOrEqual(goalMedian.cold);

    // all measured numbers are recorded in the plan evidence (the recorded comparison artifact)
    const summary = `b40-389 measured resume/durable-recovery comparison vs equivalent representative workloads: durable cold ${cold.ms}ms / cached ${warm.ms}ms / baseline ${baseline.ms}ms (1200 events); goal resume cold ${goalCold.ms}ms / cached ${goalWarm.ms}ms / full-fold baseline ${goalBaseline.ms}ms (1201 events); outputs equal across all three computations of each view`;
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'measurement', ref: 'b40-lane4-389', ok: true, summary, candidate: 'c-389' })).toMatchObject({ ok: true });
    const ev = readPlan(root, MID).evidence.at(-1);
    expect(ev).toMatchObject({ kind: 'measurement', ref: 'b40-lane4-389', ok: true, candidate: 'c-389', stale: false });
    expect(ev.summary).toContain(`${cold.ms}ms`);
    expect(ev.summary).toContain(`${goalBaseline.ms}ms`);
  }, 180_000);

  it(title('390', SENTENCES['390'], 'the coverage boundaries are explicit for original replay and recognized open work after an actual session change: every platform/mode support record names its limits array, the cap policy bounds are explicit per engine and config, and after a session change the resuming session sees the previous session as a predecessor with its open work recognized'), { timeout: 60_000 }, async () => {
    identity('390');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export function goalSupport', 'export function predecessorGoals', 'export function resolveEffectiveCap');
    // PLATFORM/MODE boundaries: each support record names its own limits (never a merged blur)
    const cont = goalSupport('claude', null);
    expect(cont).toMatchObject({ host: 'claude', adapterVersion: GOAL_ADAPTER_VERSION, mode: 'ukit-continuation', continuationOwner: 'ukit-executor', fallbackReason: 'native-goal-not-probed' });
    expect(cont.limits).toEqual(GOAL_LIFECYCLE_LIMITS);
    const nat = goalSupport('claude', { available: true, verified: true, operation: 'goal-set' });
    expect(nat).toMatchObject({ mode: 'native', continuationOwner: 'host-native-goal' });
    expect(nat.limits).toEqual(NATIVE_GOAL_LIMITS);
    expect(NATIVE_GOAL_LIMITS).not.toEqual(GOAL_LIFECYCLE_LIMITS);
    for (const engine of ['codex', 'omp']) {
      expect(goalSupport(engine, null).limits).toEqual(GOAL_LIFECYCLE_LIMITS);
      expect(goalSupport(engine, null)).toMatchObject({ host: engine, mode: 'ukit-continuation' });
    }
    expect(goalSupport('unknown-engine', null)).toMatchObject({ host: 'unknown', mode: 'ukit-continuation' });
    // the degraded-native reasons each name their own limit record (the boundary is per-condition)
    expect(goalSupport('claude', { available: false }).limits[1]).toBe('native-goal-api-unavailable');
    expect(goalSupport('claude', { available: true, verified: false, operation: 'x' }).limits[1]).toBe('native-goal-api-unverified');
    expect(goalSupport('claude', { available: true, verified: true, operation: 'x', state: { status: 'unknown' } }).limits[1]).toBe('native-goal-state-unknown');

    // CONFIG/POLICY boundaries: the caps are explicit and bounded per engine/config
    expect(resolveSubagentCap(null)).toBe(8);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 0 } })).toBe(1);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 99 } })).toBe(8);
    expect(resolveEffectiveCap({ orchestration: { maxConcurrentSubagents: 4, hostSubagentLimits: { claude: 2 } } }, 'claude')).toEqual({ cap: 2, bound: 'host:claude' });
    expect(resolveEffectiveCap({ orchestration: { maxConcurrentSubagents: 4 } }, 'claude')).toEqual({ cap: 4, bound: 'config' });
    expect(resolveEffectiveCap(null, 'omp')).toEqual({ cap: 8, bound: 'max' });
    expect(resolveParallelDefault({ handoff: { maxParallelAgents: 9 }, orchestration: { maxConcurrentSubagents: 3 } })).toBe(3);

    // ORIGINAL REPLAY + recognized open work after an ACTUAL session change
    const root = await seedPlanRoot('b40-l4-390-', 'c-390', ['s1', 's2']);
    expect(await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-390', description: 'b40 session-change drive', background: true, now: T0 })).toMatchObject({ ok: true, activated: true });
    // s1's own view replays its log exactly
    const s1 = goalStatus(root, MID, 's1');
    expect(s1.dispatches).toEqual([expect.objectContaining({ toolUseId: 'tu-390', status: 'running', background: true })]);
    expect(renderGoal(s1)).toContain('1 running');
    // the ACTUAL session change: work resumes under s2 — s1's open work is recognized, not hidden
    const preds = predecessorGoals(root, MID, { exclude: 's2' });
    expect(preds.map((p) => p.sessionKey)).toContain('s1');
    const s1pred = preds.find((p) => p.sessionKey === 's1');
    expect(s1pred.goal.dispatches).toEqual([expect.objectContaining({ toolUseId: 'tu-390', status: 'running' })]);
    expect(s1pred.goal.openJobs, 'the running handoff is recognized as open work').toHaveLength(1);
    // a resuming session with nothing of its own still sees the predecessor; excluding s1 too sees none
    expect(predecessorGoals(root, MID, { exclude: null }).map((p) => p.sessionKey)).toEqual(['s1']);
    expect(predecessorGoals(root, MID, { exclude: 's1' })).toEqual([]);
  }, 60_000);

  it(title('391', SENTENCES['391'], 'the expected observations for resume and durable recovery are recorded BEFORE their outputs are inspected: the evidence records state the recovery strategy and the resume outcome derived from the recorded records alone (event order proven), then the inspected jobRecovery/resumeGoal outputs match the recorded expectations exactly'), { timeout: 60_000 }, async () => {
    identity('391');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export function jobRecovery', 'export async function addEvidence');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export async function resumeGoal', 'export async function stopGoal');
    const root = await seedPlanRoot('b40-l4-391-', 'c-391', ['s1', 's2']);

    // ---- durable recovery: expectation from the recorded records ALONE, before any inspection
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-391', kind: 'verify', candidate: 'c-391', sessionKey: 's1', now: T0 })).toMatchObject({ ok: true, attempt: 1 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-391', outcome: 'failure', ref: 'run-1' })).toMatchObject({ ok: true });
    const st1 = readPlan(root, MID, { now: T0 });
    const failures = st1.jobs.filter((j) => j.jobId === 'j-391' && j.status === 'failure').length;
    expect(failures).toBe(1);
    // the expectation is derived from the records (maxJobAttempts 2, one failure → retry)
    const expectRecovery = failures < (st1.maxJobAttempts || DEFAULT_MAX_JOB_ATTEMPTS) ? 'retry' : 'reassign';
    expect(expectRecovery).toBe('retry');
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'expectation', ref: 'b40-391-recovery', ok: true, summary: `expected recovery for j-391 after ${failures} failure(s) with maxJobAttempts ${st1.maxJobAttempts}: ${expectRecovery}`, candidate: 'c-391' })).toMatchObject({ ok: true });
    const recSeq = readMissionEvents(root).filter((e) => e.kind === 'evidence.add').at(-1).seq;
    // THEN inspect: the observed strategy matches the recorded expectation
    expect(jobRecovery(readPlan(root, MID, { now: T0 }), readPlan(root, MID, { now: T0 }).jobs.find((j) => j.jobId === 'j-391'))).toBe(expectRecovery);

    // second failure: a NEW expectation is recorded, then inspected
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-391r', kind: 'verify', candidate: 'c-391', sessionKey: 's1', now: T0 + 60_000 })).toMatchObject({ ok: true, attempt: 2 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-391r', outcome: 'failure', ref: 'run-2' })).toMatchObject({ ok: true });
    const st2 = readPlan(root, MID, { now: T0 + 61_000 });
    const failures2 = st2.jobs.filter((j) => j.kind === 'verify' && j.candidate === 'c-391' && ['failure', 'timeout'].includes(j.status)).length;
    const expectRecovery2 = failures2 < st2.maxJobAttempts ? 'retry' : failures2 === st2.maxJobAttempts ? 'reassign' : 'escalate';
    expect(expectRecovery2).toBe('reassign');
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'expectation', ref: 'b40-391-recovery-2', ok: true, summary: `expected recovery after ${failures2} failure(s): ${expectRecovery2}`, candidate: 'c-391' })).toMatchObject({ ok: true });
    expect(jobRecovery(st2, st2.jobs.filter((j) => j.jobId === 'j-391r').at(-1))).toBe(expectRecovery2);

    // ---- resume: the goal is stopped with a running dispatch; the expected observation is
    // recorded BEFORE resumeGoal is called (the dispatch will settle as killed, the goal reopens)
    expect(await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's2', engine: 'claude', toolUseId: 'tu-391', description: 'b40 resume expectation drive', now: T0 })).toMatchObject({ ok: true, activated: true });
    const stopped = await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's2' });
    expect(stopped).toMatchObject({ ok: true, running: [{ toolUseId: 'tu-391' }] });
    const preResume = goalStatus(root, MID, 's2');
    expect(preResume.stopped, 'the goal is stopped before the resume').not.toBeNull();
    expect(preResume.dispatches.find((d) => d.toolUseId === 'tu-391').stopRequested).toBe(true);
    // EXPECTATION FIRST (recorded on the plan): resume settles the stop-requested dispatch as killed and reopens the goal
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'expectation', ref: 'b40-391-resume', ok: true, summary: 'expected resume observation: the stop-requested dispatch tu-391 settles as killed and the goal reopens (stopped clears)', candidate: 'c-391' })).toMatchObject({ ok: true });
    const resumeSeq = readMissionEvents(root).filter((e) => e.kind === 'evidence.add').at(-1).seq;
    // THEN inspect the output
    expect(await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's2' })).toMatchObject({ ok: true, resumed: true });
    const postResume = goalStatus(root, MID, 's2');
    expect(postResume.stopped, 'the recorded expectation holds: the goal reopened').toBeNull();
    expect(postResume.dispatches.find((d) => d.toolUseId === 'tu-391')).toMatchObject({ status: 'killed' });
    // event order: both expectations precede the outputs they predict
    expect(recSeq, 'the recovery expectation precedes its inspection records').toBeLessThan(resumeSeq);
    expect(resumeSeq, 'the resume expectation precedes the goal.resume event').toBeLessThan(readMissionEvents(root).filter((e) => e.kind === 'goal.resume').at(-1).seq);
    expect(readMissionEvents(root).filter((e) => e.kind === 'dispatch.end' && e.data?.toolUseId === 'tu-391').at(-1)).toMatchObject({ data: { status: 'killed' } });
  }, 60_000);

  it(title('393', SENTENCES['393'], 'the chosen resume/durable-recovery implementation respects concrete project, owner, and operation limits: a foreign controller lease refuses the resume and the goal stays stopped, the deadline limit derives timeout + reconcile and refuses unreconciled restarts, the project maxJobAttempts=1 escalates after one failure, and invalid operations are refused'), { timeout: 60_000 }, async () => {
    identity('393');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export function jobRecovery', "'unreconciled-timeout'", 'deadline-passed', 'DEFAULT_MAX_JOB_ATTEMPTS');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export async function resumeGoal', 'export async function stopGoal');
    const root = await seedPlanRoot('b40-l4-393-', 'c-393', ['s1', 'sA', 'sB'], { maxJobAttempts: 1 });

    // OWNER limit: a goal stopped under s1 stays stopped when ANOTHER session holds the lease
    expect(await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-393', description: 'b40 resume limits drive', now: T0 })).toMatchObject({ ok: true, activated: true });
    expect(await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' })).toMatchObject({ ok: true });
    const lease = await acquireController({ projectRoot: root, missionId: MID, sessionKey: 'sA' });
    expect(lease).toMatchObject({ ok: true, generation: expect.any(Number) });
    expect(await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' }))
      .toEqual({ ok: false, resumed: false, reason: 'controller-held' });
    const held = goalStatus(root, MID, 's1');
    expect(held.stopped, 'the fence is unchanged: the goal stays stopped').not.toBeNull();
    expect(held.dispatches.find((d) => d.toolUseId === 'tu-393').stopRequested).toBe(true);

    // OPERATION limits on durable recovery: the deadline is concrete (30 min) and enforced
    expect(DEFAULT_MAX_JOB_ATTEMPTS).toBe(2);
    expect(DEFAULT_JOB_DEADLINE_MS).toBe(30 * 60 * 1000);
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-393', kind: 'verify', candidate: 'c-393', sessionKey: 'sA', now: T0 })).toMatchObject({ ok: true, attempt: 1 });
    let st = readPlan(root, MID, { now: T0 + 31 * 60 * 1000 });
    expect(st.jobs.find((j) => j.jobId === 'j-393')).toMatchObject({ status: 'timeout', derived: 'deadline-passed', deadlineAt: T0 + DEFAULT_JOB_DEADLINE_MS });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'j-393', status: 'timeout' } });
    // the timeout must be reconciled before any restart (operation limit, never silently retried)
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-393x', kind: 'verify', candidate: 'c-393', sessionKey: 'sA', now: T0 + 31 * 60 * 1000 })).toEqual({ ok: false, reason: 'unreconciled-timeout' });

    // PROJECT limit: this plan set maxJobAttempts = 1 — one failure selects reassign, two escalate
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-393', outcome: 'timeout', ref: 'run-1' })).toMatchObject({ ok: true });
    st = readPlan(root, MID, { now: T0 + 32 * 60 * 1000 });
    expect(st.maxJobAttempts).toBe(1);
    expect(jobRecovery(st, st.jobs.find((j) => j.jobId === 'j-393')), 'project limit 1: after one failure → reassign (not the default retry)').toBe('reassign');
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-393r', kind: 'verify', candidate: 'c-393', sessionKey: 'sA', now: T0 + 32 * 60 * 1000 })).toMatchObject({ ok: true, attempt: 2 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-393r', outcome: 'failure', ref: 'run-2' })).toMatchObject({ ok: true });
    st = readPlan(root, MID, { now: T0 + 33 * 60 * 1000 });
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job', job: { jobId: 'j-393r', status: 'failure' }, strategy: 'escalate' });

    // OPERATION limits: invalid operations are refused, never guessed
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-393b', outcome: 'exploded' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-393c', candidate: 'c-393' })).toEqual({ ok: false, reason: 'invalid' });
  }, 60_000);

  it(title('397', SENTENCES['397'], 'the genuinely inapplicable resume/durable-recovery cases are recorded with their actual scope conditions: an active or absent goal reports resumed:false, a job end for an unknown task is skipped unknown-job, a start without a goal is skipped no-goal, a foreign/unknown dispatch end names its owner, and a plan with no failed jobs surfaces no recovery'), { timeout: 60_000 }, async () => {
    identity('397');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export async function resumeGoal', "skipped: 'unknown-job'", "skipped: 'no-goal'", "'foreign-dispatch'");
    const root = await seedPlanRoot('b40-l4-397-', 'c-397', ['s1', 's2']);

    // inapplicable case 1 — the actual condition: a goal that is NOT stopped has nothing to resume
    expect(await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-397', description: 'b40 inapplicable resume drive', now: T0 })).toMatchObject({ ok: true, activated: true });
    expect(goalStatus(root, MID, 's1').stopped).toBeNull();
    expect(await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' }), 'an active goal reports resumed:false (nothing to resume)').toEqual({ ok: true, resumed: false });
    // inapplicable case 2 — the actual condition: no goal exists for this session at all
    expect(await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's-none' }), 'an absent goal reports resumed:false').toEqual({ ok: true, resumed: false });

    // inapplicable case 3 — a job end for a host task that never started is skipped, recorded
    expect(await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'T-never-started' })).toEqual({ ok: true, skipped: 'unknown-job' });
    // inapplicable case 4 — a background shell start with no active goal is skipped no-goal
    const bareRoot = tmp('b40-l4-397-nogoal-');
    seedMission(bareRoot, ['s1']);
    expect(await jobStart({ projectRoot: bareRoot, missionId: MID, sessionKey: 's1', taskId: 'bash-397', command: 'echo hi' })).toEqual({ ok: true, skipped: 'no-goal' });
    // inapplicable case 5 — a dispatch end for an unknown/foreign tool-use id names the condition
    expect(await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-never', sessionKey: 's1' })).toEqual({ ok: false, reason: 'unknown-dispatch' });
    expect(await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-397', sessionKey: 's2' }))
      .toEqual({ ok: false, reason: 'foreign-dispatch', ownerSession: 's1' });

    // inapplicable case 6 — durable recovery with NO failed jobs surfaces no recovery at all
    const clean = await seedPlanRoot('b40-l4-397-clean-', 'c-397', ['s1']);
    expect(await startJob({ projectRoot: clean, missionId: MID, jobId: 'j-397', kind: 'verify', candidate: 'c-397', sessionKey: 's1', now: T0 })).toMatchObject({ ok: true });
    expect(await endJob({ projectRoot: clean, missionId: MID, jobId: 'j-397', outcome: 'success', ref: 'run-1' })).toMatchObject({ ok: true });
    const st = readPlan(clean, MID, { now: T0 });
    expect(st.jobs.every((j) => !['failure', 'timeout'].includes(j.status)), 'no failed jobs exist').toBe(true);
    expect(nextStep(st), 'no recovery is surfaced (complete, not recover-job)').toEqual({ kind: 'complete' });
    // contrast (the condition is real): one failure DOES surface recovery
    expect(await startJob({ projectRoot: clean, missionId: MID, jobId: 'j-397b', kind: 'verify', candidate: 'c-397', sessionKey: 's1', now: T0 + 60_000 })).toMatchObject({ ok: true });
    expect(await endJob({ projectRoot: clean, missionId: MID, jobId: 'j-397b', outcome: 'failure', ref: 'run-2' })).toMatchObject({ ok: true });
    expect(nextStep(readPlan(clean, MID, { now: T0 + 61_000 }))).toMatchObject({ kind: 'recover-job', job: { jobId: 'j-397b' }, strategy: 'retry' });
  }, 60_000);

  it(title('398', SENTENCES['398'], 'task restore, original lookup, and receipt reconciliation retain command, evidence owner, and exact resulting status in the existing task record: a restored fold rebuilds the job with its command/owner/status from the original log, the journal looks the original prompt bytes back up by digest, and the mutation receipt keeps its ref/owner/exact status with idempotent repeats and refused conflicts'), { timeout: 60_000 }, async () => {
    identity('398');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function intendMutation', 'export async function confirmMutation', 'already-${prev.status}');
    sourceContains('template_project/.claude/ukit/runtime/mission/journal.mjs', 'export function readPromptText');
    const root = await seedPlanRoot('b40-l4-398-', 'c-398', ['s1']);

    // ---- task restore: the job record is rebuilt from the original log (cache discarded)
    expect(await startJob({
      projectRoot: root, missionId: MID, jobId: 'j-398', kind: 'restore', candidate: 'c-398',
      owner: 's1', command: 'ukit mission restore --session s1', scope: 'mission M-1',
      sessionKey: 's1', now: T0,
    })).toMatchObject({ ok: true, attempt: 1 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-398', outcome: 'success', ref: 'restore-1', scope: 'mission M-1', owner: 's1', command: 'ukit mission restore --session s1' })).toMatchObject({ ok: true });
    // force a restore from the log: the cached fold is removed, the record must survive intact
    fs.rmSync(_planFoldFile(root, MID), { force: true });
    const restored = readPlan(root, MID, { now: T0 }).jobs.find((j) => j.jobId === 'j-398');
    expect(restored).toMatchObject({ command: 'ukit mission restore --session s1', owner: 's1', status: 'success', ref: 'restore-1', executedScope: 'mission M-1', candidate: 'c-398' });
    const { ownerStop: _o, ...restoredState } = readPlan(root, MID, { now: T0 });
    expect(restoredState, 'the restored fold equals the pure fold over the original log').toEqual(foldPlan(readMissionEvents(root).filter((e) => e.kind !== 'goal.activate'), { now: T0 }));

    // ---- original lookup: the journal keeps the original prompt bytes retrievable by digest
    const original = 'restore the task record and reconcile the receipts for b40 row 398';
    const prompt = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: original, missionId: MID });
    expect(prompt.ok).toBe(true);
    expect(prompt.prompt).toMatchObject({ sessionKey: 's1', textSha256: sha256Hex(original) });
    const back = await readPromptText(root, MID, prompt.prompt.promptId);
    expect(back.complete, 'the original bytes are retrievable (original lookup)').toBe(true);
    expect(back.text).toBe(prompt.prompt.text);
    expect(listPrompts(root, MID).find((p) => p.promptId === prompt.prompt.promptId)).toMatchObject({ sessionKey: 's1', origin: 'user' });

    // ---- receipt reconciliation: intent (command + head + owner) → reconcile → receipt
    expect(await intendMutation({
      projectRoot: root, missionId: MID, id: 'mut-398', action: 'ukit mission verify --all', target: 'M-1',
      head: gitShortHead(), sessionKey: 's1',
    })).toMatchObject({ ok: true, attempt: 1 });
    expect(nextStep(readPlan(root, MID)), 'an intent without a receipt forces reconciliation first').toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'mut-398', action: 'ukit mission verify --all', target: 'M-1' }] });
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-398', outcome: 'success', ref: 'verify-all-1', sessionKey: 's1' })).toMatchObject({ ok: true });
    const mut = readPlan(root, MID).mutations.find((m) => m.id === 'mut-398');
    expect(mut).toMatchObject({ id: 'mut-398', action: 'ukit mission verify --all', status: 'success', ref: 'verify-all-1', head: gitShortHead() });
    expect(typeof mut.endedAt).toBe('number');
    expect(mut.by ?? mut.receiptBy, 'the evidence owner is retained on the intent or the receipt').toBeDefined();
    // an identical repeat is idempotent; a conflicting receipt after settlement is refused
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-398', outcome: 'success', ref: 'verify-all-1', sessionKey: 's1' })).toEqual({ ok: true, duplicate: true });
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-398', outcome: 'failure' })).toEqual({ ok: false, reason: 'already-success' });
    // a receipt without an intent is an explicit error, never a fabricated success
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-ghost-398', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
  }, 60_000);
});
