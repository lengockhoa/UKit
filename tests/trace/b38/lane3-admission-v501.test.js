// @test-serial: it compares measured times
// @test-size large — honest resource profile: 10 row drives over the real sol-review runtime
// (.claude/ukit/runtime/sol-review.mjs — the copy this repo's hooks run), the real mission
// dispatcher (goal.mjs dispatchStart→dispatchEnd over a seeded mission store), the real decision
// recorder (plan.mjs recordDecision/decisionValidity/setCandidate) and the shipped comparator
// gates (scripts/bench/speed-compare.mjs). All state lives in per-test temp project roots (real
// sol-review state files, real git repos for the fingerprint/bundle drives); the only child
// processes are git fixture commits and one dead-pid probe for the stale-lock recovery row. No
// sleeps, no network, no process.env mutation.
//
// Batch 38 lane 3 (pool-plan §"Lane 3 — Sol-review admission + Auto Decision recorded evidence
// artifacts", part a/3): one literal it() per ledger row, every title byte-contains `[V5-01:NNN]`
// and the exact master sentence; the identity bar (sha16(sentence) === ledger textSha, flip-safe
// gap tie) is asserted in-test via expectRowIdentity. This part carries rows V5-01:056…249 (the
// first 10 of the lane's 14 V5-01 rows, ledger id order); rows V5-01:270/276/278/293 live in
// lane3-admission-v501-b.test.js (the enforced ≤10-cases-per-file audit gate splits the workstream)
// and the V5-03 rows in lane3-decision-v503.test.js.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  RETRY_MAX_ATTEMPTS, RETRY_TTL_MS, TURN_MARKER_TTL_MS, activeFor, attachTask, bindActivation,
  claimExpansion, computeSolTiming, currentFingerprint, diffIfListingStable, isSolReviewPrompt,
  isSolTaskOpen, markSolTaskComplete, naturalSolReviewRequest, patchPathsAllowed, planApprovedFor,
  readRetryIntent, readSolReviewConfig, readSolState, releaseClaim, reattachActivation,
  goalsSection, revokeActivation, reviewerStatus, solObligations, solStateFile, takeTurnMarker,
  taskGoals, turnMarkerFile, turnMarkerSeen, validateVerdict, writeActivation, writeRetryIntent,
  writeTurnMarker, _buildBundleForTest,
} from '../../../.claude/ukit/runtime/sol-review.mjs';
import { sensitivePath } from '../../../.claude/ukit/runtime/sol-advisor.mjs';
import { dispatchEnd, dispatchStart, goalSupport } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { decisionValidity, readPlan, recordDecision, setCandidate, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { baselineRecord, chooseApproach, compareRuns, fairComparison } from '../../../scripts/bench/speed-compare.mjs';
import {
  GOAL_ENTRY, MID, SENTENCES, SOL_REVIEW_ENTRY, SOL_REVIEW_SHIPPED_ENTRY, expectEntryPoints,
  expectRowIdentity, gitShortHead, idOf, makeGitRepo, makeTmpTracker, medianOf, missionDirOf,
  pathOf, readMissionEvents, readSolStateFile, rowTitle, sha256Hex, sourceContains, writeSolStateFile,
} from './helpers-lane3.js';

const { tmp, track, teardown } = makeTmpTracker();
afterEach(teardown);

const T0 = 1763613600000; // fixed clock for recorded timestamps — the drives never read the wall clock for state
const iso = (ms) => new Date(ms).toISOString();

// The b37 build-rows title contract, asserted against vitest's own test name, plus the closure
// bar (sentence sha === ledger textSha, flip-safe gap tie) for the row.
const identity = (itemId) => {
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title carries the item id prefix`).toContain(`[${itemId}]`);
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title byte-contains the master sentence`).toContain(SENTENCES[itemId]);
  return expectRowIdentity(itemId);
};

// A seeded temp project with the solReview stored settings (config.json) the drives read back.
const seedConfiguredRoot = () => {
  const root = tmp('b38-l3-root-');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview: { reviewerModel: 'unic-sol-b38', maxRounds: 5 } }));
  return root;
};

// Intake chain fixture: claim → activation → bind onto a real task id (the real command resolution → task intake).
const intake = (root, sid, goal, taskInstanceId, claim) => {
  const c = claim ?? claimExpansion(root, { sessionId: sid });
  expect(writeActivation(root, { sessionId: sid, goal, claim: c }), `writeActivation ${taskInstanceId}`).toBe(true);
  bindActivation(root, { sessionId: sid, taskInstanceId, expectedGoal: goal });
  return c;
};

describe('b38 lane 3 (a/3) — sol-review admission artifacts (V5-01)', () => {
  it(rowTitle('V5-01:056', 'dependency-check artifact over the real command resolution + task intake: stored solReview settings, the resolved /ukit:sol-review and plain-words activations, and the generated task records (accumulated goals, carriedFrom, claimSeq) are driven and the recorded check answers that earlier data depends on the current intake behavior'), () => {
    identity('V5-01:056');
    expectEntryPoints();
    sourceContains(SOL_REVIEW_ENTRY, 'export function isSolReviewPrompt', 'export function naturalSolReviewRequest', 'export function writeActivation', 'function claimHolds');
    const root = seedConfiguredRoot();
    const sid = 's1';
    // stored settings depend on the current readSolReviewConfig behavior (defaults + overrides)
    expect(readSolReviewConfig(root)).toMatchObject({ enabled: true, reviewerModel: 'unic-sol-b38', maxRounds: 5, effort: 'high', repoAccess: false });
    expect(readSolReviewConfig(tmp('b38-l3-cfgempty-'))).toMatchObject({ enabled: true, reviewerModel: 'unic-sol', effort: 'high', maxRounds: 3, repoAccess: false });
    // sol-review command resolution (the intake entry the earlier data was written through)
    expect(isSolReviewPrompt('/ukit:sol-review ship the b38 gate')).toBe(true);
    expect(isSolReviewPrompt('/sol-review ship the b38 gate')).toBe(true);
    expect(isSolReviewPrompt('cho Sol review ship the b38 gate')).toBe(false);
    expect(naturalSolReviewRequest('cho Sol review ship the b38 gate')).toEqual({ goal: 'ship the b38 gate' });
    expect(naturalSolReviewRequest('sol là gì?')).toBeNull();
    // task intake: claim → activation → bind (the generated task record)
    const c1 = intake(root, sid, 'ship the b38 gate', 'T1');
    expect(c1).toEqual({ seq: 1, at: expect.any(Number) });
    let s = readSolState(root, sid);
    expect(s.tasks.T1.goal).toBe('ship the b38 gate');
    expect(s.tasks.T1.claimSeq).toBe(1);
    expect(s.activeTaskId).toBe('T1');
    // the second command ACCUMULATES: earlier data (T1's goals) is carried into the generated copy
    const c2 = claimExpansion(root, { sessionId: sid });
    expect(writeActivation(root, { sessionId: sid, goal: 'also keep tests green', claim: c2 })).toBe(true);
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T2', expectedGoal: 'also keep tests green' });
    s = readSolState(root, sid);
    expect(s.tasks.T2.carriedFrom).toBe('T1');
    expect(s.tasks.T1.supersededBy).toBe('T2');
    expect(s.tasks.T2.goals.map((g) => g.text)).toEqual(['ship the b38 gate', 'also keep tests green']);
    expect(s.tasks.T2.claimSeq).toBe(2);
    expect(s.activeTaskId).toBe('T2');
    // the recorded check: the generated copies still read through the same current surfaces
    expect(taskGoals(s.tasks.T2).map((g) => g.text)).toEqual(['ship the b38 gate', 'also keep tests green']);
    expect(goalsSection(s.tasks.T2)).toContain('1. [/ukit:sol-review] ship the b38 gate');
    // the shipped copy of the same intake module exists (the installed path drives the same behavior)
    sourceContains(SOL_REVIEW_SHIPPED_ENTRY, 'export function naturalSolReviewRequest', 'export function writeActivation');
  }, 30_000);

  it(rowTitle('V5-01:117', 'dependency-check artifact over scope validation and source availability: the real bundle builder withholds tracked sensitive files from the diff by name only, the listing-stability gate omits the patch on a changed listing, patchPathsAllowed refuses withheld paths, and .ukit runtime state stays out of scope'), () => {
    identity('V5-01:117');
    sourceContains(SOL_REVIEW_ENTRY, 'export function patchPathsAllowed', 'export function diffIfListingStable', 'function buildBundle');
    const root = tmp('b38-l3-117-');
    makeGitRepo(root, { 'src/app.js': 'export function run() {\n  return 1;\n}\n', '.env': 'PLACEHOLDER=1\n' });
    // a tracked sensitive file changes after HEAD: it enters the diff listing and must be withheld
    fs.appendFileSync(path.join(root, '.env'), 'SECRET_B38_TOKEN=hunter2\n');
    fs.appendFileSync(path.join(root, 'src/app.js'), '// b38 revision\n');
    const bundleDir = _buildBundleForTest({ projectRoot: root, phase: 'final', planText: 'plan text', approvedPlan: 'approved plan' });
    track(bundleDir);
    const bundle = fs.readFileSync(path.join(bundleDir, 'bundle.md'), 'utf8');
    expect(bundle).toContain('# DIFF vs HEAD');
    expect(bundle).toContain('src/app.js');
    expect(bundle).toContain('// b38 revision');
    expect(bundle, 'the withheld secret never reaches the reviewer bundle').not.toContain('SECRET_B38_TOKEN');
    expect(bundle).toContain('# SKIPPED (sensitive policy)');
    expect(bundle).toContain('.env');
    // source availability: a new untracked file is included in the final-phase bundle
    fs.writeFileSync(path.join(root, 'notes.md'), '# b38 notes\n');
    const bundleDir2 = _buildBundleForTest({ projectRoot: root, phase: 'final', planText: 'plan text', approvedPlan: 'approved plan' });
    track(bundleDir2);
    expect(fs.readFileSync(path.join(bundleDir2, 'bundle.md'), 'utf8')).toContain('# NEW FILE notes.md');
    // scope validation teeth: the patch checker and the listing-stability gate
    const sens = (p) => sensitivePath(p);
    expect(sens('.env')).toBe(true);
    expect(sens('src/app.js')).toBe(false);
    expect(sens('.ukit/storage/cache/x.json'), 'runtime state is never reviewer input').toBe(true);
    expect(patchPathsAllowed('diff --git a/src/app.js b/src/app.js\nindex 1..2\n--- a/src/app.js\n+++ b/src/app.js\n', sens)).toBe(true);
    expect(patchPathsAllowed('diff --git a/.env.local b/.env.local\nindex 1..2\n--- a/.env.local\n+++ b/.env.local\n', sens)).toBe(false);
    const skipped = [];
    expect(diffIfListingStable('PATCH', 'listing-a', 'listing-a', skipped)).toBe('PATCH');
    expect(diffIfListingStable('PATCH', 'listing-a', 'listing-b', skipped)).toBe('[diff omitted: worktree changed while bundling]');
    expect(skipped).toContain('(git diff)');
    // the same scope rules hold for the shipped copy of the module
    sourceContains(SOL_REVIEW_SHIPPED_ENTRY, 'export function patchPathsAllowed', 'export function diffIfListingStable');
  }, 30_000);

  it(rowTitle('V5-01:155', 'measured comparison over the real dispatcher: native-goal vs ukit-continuation handoff samples from real dispatchStart→dispatchEnd roundtrips go through the shipped comparator gates (fairComparison, compareRuns, chooseApproach) and the recorded decision follows the measured totals, never an assumption'), async () => {
    identity('V5-01:155');
    sourceContains('scripts/bench/speed-compare.mjs', 'export function baselineRecord', 'export function compareRuns', 'export function chooseApproach');
    const root = tmp('b38-l3-155-');
    fs.mkdirSync(missionDirOf(root, MID), { recursive: true });
    const NATIVE_OK = { available: true, verified: true, operation: 'goal_get', state: { status: 'active', condition: 'ship the b38 gate' } };
    // the primitive's support verdicts come from the real goalSupport fold
    expect(goalSupport('claude', NATIVE_OK).mode).toBe('native');
    expect(goalSupport('claude', null)).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-probed' });
    // one real dispatchStart→dispatchEnd roundtrip per session (distinct session keys keep the
    // goal.activate dedupe keys apart), timed with hrtime — real measured samples, no invention
    const roundtrip = async (sessionKey, nativeGoal) => {
      const t0 = process.hrtime.bigint();
      const started = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey, engine: 'claude', toolUseId: sessionKey, nativeGoal, description: 'b38 lane3 Goal handoff', now: T0 });
      const ended = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: sessionKey, status: 'completed', sessionKey });
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      expect(started).toMatchObject({ ok: true });
      expect(ended).toMatchObject({ ok: true });
      return ms;
    };
    const nativeSamples = [];
    const contSamples = [];
    for (let i = 0; i < 5; i++) {
      nativeSamples.push(await roundtrip(`nat-${i}`, NATIVE_OK));
      contSamples.push(await roundtrip(`cont-${i}`, null));
    }
    const events = readMissionEvents(root);
    const supportOf = (sk) => events.find((e) => e.kind === 'goal.activate' && e.sessionKey === sk)?.data?.support;
    for (let i = 0; i < 5; i++) {
      expect(supportOf(`nat-${i}`), 'the dispatcher recorded the native-goal handoff').toMatchObject({ mode: 'native', continuationOwner: 'host-native-goal' });
      expect(supportOf(`cont-${i}`), 'the dispatcher recorded the ukit-continuation fallback').toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-probed', continuationOwner: 'ukit-executor' });
      expect(events.some((e) => e.kind === 'dispatch.end' && e.sessionKey === `nat-${i}`)).toBe(true);
    }
    // the shipped comparator gates over the real measured samples (same workload/host/config)
    const candidateSha = sha256Hex(fs.readFileSync(pathOf(GOAL_ENTRY), 'utf8'));
    const workload = { command: 'goal dispatchStart→dispatchEnd roundtrip', testScope: 'tests/trace/b38/lane3-admission-v501.test.js', inputFixture: 'seeded mission M-1 in a temp project', outputObligations: ['goal.activate carries the handoff mode; dispatch.end closes the roundtrip'] };
    const mkRun = (samples, ref) => baselineRecord({
      workload,
      selectedChecks: ['handoff-mode-recorded'],
      acceptedEvidence: [{ check: 'handoff-mode-recorded', ref }],
      provenance: { commit: gitShortHead(), candidate: candidateSha },
      cacheState: 'warm',
      host: os.hostname(),
      config: 'goal.mjs dispatch defaults',
      samplesMs: samples,
      operationRef: ref,
    });
    const nativeRun = mkRun(nativeSamples, 'goal.activate support.mode=native (sessions nat-*)');
    const contRun = mkRun(contSamples, 'goal.activate support.mode=ukit-continuation (sessions cont-*)');
    expect(fairComparison(nativeRun, contRun)).toMatchObject({ fair: true, reasons: [] });
    const verdict = compareRuns(nativeRun, contRun);
    expect(['faster', 'slower', 'equal']).toContain(verdict.verdict);
    expect(Number.isFinite(verdict.deltaPct)).toBe(true);
    expect(verdict.baselineMs).toBe(medianOf(nativeSamples));
    expect(verdict.candidateMs).toBe(medianOf(contSamples));
    // an unfair comparison is refused, not judged: a different host is not comparable
    expect(compareRuns({ ...nativeRun, host: 'another-host' }, contRun).verdict).toBe('not-comparable');
    // the selection itself: eligible = measured total + passing end-to-end proof; the winner follows the totals
    const pick = chooseApproach([
      { name: 'native-goal-handoff', isolatedMs: medianOf(nativeSamples), totalMs: medianOf(nativeSamples), endToEndProof: 'pass' },
      { name: 'ukit-continuation-handoff', isolatedMs: medianOf(contSamples), totalMs: medianOf(contSamples), endToEndProof: 'pass' },
      { name: 'unprobed-claim', isolatedMs: 0, endToEndProof: undefined },
    ]);
    const eligible = pick.rows.filter((r) => r.eligible);
    expect(pick.chosen).toBe(eligible.reduce((a, b) => (b.totalMs < a.totalMs ? b : a)).name);
    const decoyWhy = pick.rows.find((r) => r.name === 'unprobed-claim').why.join(' ');
    expect(decoyWhy).toContain('end-to-end proof');
    expect(decoyWhy).toContain('total elapsed time not measured');
    // the measured decision record lands on the mission journal (task-record entry)
    const rec = await recordDecision({ projectRoot: root, missionId: MID, id: 'goal-handoff-primitive-b38', decision: `select ${pick.chosen} (measured medians ${verdict.baselineMs} vs ${verdict.candidateMs} ms, compareRuns verdict ${verdict.verdict} ${verdict.deltaPct}%)`, scope: 'Goal handoff through the normal dispatcher', reqId: 'V5-01:155', candidate: 'cand-b38-l3' });
    expect(rec).toMatchObject({ ok: true });
    const recorded = readMissionEvents(root).filter((e) => e.kind === 'decision.record').pop();
    expect(recorded.data).toMatchObject({ id: 'goal-handoff-primitive-b38', scope: 'Goal handoff through the normal dispatcher', reqId: 'V5-01:155' });
    expect(recorded.data.decision).toContain(pick.chosen);
  }, 60_000);

  it(rowTitle('V5-01:159', 'the change record retains explicit requirement and scope references: a Goal-handoff decision recorded with reqId + scope stays attached across a dispatcher change (candidate revision flips validity to candidate-changed, the re-recorded decision keeps the same reqId + scope and names its revision), and the dispatch itself ran on the real chain'), async () => {
    identity('V5-01:159');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function recordDecision', 'export async function decisionValidity', 'export async function setPlan');
    const root = tmp('b38-l3-159-');
    fs.mkdirSync(missionDirOf(root, MID), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'mission', 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: { s1: { missionId: MID } } }));
    const REQ = 'V5-01:155';
    const SCOPE = 'Goal handoff through the normal dispatcher';
    const DEC1 = 'adopt the native-goal handoff for this dispatcher';
    // the plan state is the change record's home: readPlan folds only from a plan.set onward
    expect(await setPlan({ projectRoot: root, missionId: MID, objective: 'retain the Goal handoff requirement and scope references', scope: SCOPE })).toMatchObject({ ok: true });
    // the Goal handoff change runs through the real dispatcher (the record refers to this work)
    expect(await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'handoff-1', description: 'Goal handoff through the normal dispatcher', now: T0 })).toMatchObject({ ok: true });
    expect(await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'handoff-1', status: 'completed', sessionKey: 's1' })).toMatchObject({ ok: true });
    expect(await setCandidate({ projectRoot: root, missionId: MID, id: 'cand-a' })).toMatchObject({ ok: true });
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'handoff-adopt', decision: DEC1, scope: SCOPE, reqId: REQ, candidate: 'cand-a' })).toMatchObject({ ok: true });
    let st = readPlan(root, MID);
    expect(st.decisions.map((d) => d.id), 'readPlan folds the keyed decisions into an array').toEqual(['handoff-adopt']);
    expect(st.decisions[0]).toMatchObject({ id: 'handoff-adopt', reqId: REQ, scope: SCOPE, candidate: 'cand-a' });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'handoff-adopt', valid: true, reasons: [] }]);
    // the change: a candidate revision makes the old record stale — the references stay attached
    expect(await setCandidate({ projectRoot: root, missionId: MID, id: 'cand-b' })).toMatchObject({ ok: true });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'handoff-adopt', valid: false, reasons: ['candidate-changed'] }]);
    st = readPlan(root, MID);
    expect(st.decisions[0].scope).toBe(SCOPE);
    expect(st.decisions[0].reqId).toBe(REQ);
    // re-recording on the new candidate keeps the SAME explicit requirement + scope references
    const DEC2 = 'adopt the ukit-continuation handoff for this dispatcher revision';
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'handoff-adopt', decision: DEC2, scope: SCOPE, reqId: REQ, candidate: 'cand-b' })).toMatchObject({ ok: true });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'handoff-adopt', valid: true, reasons: [] }]);
    st = readPlan(root, MID);
    expect(st.decisions.map((d) => d.id)).toEqual(['handoff-adopt']);
    expect(st.decisions[0]).toMatchObject({ id: 'handoff-adopt', reqId: REQ, scope: SCOPE, candidate: 'cand-b', revisedFrom: DEC1 });
    const recordedEvents = readMissionEvents(root).filter((e) => e.kind === 'decision.record');
    expect(recordedEvents).toHaveLength(2);
    for (const e of recordedEvents) {
      expect(e.data).toMatchObject({ reqId: REQ, scope: SCOPE }, 'every decision.record event retains the requirement and scope references');
    }
  }, 30_000);

  it(rowTitle('V5-01:178', 'dependency-check artifact over effective prompt revision and impact tracking: content-bound fingerprints move with tracked and untracked revisions, revert to the original value on revert, ignore .ukit runtime state, and the per-turn marker binds the revision to this exact prompt only (one-shot, TTL) while the retry intent stays bounded'), async () => {
    identity('V5-01:178');
    sourceContains(SOL_REVIEW_ENTRY, 'export async function currentFingerprint', 'export function writeTurnMarker', 'export function takeTurnMarker', 'TURN_MARKER_TTL_MS');
    const root = tmp('b38-l3-178-');
    makeGitRepo(root, { 'doc.md': '# v1\n' });
    const fp1 = await currentFingerprint(root);
    expect(fp1).toMatch(/^[0-9a-f]{64}$/);
    // effective prompt revision: a tracked content change moves the fingerprint
    fs.appendFileSync(path.join(root, 'doc.md'), 'revision line\n');
    const fp2 = await currentFingerprint(root);
    expect(fp2).not.toBe(fp1);
    // impact tracking: an untracked new file is inside the impact scope too
    fs.writeFileSync(path.join(root, 'new.md'), 'untracked\n');
    const fp3 = await currentFingerprint(root);
    expect(fp3).not.toBe(fp2);
    // .ukit runtime state is OUT of the impact scope (excluded from the fingerprint inputs)
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'junk.json'), '{"b38":true}');
    expect(await currentFingerprint(root)).toBe(fp3);
    // reverting the revision returns the fingerprint to the original content's value
    fs.writeFileSync(path.join(root, 'doc.md'), '# v1\n');
    fs.rmSync(path.join(root, 'new.md'));
    expect(await currentFingerprint(root)).toBe(fp1);
    // the per-turn marker binds the revision to this exact prompt (sha256 promptHash, one-shot)
    const prompt = '/ukit:sol-review recheck the impact of the doc revision';
    const marker = writeTurnMarker(root, { sessionId: 's1', kind: 'activate', goal: 'recheck impact', prompt, now: T0 });
    expect(marker.promptHash).toMatch(/^[0-9a-f]{32}$/);
    expect(marker.promptHash).not.toBe(prompt);
    expect(turnMarkerSeen(root, { sessionId: 's1', prompt, now: T0 + 1000 })).toBe(true);
    expect(turnMarkerSeen(root, { sessionId: 's1', prompt: '/ukit:sol-review a DIFFERENT revised prompt', now: T0 + 1000 })).toBe(false);
    expect(takeTurnMarker(root, { sessionId: 's1', prompt, now: T0 + 1000 })).toMatchObject({ kind: 'activate', promptHash: marker.promptHash });
    expect(turnMarkerSeen(root, { sessionId: 's1', prompt, now: T0 + 1000 })).toBe(true); // seen answers "written this turn within TTL" — consumption is proven by the one-shot take below
    expect(takeTurnMarker(root, { sessionId: 's1', prompt, now: T0 + 1000 })).toBeNull();
    // a revised prompt never consumes the marker; the TTL ends its validity
    writeTurnMarker(root, { sessionId: 's1', kind: 'activate', goal: 'g', prompt, now: T0 });
    expect(turnMarkerSeen(root, { sessionId: 's1', prompt, now: T0 + 999 })).toBe(true);
    expect(takeTurnMarker(root, { sessionId: 's1', prompt, now: T0 + TURN_MARKER_TTL_MS + 1 })).toBeNull();
    expect(turnMarkerSeen(root, { sessionId: 's1', prompt, now: T0 + TURN_MARKER_TTL_MS + 1 })).toBe(false);
    // the bounded retry intent caps attempts and expires (earlier data stays bounded by current behavior)
    writeRetryIntent(root, { sessionId: 's1', goal: 'g', code: 'quota', now: T0 });
    writeRetryIntent(root, { sessionId: 's1', goal: 'g', code: 'quota', now: T0 + 1 });
    const third = writeRetryIntent(root, { sessionId: 's1', goal: 'g', code: 'quota', now: T0 + 2 });
    expect(third.attempts).toBe(RETRY_MAX_ATTEMPTS);
    expect(readRetryIntent(root, 's1', T0 + 3)).toBeNull(); // the attempts cap is inclusive at read time — the intent stays bounded
    writeRetryIntent(root, { sessionId: 's1', goal: 'g', code: 'quota', now: T0 + 4 });
    expect(readRetryIntent(root, 's1', T0 + 5)).toBeNull();
    writeRetryIntent(root, { sessionId: 's2', goal: 'g', code: 'timeout', now: T0 });
    expect(readRetryIntent(root, 's2', T0 + RETRY_TTL_MS + 1)).toBeNull();
  }, 30_000);

  it(rowTitle('V5-01:196', 'resume vs durable recovery over the real state: attachTask (resume) carries the merged goals and the richer review history and marks the old record, the persisted state re-reads identical (durable), callers (activeFor/planApprovedFor/goalsSection) depend on both shapes, the teeth refuse inactive/STOPped sources, closure stops carrying, and an explicit reattach reopens carrying'), () => {
    identity('V5-01:196');
    sourceContains(SOL_REVIEW_ENTRY, 'export function attachTask', 'reviewRichness', 'export function activeFor', 'export function planApprovedFor');
    const root = tmp('b38-l3-196-');
    const sid = 's1';
    intake(root, sid, 'route goal', 'T1');
    // scoped fixture mutation: give T1 a real review history (the richer record)
    const st1 = readSolStateFile(root, sid);
    st1.tasks.T1.plan = { version: 1, verdict: 'ĐỒNG Ý', grounds: ['independent plan review'], findings: [] };
    st1.tasks.T1.jobs = [{ id: 'j1', phase: 'plan', status: 'done', startedAt: iso(T0), endedAt: iso(T0 + 500) }];
    writeSolStateFile(root, st1, sid);
    // RESUME: the route moved the live work to task T2 — goals merged, richer history kept, old record marked
    expect(attachTask(root, { sessionId: sid, fromTaskId: 'T1', toTaskId: 'T2' })).toBe(true);
    let s = readSolState(root, sid);
    expect(s.tasks.T2.attachedFrom).toBe('T1');
    expect(s.tasks.T2.attachedAt).toEqual(expect.any(String));
    expect(s.tasks.T1.supersededBy).toBe('T2');
    expect(s.tasks.T2.goals.map((g) => g.text)).toEqual(['route goal']);
    expect(s.tasks.T2.plan.verdict).toBe('ĐỒNG Ý');
    expect(s.tasks.T2.jobs).toHaveLength(1);
    expect(s.activeTaskId).toBe('T2');
    // the callers legitimately depending on the resumed shape
    expect(activeFor(root, sid, 'T2')).toMatchObject({ goal: 'route goal' });
    expect(planApprovedFor(root, sid, 'T2')).toBe(true);
    expect(activeFor(root, sid, 'T1'), 'the superseded record is no longer the active task').toBeNull();
    // teeth: an inactive source is refused; a STOPped session is refused
    expect(attachTask(root, { sessionId: sid, fromTaskId: 'T1', toTaskId: 'T3' })).toBe(false);
    const stopFile = path.join(root, '.ukit', 'storage', 'cache', 'route-state', 's1.json');
    fs.mkdirSync(path.dirname(stopFile), { recursive: true });
    fs.writeFileSync(stopFile, JSON.stringify({ ownerControl: { kind: 'stop', sessionId: 's1', ts: Date.now() } }));
    expect(attachTask(root, { sessionId: sid, fromTaskId: 'T2', toTaskId: 'T4' })).toBe(false);
    expect(readSolState(root, sid).tasks.T4).toBeUndefined();
    fs.rmSync(stopFile); // lift the STOP before the recovery half of the drive
    // DURABLE RECOVERY: a fresh read of the persisted state returns the same integrated record
    expect(readSolState(root, sid)).toEqual(s);
    expect(readSolState(root, 'other-session'), 'another session never reads ours').toBeNull();
    // closure is durable too: a completed task stops carrying goals into new intakes
    expect(markSolTaskComplete(root, sid, 'T2')).toBe(true);
    expect(isSolTaskOpen(readSolState(root, sid).tasks.T2)).toBe(false);
    intake(root, sid, 'fresh goal after completion', 'T5');
    s = readSolState(root, sid);
    expect(s.tasks.T5.goals.map((g) => g.text)).toEqual(['fresh goal after completion']);
    expect(s.tasks.T5.carriedFrom).toBeUndefined();
    // RESUME of the durable record: an explicit reattach reopens the completed task…
    const cR = claimExpansion(root, { sessionId: sid });
    expect(reattachActivation(root, { sessionId: sid, taskInstanceId: 'T2', claim: cR })).toBe(true);
    s = readSolState(root, sid);
    expect(s.tasks.T2.completedAt).toBeUndefined();
    expect(s.activeTaskId).toBe('T2');
    // …and a new intake now carries from the reopened task again (resume vs durable-closure contrast)
    const c3 = claimExpansion(root, { sessionId: sid });
    expect(writeActivation(root, { sessionId: sid, goal: 'another route goal', claim: c3 })).toBe(true);
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T6', expectedGoal: 'another route goal' });
    s = readSolState(root, sid);
    expect(s.tasks.T6.carriedFrom).toBe('T2');
    expect(s.tasks.T6.goals.map((g) => g.text)).toEqual(['route goal', 'another route goal']);
  }, 30_000);

  it(rowTitle('V5-01:208', 'dependency-check artifact over independent review of the exact requirement and candidate: solObligations folds the persisted review ledger (open blocking finding on the exact goal) into advisory output with the old obligation names in wouldMiss, the verdict validator enforces the per-phase verdict sets and finding keys, and the final approval binds to the reviewed fingerprint'), () => {
    identity('V5-01:208');
    sourceContains(SOL_REVIEW_ENTRY, 'export function solObligations', 'export function validateVerdict');
    const root = tmp('b38-l3-208-');
    const sid = 's1';
    intake(root, sid, 'ship the exact requirement', 'T1');
    // scoped fixture mutation: a real review ledger on the exact requirement/candidate
    const st = readSolStateFile(root, sid);
    st.tasks.T1.plan = { version: 1, verdict: 'PHẢN BIỆN', grounds: ['plan review rejected the first cut'], findings: [] };
    st.tasks.T1.final = { version: 1, verdict: 'CẦN SỬA', grounds: ['final review asks for fixes'], findings: [] };
    st.tasks.T1.review = {
      plan: { outcome: 'ok', rounds: 1, findings: [{ id: 'F-b38a1a1b', ref: 'tests/trace/b38/lane3-admission-v501.test.js', status: 'OPEN', severity: 'major', blocking: true, root_cause: 'the plan missed the owner goal', issue: 'plan does not name the exact requirement', evidence: 'plan text lacks the goal sentence', new_evidence: '', raisedOn: iso(T0) }] },
      final: { outcome: 'ok', rounds: 0, findings: [] },
    };
    writeSolStateFile(root, st, sid);
    // the obligations fold reads the persisted ledger: advisory only, with the old names kept for reporting
    const ob = solObligations(root, sid, 'T1');
    expect(ob).toMatchObject({ active: true, advisoryOnly: true, missing: [], waitingOn: null, runningJob: null });
    expect(ob.wouldMiss).toEqual(['sol-review-plan-approval', 'sol-review-final-approval']);
    expect(ob.goals).toEqual(['ship the exact requirement']);
    expect(ob.advisory).toHaveLength(1);
    expect(ob.advisory[0]).toMatchObject({ phase: 'plan', id: 'F-b38a1a1b', severity: 'major', status: 'OPEN' });
    expect(ob.degraded).toEqual([]);
    // the verdict validator: per-phase verdict sets, grounds arrays, finding keys, no extra keys
    expect(validateVerdict('plan', { verdict: 'PHẢN BIỆN', grounds: ['g'], findings: [] })).toBe(true);
    expect(validateVerdict('plan', { verdict: 'ĐẠT', grounds: ['g'], findings: [] })).toBe(false);
    expect(validateVerdict('final', { verdict: 'ĐẠT', grounds: ['g'], findings: [] })).toBe(true);
    expect(validateVerdict('final', { verdict: 'PHẢN BIỆN', grounds: ['g'], findings: [] })).toBe(false);
    expect(validateVerdict('plan', { verdict: 'PHẢN BIỆN', grounds: ['g'], findings: [], extra: 1 })).toBe(false);
    expect(validateVerdict('final', { verdict: 'ĐẠT', grounds: 'not-an-array', findings: [] })).toBe(false);
    // master-to-final binding: the final approval only counts against the reviewed fingerprint
    const st2 = readSolStateFile(root, sid);
    st2.tasks.T1.plan = { version: 1, verdict: 'ĐỒNG Ý', grounds: ['approved'], findings: [] };
    st2.tasks.T1.final = { version: 1, verdict: 'ĐẠT', fingerprint: 'f'.repeat(64), grounds: ['final matches the reviewed master'], findings: [] };
    writeSolStateFile(root, st2, sid);
    expect(solObligations(root, sid, 'T1', { fingerprint: 'f'.repeat(64) }).wouldMiss).toEqual([]);
    expect(solObligations(root, sid, 'T1', { fingerprint: 'a'.repeat(64) }).wouldMiss).toEqual(['sol-review-final-approval']);
    expect(solObligations(root, sid, 'T1').wouldMiss).toEqual(['sol-review-final-approval']);
  }, 30_000);

  it(rowTitle('V5-01:216', 'measured comparison over the real independent-review primitives: claim→release vs claim→activate→revoke cycles measured with hrtime go through the shipped comparator gates (fairComparison, compareRuns, chooseApproach) with their end-to-end proofs asserted on the persisted state, and the unmeasured fast path loses with the concrete reason'), async () => {
    identity('V5-01:216');
    sourceContains('scripts/bench/speed-compare.mjs', 'export function baselineRecord', 'export function compareRuns', 'export function chooseApproach');
    const root = tmp('b38-l3-216-');
    const sid = 's1';
    // primitive A: claim → releaseClaim (the proof: a claim-only state leaves nothing behind)
    const releaseSamples = [];
    for (let i = 0; i < 5; i++) {
      const t0 = process.hrtime.bigint();
      const claim = claimExpansion(root, { sessionId: sid });
      expect(claim).toEqual({ seq: expect.any(Number), at: expect.any(Number) });
      releaseClaim(root, { sessionId: sid, claim });
      releaseSamples.push(Number(process.hrtime.bigint() - t0) / 1e6);
      expect(readSolState(root, sid), 'the claim-only state was released (nothing left behind)').toBeNull();
    }
    // primitive B: claim → writeActivation → revokeActivation (the proof: the pending is cancelled as owner-stop)
    const revokeSamples = [];
    for (let i = 0; i < 5; i++) {
      const t0 = process.hrtime.bigint();
      const claim = claimExpansion(root, { sessionId: sid });
      expect(writeActivation(root, { sessionId: sid, goal: `independent review cycle ${i}`, claim })).toBe(true);
      revokeActivation(root, { sessionId: sid, claim });
      revokeSamples.push(Number(process.hrtime.bigint() - t0) / 1e6);
      const s = readSolStateFile(root, sid);
      expect(s.tasks.pending.cancelled, 'the revoked activation is recorded as cancelled').toBe(true);
      expect(s.tasks.pending.cancelReason).toBe('owner-stop');
    }
    // the shipped comparator gates over the real measured samples (same workload/host/config)
    const candidateSha = sha256Hex(fs.readFileSync(pathOf(SOL_REVIEW_ENTRY), 'utf8'));
    const workload = { command: 'sol-review claim→release / claim→activate→revoke primitive cycle', testScope: 'tests/trace/b38/lane3-admission-v501.test.js', inputFixture: 'temp project, fresh sol-review state per cycle', outputObligations: ['claim-only release leaves no state file; revoke marks the pending cancelled with reason owner-stop'] };
    const mkRun = (samples, ref) => baselineRecord({
      workload,
      selectedChecks: ['primitive-proof'],
      acceptedEvidence: [{ check: 'primitive-proof', ref }],
      provenance: { commit: gitShortHead(), candidate: candidateSha },
      cacheState: 'warm',
      host: os.hostname(),
      config: 'sol-review.mjs lock defaults',
      samplesMs: samples,
      operationRef: ref,
    });
    const releaseRun = mkRun(releaseSamples, 'claim→release proof: readSolState null after each cycle');
    const revokeRun = mkRun(revokeSamples, 'claim→activate→revoke proof: pending.cancelled=true each cycle');
    expect(fairComparison(releaseRun, revokeRun)).toMatchObject({ fair: true, reasons: [] });
    const verdict = compareRuns(releaseRun, revokeRun);
    expect(['faster', 'slower', 'equal']).toContain(verdict.verdict);
    expect(Number.isFinite(verdict.deltaPct)).toBe(true);
    expect(verdict.baselineMs).toBe(medianOf(releaseSamples));
    expect(verdict.candidateMs).toBe(medianOf(revokeSamples));
    // the selection: eligible = measured total + passing end-to-end proof; the unmeasured fast path loses
    const pick = chooseApproach([
      { name: 'claim-release', isolatedMs: medianOf(releaseSamples), totalMs: medianOf(releaseSamples), endToEndProof: 'pass' },
      { name: 'claim-activate-revoke', isolatedMs: medianOf(revokeSamples), totalMs: medianOf(revokeSamples), endToEndProof: 'pass' },
      { name: 'unmeasured-fastpath', isolatedMs: Math.min(...releaseSamples) / 2, totalMs: undefined, endToEndProof: undefined },
    ]);
    const eligible = pick.rows.filter((r) => r.eligible);
    expect(pick.chosen).toBe(eligible.reduce((a, b) => (b.totalMs < a.totalMs ? b : a)).name);
    const decoyWhy = pick.rows.find((r) => r.name === 'unmeasured-fastpath').why.join(' ');
    expect(decoyWhy).toContain('end-to-end proof');
    expect(decoyWhy).toContain('total elapsed time not measured');
    const loserWhy = pick.rows.find((r) => r.eligible && r.name !== pick.chosen).why.join(' ');
    expect(loserWhy).toContain('slower end to end');
  }, 60_000);

  it(rowTitle('V5-01:239', 'dependency-check artifact over effective master-to-final-candidate reconciliation: the persisted state folds a ĐẠT final bound to the reviewed master fingerprint (a different fingerprint keeps the old obligation name), reviewerStatus reports the reconciled states (done → findings-open → done), and computeSolTiming measures only recorded spans with the exact prerequisite for a still-running round'), () => {
    identity('V5-01:239');
    sourceContains(SOL_REVIEW_ENTRY, 'export function solObligations', 'export function reviewerStatus', 'export function computeSolTiming');
    const root = tmp('b38-l3-239-');
    const sid = 's1';
    const MASTER_FP = 'b'.repeat(64);
    const OTHER_FP = 'c'.repeat(64);
    const mkState = (finalFindings, jobs) => ({
      schema: 'ukit-sol-review/1', sessionId: sid, activeTaskId: 'T1',
      tasks: { T1: {
        goal: 'reconcile the master result with the final candidate', activatedAt: iso(T0),
        plan: { version: 1, verdict: 'ĐỒNG Ý', grounds: ['plan matches the master requirement'], findings: [] },
        final: { version: 1, verdict: 'ĐẠT', fingerprint: MASTER_FP, grounds: ['final candidate matches the reviewed master'], findings: [] },
        review: {
          plan: { outcome: 'ok', rounds: 1, findings: [] },
          final: { outcome: 'ok', rounds: 1, findings: finalFindings },
        },
        jobs,
      } },
      advisor: { codex: { calls: [], findings: [{ id: 'F-239rem1', status: 'resolved', firstSeen: iso(T0), at: iso(T0 + 500) }] } },
    });
    const base = mkState([{ id: 'F-239old1', ref: 'src/app.js', status: 'VERIFIED', severity: 'minor', blocking: false, root_cause: 'naming drift', issue: 'helper renamed without callers', evidence: 'diff shows the rename', new_evidence: '', raisedOn: iso(T0) }], [{ id: 'j1', phase: 'final', status: 'done', startedAt: iso(T0), endedAt: iso(T0 + 1500) }]);
    base.schema = 'ukit-sol-review/1'; // the real readSolState schema tag (solObligations reads through it)
    writeSolStateFile(root, base, sid);
    // master→final reconciliation: the ĐẠT final counts only against the fingerprint it reviewed
    expect(solObligations(root, sid, 'T1', { fingerprint: MASTER_FP })).toMatchObject({ active: true, advisoryOnly: true, wouldMiss: [], advisory: [] });
    expect(solObligations(root, sid, 'T1', { fingerprint: OTHER_FP }).wouldMiss).toEqual(['sol-review-final-approval']);
    expect(solObligations(root, sid, 'T1').wouldMiss).toEqual(['sol-review-final-approval']);
    // reviewerStatus over the reconciled state: done
    expect(reviewerStatus(readSolStateFile(root, sid))).toMatchObject({ state: 'done' });
    expect(reviewerStatus(readSolStateFile(root, sid)).nextAction).toContain('ĐẠT');
    // an open blocking finding reopens the reviewer work (folded into the obligations advisory)
    const openFinding = { id: 'F-239open1', ref: 'src/app.js', status: 'OPEN', severity: 'major', blocking: true, root_cause: 'the fix was reverted', issue: 'the reconciled defect is back on the final candidate', evidence: 'diff shows the reverted hunk', new_evidence: '', raisedOn: iso(T0 + 100) };
    const withOpen = mkState([{ ...openFinding }], base.tasks.T1.jobs);
    writeSolStateFile(root, withOpen, sid);
    const st = reviewerStatus(readSolStateFile(root, sid));
    expect(st.state).toBe('findings-open');
    expect(st.nextAction).toContain('F-239open1');
    expect(solObligations(root, sid, 'T1', { fingerprint: MASTER_FP }).advisory[0]).toMatchObject({ phase: 'final', id: 'F-239open1', severity: 'major', status: 'OPEN' });
    // closing the finding reconciles the state again (done)
    withOpen.tasks.T1.review.final.findings[0].status = 'VERIFIED';
    writeSolStateFile(root, withOpen, sid);
    expect(reviewerStatus(readSolStateFile(root, sid)).state).toBe('done');
    // computeSolTiming: only recorded spans (review job 1500 ms + remediation 500 ms), no invention
    const timing = computeSolTiming(readSolStateFile(root, sid));
    expect(timing.rounds).toHaveLength(1);
    expect(timing.rounds[0]).toEqual({ id: 'j1', source: 'review-job', phase: 'final', status: 'done', startedAt: iso(T0), endedAt: iso(T0 + 1500), ms: 1500 });
    expect(timing.remediation[0]).toEqual({ id: 'F-239rem1', status: 'resolved', openedAt: iso(T0), closedAt: iso(T0 + 500), ms: 500 });
    expect(timing.missing).toEqual([]);
    expect(timing.reviewMs).toBe(1500);
    expect(timing.remediationMs).toBe(500);
    expect(timing.totalMs).toBe(2000);
    expect(timing.unknown).toEqual({ rounds: 0, remediation: 0, openFindings: 0 });
    // a still-running round: measured against `now` when given, otherwise the exact prerequisite is named
    const withRunning = mkState(withOpen.tasks.T1.review.final.findings, [...base.tasks.T1.jobs, { id: 'j2', phase: 'plan', status: 'running', startedAt: iso(T0 + 2000) }]);
    const timingNow = computeSolTiming(withRunning, { now: T0 + 5000 });
    expect(timingNow.rounds.find((r) => r.id === 'j2')).toMatchObject({ source: 'review-job', phase: 'plan', status: 'running', ms: 3000 });
    expect(timingNow.missing).toEqual([]);
    expect(timingNow.reviewMs).toBe(4500);
    const timingNoNow = computeSolTiming(withRunning);
    expect(timingNoNow.rounds.find((r) => r.id === 'j2').ms).toBeNull();
    expect(timingNoNow.missing).toEqual([{ kind: 'round', id: 'j2', need: 'job endedAt (the round must finish) or a still-running job with now' }]);
    expect(timingNoNow.reviewMs).toBe(1500);
    expect(timingNoNow.totalMs).toBe(2000);
    expect(timingNoNow.unknown).toMatchObject({ rounds: 1 });
  }, 30_000);

  it(rowTitle('V5-01:249', 'authorized scoped test fixtures drive mutation, failure injection and recovery along sol-review command resolution and task intake: real intake mutates, corrupt/wrong-schema state and a corrupt turn marker recover through the same intake chain, a stale lock is stolen (dead holder) and the intake still lands, and a revoked activation is recorded as owner-stop'), () => {
    identity('V5-01:249');
    sourceContains(SOL_REVIEW_ENTRY, 'export function revokeActivation', 'function stealable', 'LOCK_STALE_MS', 'export function turnMarkerFile');
    const root = tmp('b38-l3-249-');
    const sid = 's1';
    const statePath = solStateFile(root, sid);
    // mutation through the real intake chain
    const c1 = intake(root, sid, 'intake before any corruption', 'T-b38ok');
    expect(c1.seq).toBe(1);
    expect(readSolState(root, sid).activeTaskId).toBe('T-b38ok');
    // failure injection 1: a corrupt state file (mid-intake kill) → readSolState null → the same intake chain recovers
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, '{broken json');
    expect(readSolState(root, sid)).toBeNull();
    const c2 = intake(root, sid, 'recovered from corrupt state', 'T-b38rec');
    expect(c2.seq).toBe(1);
    expect(readSolState(root, sid)).toMatchObject({ activeTaskId: 'T-b38rec', sessionId: sid });
    // failure injection 2: a valid-JSON wrong-schema state → null → recover again
    fs.writeFileSync(statePath, JSON.stringify({ foo: 1, notTheSchema: true }));
    expect(readSolState(root, sid)).toBeNull();
    intake(root, sid, 'recovered from wrong schema', 'T-b38rec2');
    expect(readSolState(root, sid)).toMatchObject({ activeTaskId: 'T-b38rec2' });
    // failure injection 3: a corrupt turn marker → take returns null without throwing → a fresh write recovers it
    writeTurnMarker(root, { sessionId: sid, kind: 'activate', goal: 'g', prompt: '/ukit:sol-review recover the marker', now: T0 });
    fs.writeFileSync(turnMarkerFile(root, sid), 'garbage-not-json');
    expect(takeTurnMarker(root, { sessionId: sid, prompt: '/ukit:sol-review recover the marker', now: T0 + 1 })).toBeNull();
    writeTurnMarker(root, { sessionId: sid, kind: 'activate', goal: 'g', prompt: '/ukit:sol-review recover the marker', now: T0 + 2 });
    expect(takeTurnMarker(root, { sessionId: sid, prompt: '/ukit:sol-review recover the marker', now: T0 + 3 })).toMatchObject({ kind: 'activate', consumed: false });
    expect(JSON.parse(fs.readFileSync(turnMarkerFile(root, sid), 'utf8'))).toMatchObject({ consumed: true });
    // failure injection 4: a stale lock from a provably dead holder is stolen and the intake still lands
    const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
    expect(dead.status).toBe(0);
    const staleLock = `${statePath}.lock`;
    fs.writeFileSync(staleLock, JSON.stringify({ pid: dead.pid, host: os.hostname(), token: 'stale-token-b38' }));
    const backdated = new Date(Date.now() - 61_000);
    fs.utimesSync(staleLock, backdated, backdated);
    const cS = claimExpansion(root, { sessionId: sid });
    expect(writeActivation(root, { sessionId: sid, goal: 'intake after stale lock steal', claim: cS })).toBe(true);
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T-b38stolen', expectedGoal: 'intake after stale lock steal' });
    expect(readSolState(root, sid)).toMatchObject({ activeTaskId: 'T-b38stolen' });
    expect(readSolState(root, sid).tasks['T-b38stolen'].carriedFrom, 'the recovery chain carried the earlier goals forward').toBe('T-b38rec2');
    expect(fs.existsSync(staleLock), 'the stolen lock is released after the write').toBe(false);
    // recovery of a just-written activation: the owner revoked it → the pending is recorded as cancelled owner-stop
    const cR = claimExpansion(root, { sessionId: sid });
    expect(writeActivation(root, { sessionId: sid, goal: 'to be revoked', claim: cR })).toBe(true);
    revokeActivation(root, { sessionId: sid, claim: cR });
    expect(readSolStateFile(root, sid).tasks.pending).toMatchObject({ cancelled: true, cancelReason: 'owner-stop', goal: 'to be revoked' });
  }, 30_000);
});
