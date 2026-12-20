// @test-size large — honest resource profile: 4 row drives over the real sol-review runtime
// (.claude/ukit/runtime/sol-review.mjs — the copy this repo's hooks run) and one real git repo for
// the fingerprint capture. All state lives in per-test temp project roots (real sol-review state
// files); the drives are in-process, no sleeps, no network, no process.env mutation.
//
// Batch 38 lane 3 (pool-plan §"Lane 3 — Sol-review admission + Auto Decision recorded evidence
// artifacts", part b/3): the LAST 4 rows of the lane's 14 V5-01 rows (ledger id order). The split
// off lane3-admission-v501.test.js exists only because the enforced audit gate caps a file at 10
// it() cases (test-size large → app-heavy → 10 cases/file); rows 056…249 live there, the V5-03
// rows in lane3-decision-v503.test.js. Every title byte-contains `[V5-01:NNN]` and the exact
// master sentence; the identity bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is
// asserted in-test via expectRowIdentity.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  activeFor, addTaskGoal, attachTask, bindActivation, claimExpansion, clearHostGoals, computeSolTiming,
  currentFingerprint, goalsSection, hostIdentity, isReviewerUnavailable, recordSessionModel,
  readSolState, reviewerStatus, reviewerUnavailableCode, revokeActivation, solObligations,
  solStateFile, taskGoals, writeActivation, writeTurnMarker,
} from '../../../.claude/ukit/runtime/sol-review.mjs';
import {
  SENTENCES, SOL_REVIEW_ENTRY, expectEntryPoints, expectRowIdentity, idOf, makeGitRepo,
  makeTmpTracker, readSolStateFile, rowTitle, sha32, sourceContains, writeSolStateFile,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const T0 = 1763613600000; // fixed clock for recorded timestamps
const iso = (ms) => new Date(ms).toISOString();

const identity = (itemId) => {
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title carries the item id prefix`).toContain(`[${itemId}]`);
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title byte-contains the master sentence`).toContain(SENTENCES[itemId]);
  return expectRowIdentity(itemId);
};

const intake = (root, sid, goal, taskInstanceId, claim) => {
  const c = claim ?? claimExpansion(root, { sessionId: sid });
  expect(writeActivation(root, { sessionId: sid, goal, claim: c }), `writeActivation ${taskInstanceId}`).toBe(true);
  bindActivation(root, { sessionId: sid, taskInstanceId, expectedGoal: goal });
  return c;
};

describe('b38 lane 3 (b/3) — sol-review admission artifacts (V5-01)', () => {
  it(rowTitle('V5-01:270', 'user-facing result + supported diagnostic of canonical task persistence and source references used in the normal workflow: a real intake persists the canonical record (schema-tagged, session-scoped) at the documented state path, the host /goal diagnostic joins and replaces goals on the live task, clearHostGoals keeps the sol-review source, and the legacy goal shape still reads back'), () => {
    identity('V5-01:270');
    expectEntryPoints();
    sourceContains(SOL_REVIEW_ENTRY, 'export function addTaskGoal', 'export function clearHostGoals', 'export function goalsSection', 'export function taskGoals');
    const root = tmp('b38-l3-270-');
    const sid = 's1';
    // the normal workflow: claim → activation → bind, then read the persisted canonical record back
    intake(root, sid, 'persist the canonical task record', 'T1');
    const statePath = solStateFile(root, sid);
    expect(statePath).toBe(path.join(root, '.ukit', 'storage', 'sol-review', `${sid}.json`));
    expect(fs.existsSync(statePath)).toBe(true);
    const canonical = readSolStateFile(root, sid);
    expect(canonical).toMatchObject({ schema: 'ukit-sol-review/1', sessionId: sid, activeTaskId: 'T1' });
    expect(canonical.tasks.T1).toMatchObject({ goal: 'persist the canonical task record', claimSeq: 1 });
    // the supported diagnostic: goalsSection renders the owner goals with their source references
    expect(addTaskGoal(root, { sessionId: sid, taskInstanceId: 'T1', text: 'keep the run green', source: 'host-goal' })).toBe(true);
    expect(goalsSection(readSolStateFile(root, sid).tasks.T1)).toBe(
      '# OWNER GOALS FOR THIS SOL TASK (every item must be fully met — a later item adds to earlier ones unless it explicitly replaces them)\n'
      + '1. [/ukit:sol-review] persist the canonical task record\n2. [/goal] keep the run green\n',
    );
    // a second host /goal REPLACES the previous host goal; the sol-review goal stays
    expect(addTaskGoal(root, { sessionId: sid, taskInstanceId: 'T1', text: 'keep the run green and fast', source: 'host-goal' })).toBe(true);
    expect(readSolStateFile(root, sid).tasks.T1.goals.map((g) => `${g.source}:${g.text}`)).toEqual([
      'sol-review:persist the canonical task record', 'host-goal:keep the run green and fast',
    ]);
    // duplicate host goal → refused (no write)
    expect(addTaskGoal(root, { sessionId: sid, taskInstanceId: 'T1', text: 'keep the run green and fast', source: 'host-goal' })).toBe(false);
    // /goal clear drops only host-goal entries; the sol-review source stays
    expect(clearHostGoals(root, { sessionId: sid, taskInstanceId: 'T1' })).toBe(true);
    expect(readSolStateFile(root, sid).tasks.T1.goals.map((g) => g.source)).toEqual(['sol-review']);
    expect(clearHostGoals(root, { sessionId: sid, taskInstanceId: 'T1' })).toBe(false);
    // the legacy single-goal shape still reads back through taskGoals (source reference retained)
    expect(taskGoals({ goal: 'legacy only' })).toEqual([{ text: 'legacy only', source: 'sol-review' }]);
    expect(taskGoals(null)).toEqual([]);
    expect(taskGoals({ goals: [{ text: 'kept', source: 'sol-review' }, { text: '', source: 'host-goal' }] }).map((g) => g.text)).toEqual(['kept']);
  }, 30_000);

  it(rowTitle('V5-01:276', 'actual candidate, host or environment, inputs, and terminal result captured when they affect identity checks for original content after fresh-session retrieval: the content fingerprint names the reviewed candidate, hostIdentity maps each engine id, the observed model + prompt hash + job spans are recorded on the state, and a fresh session re-reads the same identity'), async () => {
    identity('V5-01:276');
    sourceContains(SOL_REVIEW_ENTRY, 'export async function currentFingerprint', 'export function hostIdentity', 'export function recordSessionModel', 'export function computeSolTiming');
    const root = tmp('b38-l3-276-');
    const sid = 's1';
    // candidate capture: the content fingerprint of the real worktree (a real git repo)
    makeGitRepo(root, { 'doc.md': '# b38 identity fixture\n' });
    const fp = await currentFingerprint(root);
    expect(fp).toMatch(/^[0-9a-f]{64}$/);
    // host/environment capture: each engine's session id maps to its identity, none → null
    expect(hostIdentity({ CLAUDE_CODE_SESSION_ID: 'claude-s1' })).toEqual({ id: 'claude-s1', engine: 'claude' });
    expect(hostIdentity({ UKIT_HARNESS: 'omp', OMP_SESSION_ID: 'omp-s1' })).toEqual({ id: 'omp-s1', engine: 'omp' });
    expect(hostIdentity({ UKIT_HARNESS: 'codex', CODEX_SESSION_ID: 'codex-s1' })).toEqual({ id: 'codex-s1', engine: 'codex' });
    expect(hostIdentity({})).toBeNull();
    expect(hostIdentity({ UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: 'cc-s1' })).toEqual({ id: 'cc-s1', engine: 'claude' });
    // inputs capture: the intake records the goal + claim, the turn marker hashes this exact prompt
    intake(root, sid, 'identity check for original content', 'T1');
    const prompt = '/ukit:sol-review identity check for original content';
    const marker = writeTurnMarker(root, { sessionId: sid, kind: 'activate', goal: 'identity check for original content', prompt, now: T0 });
    expect(marker.promptHash).toBe(sha32(prompt));
    expect(marker.promptHash).not.toBe(prompt);
    // terminal result capture: the observed model lands in its own record, the job spans on the state
    recordSessionModel(root, sid, 'gpt-6-luna');
    const modelFile = path.join(root, '.ukit', 'storage', 'sol-review', 'models', `${sid}.json`);
    expect(fs.existsSync(modelFile)).toBe(true);
    expect(JSON.parse(fs.readFileSync(modelFile, 'utf8'))).toMatchObject({ model: 'gpt-6-luna' });
    const st = readSolStateFile(root, sid);
    st.tasks.T1.jobs = [
      { id: 'j1', phase: 'final', status: 'done', startedAt: iso(T0), endedAt: iso(T0 + 1500) },
      { id: 'j2', phase: 'plan', status: 'running', startedAt: iso(T0 + 2000) },
    ];
    writeSolStateFile(root, st, sid);
    const timing = computeSolTiming(readSolStateFile(root, sid), { now: T0 + 5000 });
    expect(timing.rounds.find((r) => r.id === 'j1')).toMatchObject({ source: 'review-job', phase: 'final', status: 'done', ms: 1500 });
    expect(timing.rounds.find((r) => r.id === 'j2')).toMatchObject({ source: 'review-job', phase: 'plan', status: 'running', ms: 3000 });
    expect(timing.missing).toEqual([]);
    expect(timing.totalMs).toBe(4500);
    // fresh-session retrieval: the SAME identity re-reads; another session reads nothing of ours
    const before = readSolStateFile(root, sid);
    expect(readSolState(root, sid)).toEqual(before);
    expect(readSolState(root, 'other-session')).toBeNull();
    expect(before.tasks.T1.goal).toBe('identity check for original content');
  }, 30_000);

  it(rowTitle('V5-01:278', 'affected dependents verified BEFORE accepting the identity check for original content after fresh-session retrieval on the integrated result: a wrong expectedGoal never binds, a double bind is a no-op, the bound task feeds every dependent reader (activeFor, solObligations, goalsSection), attach moves the identity with merged goals and the richer history winning, and a wrong claim revokes nothing'), () => {
    identity('V5-01:278');
    sourceContains(SOL_REVIEW_ENTRY, 'export function bindActivation', 'export function attachTask', 'export function revokeActivation');
    const root = tmp('b38-l3-278-');
    const sid = 's1';
    const GOAL = 'identity goal for original content';
    // the activation waits as pending; the router binds only the goal THIS expansion wrote
    const c1 = claimExpansion(root, { sessionId: sid });
    expect(writeActivation(root, { sessionId: sid, goal: GOAL, claim: c1 })).toBe(true);
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T1', expectedGoal: 'a DIFFERENT goal' });
    let s = readSolState(root, sid);
    expect(s.tasks.pending, 'the wrong expectedGoal never consumed the pending').toMatchObject({ goal: GOAL });
    expect(s.activeTaskId).toBe('pending');
    expect(s.tasks.T1).toBeUndefined();
    // the correct expectedGoal binds: pending gone, task live
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T1', expectedGoal: GOAL });
    s = readSolState(root, sid);
    expect(s.tasks.pending).toBeUndefined();
    expect(s.activeTaskId).toBe('T1');
    expect(s.tasks.T1.goal).toBe(GOAL);
    // a second bind is a no-op: no pending, no phantom T2
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T2', expectedGoal: GOAL });
    s = readSolState(root, sid);
    expect(s.tasks.T2).toBeUndefined();
    expect(s.activeTaskId).toBe('T1');
    // the dependents of the bound identity, verified before anything is accepted
    expect(activeFor(root, sid, 'T1')).toMatchObject({ goal: GOAL });
    expect(solObligations(root, sid, 'T1')).toMatchObject({ active: true, goals: [GOAL] });
    expect(goalsSection(s.tasks.T1)).toContain(`1. [/ukit:sol-review] ${GOAL}`);
    // attach (route moved the id): the identity moves with merged goals; the old record is marked
    expect(attachTask(root, { sessionId: sid, fromTaskId: 'T1', toTaskId: 'T9' })).toBe(true);
    s = readSolState(root, sid);
    expect(s.tasks.T9.attachedFrom).toBe('T1');
    expect(s.tasks.T1.supersededBy).toBe('T9');
    expect(s.tasks.T9.goals.map((g) => g.text)).toEqual([GOAL]);
    expect(activeFor(root, sid, 'T9')).toMatchObject({ goal: GOAL });
    // the richer record wins: T8 carries an approved plan, so the attach keeps it as the base
    const st = readSolStateFile(root, sid);
    st.tasks.T8 = {
      goal: 'the integrated result goal', activatedAt: iso(T0 + 100),
      plan: { version: 1, verdict: 'ĐỒNG Ý', grounds: ['approved plan'], findings: [] },
    };
    writeSolStateFile(root, st, sid);
    expect(attachTask(root, { sessionId: sid, fromTaskId: 'T9', toTaskId: 'T8' })).toBe(true);
    s = readSolState(root, sid);
    expect(s.tasks.T8.attachedFrom).toBe('T9');
    expect(s.tasks.T8.plan.verdict, 'the richer history survived the attach').toBe('ĐỒNG Ý');
    expect(s.tasks.T8.goals.map((g) => g.text)).toEqual([GOAL, 'the integrated result goal']);
    expect(s.tasks.T9.supersededBy).toBe('T8');
    expect(s.activeTaskId).toBe('T8');
    expect(activeFor(root, sid, 'T9')).toBeNull();
    // a wrong claim revokes nothing: the state file is byte-identical after the refused call
    const before = JSON.stringify(readSolStateFile(root, sid));
    expect(revokeActivation(root, { sessionId: sid, claim: { seq: 999, at: Date.now() } })).toBeUndefined();
    expect(JSON.stringify(readSolStateFile(root, sid))).toBe(before);
  }, 30_000);

  it(rowTitle('V5-01:293', 'user-facing result + supported diagnostic of requirement mapping and applicability used in the normal workflow: solObligations maps a live task to its outstanding obligations (degraded when the reviewer was unavailable, never blocking), the unavailable codes classify exactly, and reviewerStatus answers what the reviewer is doing and what is next'), () => {
    identity('V5-01:293');
    sourceContains(SOL_REVIEW_ENTRY, 'export function solObligations', 'export function reviewerUnavailableCode', 'export function isReviewerUnavailable', 'export function reviewerStatus');
    const root = tmp('b38-l3-293-');
    const sid = 's1';
    intake(root, sid, 'map the requirement to its applicability', 'T1');
    // a fresh task maps to both outstanding obligations, nothing degraded, goals carried through
    const fresh = solObligations(root, sid, 'T1');
    expect(fresh).toMatchObject({ active: true, advisoryOnly: true, missing: [], waitingOn: null });
    expect(fresh.wouldMiss).toEqual(['sol-review-plan-approval', 'sol-review-final-approval']);
    expect(fresh.degraded).toEqual([]);
    expect(fresh.goals).toEqual(['map the requirement to its applicability']);
    // an unknown task id maps to nothing (diagnostic stays honest)
    expect(solObligations(root, sid, 'T404')).toMatchObject({ active: false, missing: [], advisory: [] });
    // reviewer-unavailable phases degrade instead of blocking: wouldMiss empty, reasons named
    const st = readSolStateFile(root, sid);
    st.tasks.T1.plan = { version: 1, reviewerUnavailable: { reason: 'timeout' } };
    st.tasks.T1.final = { version: 1, reviewerUnavailable: { reason: 'exit-429 too many requests' } };
    writeSolStateFile(root, st, sid);
    const degraded = solObligations(root, sid, 'T1');
    expect(degraded.wouldMiss).toEqual([]);
    expect(degraded.degraded).toEqual([{ phase: 'plan', reason: 'timeout' }, { phase: 'final', reason: 'exit-429 too many requests' }]);
    // the unavailable code classification (same distinct codes as sol-advisor)
    expect(reviewerUnavailableCode('timeout')).toBe('timeout');
    expect(reviewerUnavailableCode('spawn-error')).toBe('no-cli');
    expect(reviewerUnavailableCode('exit-3 quota exceeded')).toBe('quota');
    expect(reviewerUnavailableCode('exit-1 unauthorized')).toBe('auth');
    expect(reviewerUnavailableCode('exit-2 plain failure')).toBe('error');
    expect(isReviewerUnavailable('timeout')).toBe(true);
    expect(isReviewerUnavailable('spawn-error')).toBe(true);
    expect(isReviewerUnavailable('exit-1 unauthorized')).toBe(true);
    expect(isReviewerUnavailable('exit-2 plain failure')).toBe(false);
    // reviewerStatus over the normal workflow states (per-adapter diagnostic)
    const st2 = readSolStateFile(root, sid);
    delete st2.tasks.T1.plan;
    delete st2.tasks.T1.final;
    writeSolStateFile(root, st2, sid);
    expect(reviewerStatus(readSolState(root, sid))).toEqual({ state: 'idle', nextAction: 'Request a plan review.' });
    st2.tasks.T1.plan = { version: 1, verdict: 'ĐỒNG Ý', grounds: ['approved'], findings: [] };
    writeSolStateFile(root, st2, sid);
    expect(reviewerStatus(readSolState(root, sid)).nextAction).toBe('Plan reviewed: implement, then request the final review.');
    st2.tasks.T1.jobs = [{ id: 'j1', phase: 'plan', status: 'running', startedAt: iso(T0), pid: process.pid }];
    writeSolStateFile(root, st2, sid);
    const running = reviewerStatus(readSolState(root, sid));
    expect(running.state).toBe('running');
    expect(running.nextAction).toContain('j1');
    // open blocking finding → findings-open; final ĐẠT + closed → done
    st2.tasks.T1.jobs = [];
    st2.tasks.T1.review = { plan: { outcome: 'ok', rounds: 1, findings: [{ id: 'F-293a1', ref: 'src/app.js', status: 'OPEN', severity: 'major', blocking: true, root_cause: 'gap', issue: 'the plan misses a requirement', evidence: 'no mapping line', new_evidence: '', raisedOn: iso(T0) }] } };
    writeSolStateFile(root, st2, sid);
    const fo = reviewerStatus(readSolState(root, sid));
    expect(fo.state).toBe('findings-open');
    expect(fo.nextAction).toContain('F-293a1');
    st2.tasks.T1.final = { version: 1, verdict: 'ĐẠT', fingerprint: 'f'.repeat(64), grounds: ['matches the master'], findings: [] };
    st2.tasks.T1.review.plan.findings[0].status = 'VERIFIED';
    writeSolStateFile(root, st2, sid);
    expect(reviewerStatus(readSolState(root, sid)).state).toBe('done');
    // unavailable path: reviewerUnavailable + a failed last job + no final verdict
    const st3 = readSolStateFile(root, sid);
    delete st3.tasks.T1.final;
    st3.tasks.T1.plan = { version: 1, reviewerUnavailable: { reason: 'timeout' } };
    st3.tasks.T1.review.plan.findings[0].status = 'OPEN';
    st3.tasks.T1.jobs = [{ id: 'j0', phase: 'plan', status: 'failed', startedAt: iso(T0), endedAt: iso(T0 + 10) }];
    writeSolStateFile(root, st3, sid);
    const un = reviewerStatus(readSolState(root, sid));
    expect(un.state).toBe('unavailable');
    expect(un.nextAction).toContain('Reviewer unavailable (timeout)');
  }, 30_000);
});
