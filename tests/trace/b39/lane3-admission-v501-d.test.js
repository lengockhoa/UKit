// @test-size medium — honest resource profile: 13 integration-shaped row drives over the real
// mission surfaces (declared size: multi-module in-process integration; 13 cases ≤ 20/file).
// (goal.mjs dispatch fold, plan.mjs owner-steering records, journal receipts, language.mjs +
// hooks.mjs englishExcerpts, sol-review.mjs packet gates). All state lives in per-test temp
// project roots (real mission stores, real journal files); the only child processes are the ONE
// memoized npm pack + isolated global install for the ordinary-installed-path rows (348, 359).
// No sleeps, no network, no process.env mutation; the plan drives pass an explicit fixed clock.
//
// Batch 39 lane 3 (pool-plan §"Lane 3 — Sol-review admission recorded evidence artifacts — b38
// lane-3 continuation (V5-01, class=report)", part d/2): one literal it(title('NNN', …)) per
// ledger row, every title byte-contains `[V5-01:NNN]` and the exact master sentence; the identity
// bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is asserted in-test. This part
// carries the 13 rows V5-01:328/329/333/348/351/356/359/368/370/376/378/380/408 the lane-3 refs
// bind here (byte-exact refs; the ≤10-per-file guidance is advisory and never changes a verdict).
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { validateCounter, validateVerdict } from '../../../.claude/ukit/runtime/sol-review.mjs';
import {
  GOAL_ADAPTER_VERSION, GOAL_LIFECYCLE_LIMITS, NATIVE_GOAL_LIMITS, dispatchEnd, dispatchStart,
  goalStatus, goalSupport,
} from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  addEvidence, confirmMutation, decisionValidity, endJob, intendMutation, jobRecovery, keepsOwnerStop,
  nextStep, readPlan, recordDecision, setCandidate, setNext, setPlan, setPlanBlocker, startJob,
  standingOwnerStop,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { listPrompts, readPromptText, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized, languageState, putNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { englishExcerpts } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  GOAL_ENTRY, MID, SENTENCES, T0, disposeInstalled, ensureInstalled, expectEntryPoints,
  expectRowIdentity, gitShortHead, idOf, insideInstalledPrefix, makeTmpTracker, missionDirOf,
  pathOf, readMissionEvents, seedMission, sha256Hex, sourceContains, title,
} from './helpers-lane3.js';

const { tmp, track, teardown } = makeTmpTracker();
afterEach(teardown);
afterAll(disposeInstalled);

const identity = (id) => {
  expect(expect.getState().currentTestName, `${id} the it() title carries the item id prefix`).toContain(`[V5-01:${id}]`);
  expect(expect.getState().currentTestName, `${id} the it() title byte-contains the master sentence`).toContain(SENTENCES[id]);
  return expectRowIdentity(id);
};

// A temp mission store with a folded plan + candidate (the owner-steering record surface).
const seedPlanRoot = (name, candidate) => {
  const root = tmp(name);
  seedMission(root, ['s1', 'sA', 'sB']);
  return (async () => {
    await setPlan({ projectRoot: root, missionId: MID, objective: `b39 lane3 ${name} mission` });
    await setCandidate({ projectRoot: root, missionId: MID, id: candidate });
    return root;
  })();
};

const eventOf = (root, kind, extra = {}) => readMissionEvents(root).find((e) => e.kind === kind && (!extra.match || extra.match(e)));

describe('b39 lane 3 (d/2) — sol-review admission recorded evidence artifacts (V5-01)', () => {
  it(title('328', 'the genuinely inapplicable english-representation case is recorded with its actual scope condition: an English owner prompt lands on the direct path with zero calls and no stored record (nothing is added — no representation exists), while the scoped contrast (a Vietnamese prompt with a stored normalization) is served with its paired English lines — inapplicability recorded, not skipped'), { timeout: 60_000 }, async () => {
    identity('328');
    sourceContains('template_project/.claude/ukit/runtime/mission/language.mjs', "path: 'direct'");
    sourceContains('template_project/.claude/ukit/runtime/mission/hooks.mjs', 'Nothing is added for an English prompt');
    sourceContains('template_project/.claude/ukit/runtime/mission/hooks.mjs', 'export function englishExcerpts', "p.lang === 'vi'");
    const root = tmp('b39-l3-328-');
    seedMission(root, ['s1']);
    const enText = 'Implement the V5 trace closure gate.';
    const viText = 'Hiện thực cổng trace V5 và đóng các hàng ledger.';
    const en = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: enText, missionId: MID });
    const vi = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: viText, missionId: MID });
    expect(en.prompt.promptId).toBe('P-1');
    expect(en.prompt.lang).toBe('en');
    expect(vi.prompt.lang).toBe('vi');

    // the recorded state BEFORE any normalization exists: English = direct (the actual scope condition)
    const st0 = languageState({ projectRoot: root, missionId: MID, prompts: listPrompts(root, MID), config: {} });
    expect(st0.prompts.find((r) => r.promptId === 'P-1')).toMatchObject({ lang: 'en', path: 'direct', calls: 0 });
    expect(st0.prompts.find((r) => r.promptId === 'P-2')).toMatchObject({ lang: 'vi', path: 'short', calls: 0 });
    expect(st0.calls).toBe(0);

    // inapplicable case: a requirement sourced from the ENGLISH prompt gets NO representation
    const graph = { state: { reqs: {
      'R-1': { id: 'R-1', promptId: 'P-1', span: { promptId: 'P-1', start: 1, end: 2 }, text: enText, status: 'active' },
      'R-2': { id: 'R-2', promptId: 'P-2', span: { promptId: 'P-2', start: 1, end: 9 }, text: viText, status: 'active' },
      'R-3': { id: 'R-3', promptId: 'P-2', span: { promptId: 'P-2', start: 50, end: 60 }, text: viText, status: 'active' },
    } } };
    const task = { id: 'T-1', reqIds: ['R-1', 'R-2', 'R-3'] };
    expect(englishExcerpts(root, MID, graph, { id: 'T-1', reqIds: ['R-1'] }), 'an English prompt has no representation: nothing is added').toBe('');

    // scoped contrast: a Vietnamese prompt WITH a stored normalization IS served (so the empty case
    // above is a genuine scope condition, not a broken feature)
    const put = putNormalized({
      projectRoot: root, missionId: MID, sha: vi.prompt.textSha256,
      english: 'Implement the V5 trace gate and close the ledger rows with recorded evidence.',
      mapping: [{ label: '1', src: [1, 1], en: [1, 1], srcSpan: { promptId: 'P-2', start: 1, end: 9 }, missing: [] }],
      source: viText, model: 'b39-drive', producer: 'b39 lane3 328', binding: { promptId: 'P-2', sessionKey: 's1' },
    });
    expect(put.ok).toBe(true);
    const out = englishExcerpts(root, MID, graph, task);
    expect(out).toContain('[language] T-1 English working representation of the same requirement(s):');
    expect(out).toContain('- R-2 (P-2 English): Implement the V5 trace gate and close the ledger rows with recorded evidence.');
    expect(out).not.toContain('lost');
    expect(englishExcerpts(root, MID, graph, { id: 'T-1', reqIds: ['R-3'] }), 'an unpaired block adds nothing either').toBe('');

    // the actual scope conditions are recorded: en → no record at all; vi → the stored record
    expect(getNormalized(root, MID, en.prompt.textSha256), 'no representation exists for the English prompt').toBeNull();
    const rec = getNormalized(root, MID, vi.prompt.textSha256);
    expect(rec).toMatchObject({ sourceSha256: vi.prompt.textSha256, calls: 1, model: 'b39-drive', producer: 'b39 lane3 328', promptId: 'P-2', ownerSession: 's1', missionId: MID });
    const st1 = languageState({ projectRoot: root, missionId: MID, prompts: listPrompts(root, MID), config: {} });
    expect(st1.prompts.find((r) => r.promptId === 'P-1'), 'the English row stays direct with zero calls after the vi record').toMatchObject({ path: 'direct', calls: 0 });
    expect(st1.prompts.find((r) => r.promptId === 'P-2')).toMatchObject({ path: 'normalized', calls: 1, model: 'b39-drive' });
    expect(st1.calls).toBe(1);
  }, 60_000);

  it(title('329', 'the existing task record retains command, evidence owner, and exact resulting status for the V5-20 normalization boundary and result reuse: the plan job record keeps its command/owner/status/ref/executedScope, a success naming a DIFFERENT command is recorded as failure with the mismatch, and the normalization record keeps its producer/promptId/ownerSession evidence-owner fields'), { timeout: 60_000 }, async () => {
    identity('329');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function startJob', 'export async function endJob', 'commandMismatch');
    sourceContains('template_project/.claude/ukit/runtime/mission/language.mjs', 'producer', 'ownerSession', 'mappingMethod');
    const root = await seedPlanRoot('b39-l3-329-', 'c-329');
    const sha = sha256Hex('b39-329 normalization source');
    const ref = `normalized/${sha}.json`;

    // the real job record: command, evidence owner, exact resulting status — all retained
    const j1 = await startJob({ projectRoot: root, missionId: MID, jobId: 'job-norm-329', kind: 'normalize', candidate: 'c-329', owner: 's1', command: 'ukit mission normalize --file', scope: ref, sessionKey: 's1', now: T0 });
    expect(j1).toMatchObject({ ok: true, attempt: 1 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'job-norm-329', outcome: 'success', ref, scope: ref, owner: 's1', command: 'ukit mission normalize --file', candidate: 'c-329' })).toMatchObject({ ok: true });
    let st = readPlan(root, MID, { now: T0 });
    const rec1 = st.jobs.find((j) => j.jobId === 'job-norm-329');
    expect(rec1).toMatchObject({ kind: 'normalize', owner: 's1', command: 'ukit mission normalize --file', status: 'success', ref, executedScope: ref, candidate: 'c-329' });
    expect(typeof rec1.endedAt).toBe('number');

    // a success that names a DIFFERENT command than the job recorded is a failure with both values
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'job-norm-329b', kind: 'normalize', candidate: 'c-329', owner: 's1', command: 'ukit mission normalize --file', sessionKey: 's1', now: T0 + 60_000 })).toMatchObject({ ok: true });
    const r2 = await endJob({ projectRoot: root, missionId: MID, jobId: 'job-norm-329b', outcome: 'success', owner: 's1', command: 'ukit mission normalize --WRONG', candidate: 'c-329' });
    expect(r2).toMatchObject({ ok: true, outcome: 'failure', commandMismatch: { requested: 'ukit mission normalize --file', executed: 'ukit mission normalize --WRONG' } });
    st = readPlan(root, MID, { now: T0 + 60_000 });
    expect(st.jobs.find((j) => j.jobId === 'job-norm-329b')).toMatchObject({ status: 'failure', commandMismatch: { requested: 'ukit mission normalize --file', executed: 'ukit mission normalize --WRONG' } });

    // the V5-20 normalization boundary record keeps its evidence owner + attribution
    const put = putNormalized({
      projectRoot: root, missionId: MID, sha, english: 'Implement the V5 trace gate and close the ledger rows.',
      mapping: [{ label: '1', src: [1, 1], en: [1, 1], srcSpan: { start: 1, end: 9 }, missing: [] }],
      source: 'Hiện thực cổng trace V5 và đóng các hàng ledger.', model: 'b39-drive',
      producer: 'ukit mission normalize --file', binding: { promptId: 'P-1', sessionKey: 's1', controllerGeneration: 1 },
    });
    expect(put.ok).toBe(true);
    expect(put.record).toMatchObject({ sourceSha256: sha, calls: 1, model: 'b39-drive', producer: 'ukit mission normalize --file', promptId: 'P-1', ownerSession: 's1', controllerGeneration: 1, missionId: MID });
    expect(getNormalized(root, MID, sha), 'the stored result is reused (never re-invoked)').toEqual(put.record);
  }, 60_000);

  it(title('333', 'the V5-20 normalization boundary matches its recorded baseline: a stored record is deterministic-blocks mapped and byte-identical on read-back, a second put for the same digest reuses the existing record (budget-exhausted, never re-invoked), a foreign-mission record is never served, and a replayed prompt counts its calls exactly once'), { timeout: 60_000 }, async () => {
    identity('333');
    sourceContains('template_project/.claude/ukit/runtime/mission/language.mjs', "mappingMethod: 'deterministic-blocks-v1'", 'budget-exhausted', 'Identity guard');
    const root = tmp('b39-l3-333-');
    seedMission(root, ['s1']);
    const source = '## 01 Hiện thực cổng trace V5\n\nĐóng các hàng ledger với bằng chứng ghi lại.';
    const english = '## 01 Implement the V5 trace gate\n\nClose the ledger rows with recorded evidence.';
    const sha = sha256Hex(source);

    // baseline: the deterministic mapping record
    const put = putNormalized({ projectRoot: root, missionId: MID, sha, english, source, model: 'b39-baseline' });
    expect(put.ok).toBe(true);
    expect(put.record).toMatchObject({ sourceSha256: sha, mappingMethod: 'deterministic-blocks-v1', calls: 1, model: 'b39-baseline', missionId: MID });
    expect(put.record.coverage).toMatchObject({ sourceBlocks: expect.any(Number), mapped: expect.any(Number), unmapped: expect.any(Number) });
    expect(put.record.coverage.sourceBlocks, 'the built mapping has real coverage').toBeGreaterThan(0);
    expect(Array.isArray(put.record.mapping) && put.record.mapping.length > 0, 'the built mapping has real block pairs').toBe(true);

    // read-back is byte-identical to what was stored (compatibility claimed → matched)
    expect(getNormalized(root, MID, sha)).toEqual(put.record);

    // result reuse: a second put for the same digest returns the existing record (never re-invoked)
    const again = putNormalized({ projectRoot: root, missionId: MID, sha, english: 'different english', source, model: 'b39-other' });
    expect(again).toMatchObject({ ok: false, reason: 'budget-exhausted' });
    expect(again.existing).toEqual(put.record);
    expect(getNormalized(root, MID, sha)).toEqual(put.record);

    // isolation baselines: another digest has no record; a foreign-mission record is never served
    expect(getNormalized(root, MID, sha256Hex('b39 other source'))).toBeNull();
    const foreignSha = sha256Hex('b39 foreign source');
    const normDir = path.join(missionDirOf(root, MID), 'normalized');
    fs.mkdirSync(normDir, { recursive: true });
    fs.writeFileSync(path.join(normDir, `${foreignSha}.json`), JSON.stringify({ sourceSha256: foreignSha, english: 'foreign', mapping: [], calls: 1, missionId: 'M-OTHER', ts: T0 }));
    expect(getNormalized(root, MID, foreignSha), 'a record carrying another mission id is never served').toBeNull();

    // replay counting: the same digest three times counts its calls once
    const p = { promptId: 'P-1', lang: 'vi', origin: 'user', text: 'x', truncated: false, textSha256: sha };
    const st = languageState({ projectRoot: root, missionId: MID, prompts: [p, p, p], config: {} });
    expect(st.prompts.map((r) => r.path)).toEqual(['normalized', 'normalized', 'normalized']);
    expect(st.prompts.map((r) => r.calls)).toEqual([1, 0, 0]);
    expect(st.calls).toBe(1);
    expect(st.pending).toEqual([]);

    // input baselines: a bad digest and an empty english are refused, never stored
    expect(putNormalized({ projectRoot: root, missionId: MID, sha: 'not-a-sha', english: 'x', source })).toMatchObject({ ok: false, reason: 'bad-sha' });
    expect(putNormalized({ projectRoot: root, missionId: MID, sha: sha256Hex('b39 empty english'), english: '   ', source })).toMatchObject({ ok: false, reason: 'empty' });
  }, 60_000);

  it(title('348', 'caller resolution and artifact version are verified BEFORE the scoped dispatch counts as installed-consumer evidence: the driven module resolves inside the isolated prefix, the installed package version matches the worktree and the tarball, one scoped dispatch (dispatchStart→dispatchEnd) runs through the INSTALLED module over a mission whose full original source stays reachable, and a source-level caller is refused the label'), { timeout: 420_000 }, async () => {
    identity('348');
    const ctx = await ensureInstalled();
    const installedGoal = ctx.installedRel(path.join('template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'));
    // caller resolution FIRST: the driven surface is the installed copy, source never carries the label
    expect(insideInstalledPrefix(ctx, installedGoal), 'the dispatch surface resolves inside the installed prefix').toBe(true);
    expect(insideInstalledPrefix(ctx, pathOf(GOAL_ENTRY)), 'a source-level caller fails the installed-consumer label').toBe(false);
    // artifact version: installed package.json === worktree package.json === packed tarball
    const worktreePkg = JSON.parse(fs.readFileSync(pathOf('package.json'), 'utf8'));
    const installedPkg = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8'));
    expect(installedPkg.version).toBe(worktreePkg.version);
    expect(ctx.tarballName).toBe(`ngockhoale-ukit-${worktreePkg.version}.tgz`);
    expect(fs.readFileSync(installedGoal), 'the installed adapter is byte-identical to the shipped module').toEqual(fs.readFileSync(pathOf(GOAL_ENTRY)));

    const mod = await import(pathToFileURL(installedGoal).href);
    const srcMod = await import(pathToFileURL(pathOf(GOAL_ENTRY)).href);
    expect(mod.goalSupport('claude', null), 'the installed adapter behaves like source on the same inputs').toEqual(srcMod.goalSupport('claude', null));

    // one scoped dispatch that can reach full original source, driven through the INSTALLED module
    const root = tmp('b39-l3-348-');
    seedMission(root, ['s1']);
    const big = `b39-348 original source ${'y'.repeat(33 * 1024)}`;
    const pr = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: big, missionId: MID });
    expect(pr.ok).toBe(true);
    const full = readPromptText(root, MID, pr.prompt.promptId);
    expect(full.complete, 'the mission this dispatch runs in can reach its full original source').toBe(true);
    expect(full.text).toBe(big);

    const start = await mod.dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-348', description: 'installed-consumer evidence drive', now: T0 });
    expect(start).toMatchObject({ ok: true, activated: true });
    expect(await mod.dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-348', sessionKey: 's1', status: 'completed', observedModel: 'gpt-6-luna' })).toMatchObject({ ok: true });
    const view = mod.goalStatus(root, MID, 's1');
    expect(view.dispatches[0]).toMatchObject({ toolUseId: 'tu-348', status: 'completed', observedModel: 'gpt-6-luna' });
    expect(view.goalId).toBe(start.goalId);
    const ev = eventOf(root, 'goal.activate');
    expect(ev.data.support, 'the dispatch record carries the adapter support actually computed').toMatchObject({ host: 'claude', mode: 'ukit-continuation' });
    // the label holds only with BOTH verified conditions: resolved installed caller + matching artifact version
    const label = { callerResolvedInsidePrefix: insideInstalledPrefix(ctx, installedGoal), artifactVersionMatch: installedPkg.version === worktreePkg.version, dispatchObserved: view.dispatches[0]?.status === 'completed' };
    expect(Object.values(label).every(Boolean), 'installed-consumer evidence: every precondition verified').toBe(true);
    expect(label.callerResolvedInsidePrefix && insideInstalledPrefix(ctx, pathOf(GOAL_ENTRY)), 'the source-level caller can never satisfy the same precondition').toBe(false);
  }, 420_000);

  it(title('351', 'the genuinely inapplicable dispatch/compact-context cases are recorded with their actual scope conditions: native-goal-not-probed, native-unavailable, native-unverified, and native-state-unknown each fall back to ukit-continuation with the executor owning continuation, the native case is the applicable contrast, and the fallback is recorded on the real dispatch event'), { timeout: 60_000 }, async () => {
    identity('351');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'native-goal-not-probed', 'native-unavailable', 'native-unverified', 'native-state-unknown');
    // inapplicable case 1 — the actual condition: no native goal was probed at all
    expect(goalSupport('claude', null)).toEqual({
      host: 'claude', adapterVersion: GOAL_ADAPTER_VERSION, mode: 'ukit-continuation', operation: 'dispatchStart',
      continuationOwner: 'ukit-executor', fallbackReason: 'native-goal-not-probed', limits: GOAL_LIFECYCLE_LIMITS,
    });
    // inapplicable cases 2-4 — each with its actual scope condition
    expect(goalSupport('codex', { available: false })).toMatchObject({ host: 'codex', mode: 'ukit-continuation', continuationOwner: 'ukit-executor', fallbackReason: 'native-unavailable' });
    expect(goalSupport('omp', { available: true, verified: false, operation: 'plan' })).toMatchObject({ host: 'omp', mode: 'ukit-continuation', fallbackReason: 'native-unverified' });
    expect(goalSupport('claude', { available: true, verified: true, operation: 'x', state: { status: 'unknown' } })).toMatchObject({ host: 'claude', mode: 'ukit-continuation', fallbackReason: 'native-state-unknown' });
    // applicable contrast: a verified native goal is NOT inapplicable (proves the conditions are real)
    const nativeOk = goalSupport('claude', { available: true, verified: true, operation: 'goal-set' });
    expect(nativeOk).toMatchObject({ host: 'claude', mode: 'native', operation: 'goal-set', continuationOwner: 'host-native-goal', limits: NATIVE_GOAL_LIMITS });
    expect('fallbackReason' in nativeOk, 'the applicable case records no fallback').toBe(false);
    // an unknown engine records its own condition
    expect(goalSupport('mystery', { available: true, verified: true, operation: 'x' })).toMatchObject({ host: 'unknown', mode: 'native' });

    // the inapplicability is recorded on the real dispatch event, not just computed
    const root = tmp('b39-l3-351-');
    seedMission(root, ['s1']);
    const start = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-351', description: 'inapplicable-native drive', nativeGoal: null, now: T0 });
    expect(start).toMatchObject({ ok: true, activated: true });
    const ev = eventOf(root, 'goal.activate');
    expect(ev.data.support).toEqual(goalSupport('claude', null));
    expect(ev.data.support).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-probed', continuationOwner: 'ukit-executor' });
    const view = goalStatus(root, MID, 's1');
    expect(view.support).toEqual(goalSupport('claude', null));
  }, 60_000);

  it(title('356', 'Goal handoff through the normal dispatcher matches its recorded baseline: the fold of the real dispatch events equals the pure baseline computation for both handoff modes (ukit-continuation and native), the dispatch roundtrip records the observed model and terminal status, and the owner-facing decision record stays valid for its candidate'), { timeout: 60_000 }, async () => {
    identity('356');
    sourceContains('template_project/.claude/ukit/runtime/mission/goal.mjs', 'export async function dispatchStart', 'export async function dispatchEnd', 'support: goalSupport(engine, nativeOf(nativeGoal))');
    const root = tmp('b39-l3-356-');
    seedMission(root, ['s1', 's2']);
    await setPlan({ projectRoot: root, missionId: MID, objective: 'b39 lane3 356 handoff baseline' });
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-356' });

    // baseline A: ukit-continuation handoff — the fold equals the pure baseline computation
    const a = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 'tu-356a', description: 'baseline A drive', nativeGoal: null, now: T0 });
    expect(a).toMatchObject({ ok: true, activated: true });
    expect(await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-356a', sessionKey: 's1', status: 'completed', observedModel: 'gpt-6-luna' })).toMatchObject({ ok: true });
    const viewA = goalStatus(root, MID, 's1');
    expect(viewA.support).toEqual(goalSupport('claude', null));
    expect(viewA.dispatches[0]).toMatchObject({ toolUseId: 'tu-356a', status: 'completed', observedModel: 'gpt-6-luna', description: 'baseline A drive' });
    expect(typeof viewA.dispatches[0].endedAt).toBe('number');

    // baseline B: native handoff on another session — same match against its own baseline
    const native = { available: true, verified: true, operation: 'goal-set' };
    const b = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's2', engine: 'codex', toolUseId: 'tu-356b', description: 'baseline B drive', nativeGoal: native, now: T0 });
    expect(b).toMatchObject({ ok: true, activated: true });
    const viewB = goalStatus(root, MID, 's2');
    expect(viewB.support).toEqual(goalSupport('codex', native));
    expect(viewB.support).toMatchObject({ mode: 'native', continuationOwner: 'host-native-goal' });

    // the roundtrip is fully recorded on the mission events (the normal dispatcher's journal)
    const activate1 = readMissionEvents(root).find((e) => e.kind === 'goal.activate' && e.sessionKey === 's1');
    expect(activate1.data.support).toEqual(goalSupport('claude', null));
    expect(eventOf(root, 'dispatch.end')).toMatchObject({ sessionKey: 's1', data: { toolUseId: 'tu-356a', status: 'completed', observedModel: 'gpt-6-luna' } });

    // the owner-facing decision record stays valid for its candidate (compatibility claimed → matched)
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-356', decision: 'keep the dispatcher handoff baseline', candidate: 'c-356' })).toMatchObject({ ok: true });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'd-356', valid: true, reasons: [] }]);
  }, 60_000);

  it(title('359', 'dispatch and compact context run through the ordinary installed path where source-level tests would miss packaging or adapter behavior: the installed goal module drives a real dispatch roundtrip, its support/fold outputs equal source on the same store, and the compacted goal-fold cache is written by the installed runtime'), { timeout: 420_000 }, async () => {
    identity('359');
    const ctx = await ensureInstalled();
    const installedGoal = ctx.installedRel(path.join('template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'));
    expect(insideInstalledPrefix(ctx, installedGoal), 'the driven dispatch surface is the installed copy').toBe(true);
    expect(insideInstalledPrefix(ctx, pathOf(GOAL_ENTRY)), 'source-level is not the installed path').toBe(false);
    expect(fs.readFileSync(installedGoal), 'packaging ships the real adapter byte-identically').toEqual(fs.readFileSync(pathOf(GOAL_ENTRY)));
    const mod = await import(pathToFileURL(installedGoal).href);
    const srcMod = await import(pathToFileURL(pathOf(GOAL_ENTRY)).href);
    // adapter behavior parity across the dispatch decision matrix
    const matrix = [
      ['claude', null], ['codex', null], ['omp', null], ['mystery', null],
      ['claude', { available: true, verified: true, operation: 'goal-set' }],
      ['codex', { available: false }],
    ];
    for (const [engine, native] of matrix) {
      expect(mod.goalSupport(engine, native), `goalSupport parity ${engine}/${JSON.stringify(native ?? null)}`).toEqual(srcMod.goalSupport(engine, native));
    }

    // the real dispatch roundtrip through the INSTALLED module over a temp mission store
    const root = tmp('b39-l3-359-');
    seedMission(root, ['s1']);
    expect(await mod.dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'omp', toolUseId: 'tu-359', description: 'installed dispatch drive', now: T0 })).toMatchObject({ ok: true, activated: true });
    expect(await mod.dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-359', sessionKey: 's1', status: 'completed' })).toMatchObject({ ok: true });
    const view = mod.goalStatus(root, MID, 's1');
    expect(view.dispatches[0]).toMatchObject({ toolUseId: 'tu-359', status: 'completed' });
    expect(view.support).toEqual(srcMod.goalSupport('omp', null));
    // the same store read by the SOURCE module folds identically (packaging never changes semantics)
    expect(srcMod.goalStatus(root, MID, 's1').dispatches[0]).toMatchObject({ toolUseId: 'tu-359', status: 'completed' });
    // compact context: the installed runtime wrote the compacted goal-fold cache over the real events
    expect(fs.existsSync(path.join(missionDirOf(root, MID), 'goal-fold.json')), 'the compact-context fold cache exists after the installed drive').toBe(true);
    expect(eventOf(root, 'dispatch')).toMatchObject({ sessionKey: 's1', engine: 'omp', data: { toolUseId: 'tu-359' } });
  }, 420_000);

  it(title('368', 'the expected observation for owner steering is recorded BEFORE its output is inspected: the decision.record artifact lands first (event order proven), the prediction is derived from the recorded record alone, the inspected validity output matches it exactly — including after a candidate change — and the revision keeps its revisedFrom provenance'), { timeout: 60_000 }, async () => {
    identity('368');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function recordDecision', 'export async function decisionValidity', 'revisedFrom');
    const root = await seedPlanRoot('b39-l3-368-', 'c-368');

    // EXPECTATION FIRST: the decision record is the expected observation (adopt c-368 → valid)
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-368', decision: 'adopt candidate c-368 for the trace gate', scope: 'tests/trace/b39', candidate: 'c-368' })).toMatchObject({ ok: true });
    const st0 = readPlan(root, MID);
    const recorded = st0.decisions.find((d) => d.id === 'd-368');
    expect(recorded).toMatchObject({ id: 'd-368', decision: 'adopt candidate c-368 for the trace gate', scope: 'tests/trace/b39', rejected: false, candidate: 'c-368' });
    // the prediction is derived from the RECORDED record alone, before any inspection of the output
    const predict = (rec, cur) => ({ id: rec.id, valid: rec.candidate === cur, reasons: rec.candidate === cur ? [] : ['candidate-changed'] });
    const expected = [predict(recorded, st0.candidate.id)];
    expect(expected).toEqual([{ id: 'd-368', valid: true, reasons: [] }]);

    // THEN inspect the output: the observed validity matches the recorded expectation exactly
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual(expected);

    // event order proof: the expectation artifact precedes the candidate change it reacts to
    const recSeq = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'd-368').seq;
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-369' });
    const candSeq = readMissionEvents(root).filter((e) => e.kind === 'candidate.set').at(-1).seq;
    expect(recSeq, 'the recorded expectation precedes the inspected change').toBeLessThan(candSeq);

    // the changed candidate: prediction from the SAME recorded record, then the inspection
    const st1 = readPlan(root, MID);
    const expected2 = [predict(recorded, st1.candidate.id)];
    expect(expected2).toEqual([{ id: 'd-368', valid: false, reasons: ['candidate-changed'] }]);
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual(expected2);

    // revising the decision rebinds it and keeps its provenance
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-368', decision: 'adopt candidate c-369 instead', candidate: 'c-369' })).toMatchObject({ ok: true });
    const st2 = readPlan(root, MID);
    expect(st2.decisions.find((d) => d.id === 'd-368')).toMatchObject({ decision: 'adopt candidate c-369 instead', revisedFrom: 'adopt candidate c-368 for the trace gate' });
    expect(await decisionValidity({ projectRoot: root, missionId: MID })).toEqual([{ id: 'd-368', valid: true, reasons: [] }]);
  }, 60_000);

  it(title('370', 'the chosen owner-steering implementation respects concrete project, owner, and operation limits: the controller lease holder may operate, another session is refused with controller-held, a decision without a decision is invalid, a recorded owner STOP fences job starts and mutation intents, bare acknowledgements keep the STOP standing, and nextStep reports the stopped state'), { timeout: 60_000 }, async () => {
    identity('370');
    sourceContains('template_project/.claude/ukit/runtime/mission/controller.mjs', "reason: 'controller-held'");
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', "'owner-stop'", 'export function keepsOwnerStop');
    const root = await seedPlanRoot('b39-l3-370-', 'c-370');

    // owner limit: the controller lease holder may operate; the lease is real
    const lease = await acquireController({ projectRoot: root, missionId: MID, sessionKey: 'sA' });
    expect(lease).toMatchObject({ ok: true, generation: expect.any(Number) });
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-370', kind: 'review', candidate: 'c-370', sessionKey: 'sA', now: T0 })).toMatchObject({ ok: true });

    // owner/operation limit: another session cannot steer while the lease is held
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-370', decision: 'try to steer from sB', sessionKey: 'sB' })).toEqual({ ok: false, reason: 'controller-held', controllerHeld: true, holder: expect.objectContaining({ owner: 'sA', generation: expect.any(Number) }) });
    // operation limits: malformed operations are refused, never guessed
    expect(await recordDecision({ projectRoot: root, missionId: MID, id: 'd-370b' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-370b', candidate: 'c-370', sessionKey: 'sA' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-370', outcome: 'exploded' })).toEqual({ ok: false, reason: 'invalid' });

    // owner limit: a recorded owner STOP fences job starts and mutation intents
    const stop = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: 'STOP — hold all writes until I say resume', ownerStop: true, origin: 'user', engine: 'claude', missionId: MID });
    expect(stop.ok).toBe(true);
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-370c', kind: 'review', candidate: 'c-370', sessionKey: 'sA', now: T0 })).toEqual({ ok: false, reason: 'owner-stop' });
    expect(await intendMutation({ projectRoot: root, missionId: MID, id: 'mut-370', action: 'npm publish' })).toEqual({ ok: false, reason: 'owner-stop' });

    // the STOP keeps standing under bare acknowledgements, and is released by a real work order
    expect(keepsOwnerStop('ok'), 'a bare acknowledgement keeps the STOP standing').toBe(true);
    const stopPrompt = { promptId: stop.prompt.promptId, ownerStop: true, origin: 'user', text: 'STOP — hold all writes until I say resume' };
    expect(standingOwnerStop([stopPrompt, { promptId: 'P-2', ownerStop: false, origin: 'user', text: 'ok' }])).toEqual({ promptId: stopPrompt.promptId });
    expect(standingOwnerStop([stopPrompt, { promptId: 'P-2', ownerStop: false, origin: 'user', text: 'now resume the trace work' }])).toBeNull();

    // the folded state reports the stopped owner-steering condition
    const st = readPlan(root, MID, { now: T0 });
    const step = nextStep(st);
    expect(step.kind).toBe('stopped');
    expect(step.reason).toBe(`owner STOP in ${stopPrompt.promptId}; wait for a new owner prompt`);
  }, 60_000);

  it(title('376', 'receipt, actual result, and requested scope are reconciled before owner steering finalizes: an intent without a receipt forces reconcile-mutation, a receipt without an intent is unknown-mutation, a conflicting receipt is refused after settlement, a scope mismatch records the failure with both scopes, and the recovery step is named before the finalize record'), { timeout: 60_000 }, async () => {
    identity('376');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', "'unknown-mutation'", 'already-', 'scopeMismatch', 'reconcile-mutation');
    const root = await seedPlanRoot('b39-l3-376-', 'c-376');

    // requested scope: the intent records what owner steering ASKS to change
    expect(await intendMutation({ projectRoot: root, missionId: MID, id: 'mut-376', action: 'npm publish @ngockhoale/ukit', target: '@ngockhoale/ukit', head: gitShortHead() })).toMatchObject({ ok: true, attempt: 1 });
    expect(nextStep(readPlan(root, MID)), 'an intent without a receipt forces reconciliation BEFORE anything else').toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'mut-376', action: 'npm publish @ngockhoale/ukit', target: '@ngockhoale/ukit' }] });
    // a receipt without an intent is an explicit error, never a fabricated success
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-ghost', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    // a second intent for the same unreconciled id is refused
    expect(await intendMutation({ projectRoot: root, missionId: MID, id: 'mut-376', action: 'npm publish @ngockhoale/ukit', target: '@ngockhoale/ukit' })).toEqual({ ok: false, reason: 'unreconciled-intent' });

    // the actual result settles the receipt
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-376', outcome: 'success', ref: 'v5.2.81' })).toMatchObject({ ok: true });
    expect(readPlan(root, MID).mutations.find((m) => m.id === 'mut-376')).toMatchObject({ id: 'mut-376', status: 'success', ref: 'v5.2.81' });
    expect(nextStep(readPlan(root, MID)).kind, 'the reconciled mutation no longer gates the plan').not.toBe('reconcile-mutation');
    // a conflicting receipt after settlement is refused — the recorded receipt is never overwritten
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-376', outcome: 'failure' })).toEqual({ ok: false, reason: 'already-success' });
    // the identical receipt is idempotent
    expect(await confirmMutation({ projectRoot: root, missionId: MID, id: 'mut-376', outcome: 'success', ref: 'v5.2.81' })).toEqual({ ok: true, duplicate: true });

    // requested scope vs executed scope on the job plane: mismatch → failure with both values
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-376', kind: 'publish', candidate: 'c-376', scope: 'npm/latest', sessionKey: 's1', now: T0 })).toMatchObject({ ok: true });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-376', outcome: 'success', scope: 'npm/latest', candidate: 'c-376' })).toMatchObject({ ok: true });
    expect(readPlan(root, MID, { now: T0 }).jobs.find((j) => j.jobId === 'j-376')).toMatchObject({ status: 'success', executedScope: 'npm/latest' });
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-376b', kind: 'publish', candidate: 'c-376', scope: 'npm/latest', sessionKey: 's1', now: T0 + 60_000 })).toMatchObject({ ok: true });
    const sm = await endJob({ projectRoot: root, missionId: MID, jobId: 'j-376b', outcome: 'success', scope: 'npm/next', candidate: 'c-376' });
    expect(sm).toMatchObject({ ok: true, outcome: 'failure', scopeMismatch: { requested: 'npm/latest', executed: 'npm/next' } });
    expect(readPlan(root, MID, { now: T0 + 60_000 }).jobs.find((j) => j.jobId === 'j-376b')).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'npm/latest', executed: 'npm/next' } });

    // the mismatch is not finalizable: the named recovery step comes before the finalize record
    expect(nextStep(readPlan(root, MID, { now: T0 + 60_000 }))).toMatchObject({ kind: 'recover-job', job: { jobId: 'j-376b', kind: 'publish', status: 'failure' }, strategy: 'retry' });
    expect(await setNext({ projectRoot: root, missionId: MID, action: 'reconcile the j-376b scope failure, then publish' })).toMatchObject({ ok: true });
    expect(readPlan(root, MID, { now: T0 + 60_000 }).next).toMatchObject({ action: 'reconcile the j-376b scope failure, then publish' });
  }, 60_000);

  it(title('378', 'real case selection and result scope are inspected and recorded before owner steering is called verified: the recovery matrix over real failed jobs selects retry, then reassign, then escalate; nextStep names the exact failed job; and the inspection is recorded in the plan evidence + traced Next before any verified claim'), { timeout: 60_000 }, async () => {
    identity('378');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export function jobRecovery', 'export function nextStep', "'reassign'", "'escalate'");
    const root = await seedPlanRoot('b39-l3-378-', 'c-378');
    const cases = [];

    // real case selection over real failed jobs (same kind/candidate/key — the recovery selector's input)
    for (const [n, want] of [[1, 'retry'], [2, 'reassign'], [3, 'escalate']]) {
      const jobId = `j-378-${n}`;
      expect(await startJob({ projectRoot: root, missionId: MID, jobId, kind: 'verify', candidate: 'c-378', sessionKey: 's1', now: T0 + n * 60_000 })).toMatchObject({ ok: true, attempt: n });
      expect(await endJob({ projectRoot: root, missionId: MID, jobId, outcome: 'failure', ref: `run-${n}` })).toMatchObject({ ok: true });
      const st = readPlan(root, MID, { now: T0 + n * 60_000 + 1000 });
      const last = st.jobs.at(-1);
      expect(last).toMatchObject({ jobId, kind: 'verify', status: 'failure', ref: `run-${n}` });
      expect(jobRecovery(st, last), `case ${n} failure(s) selects`).toBe(want);
      cases.push({ case: n, failures: n, selected: want });
    }
    // result scope: nextStep names the EXACT failed job (never a vague recovery)
    expect(nextStep(readPlan(root, MID, { now: T0 + 4 * 60_000 }))).toMatchObject({ kind: 'recover-job', job: { jobId: 'j-378-3', kind: 'verify', status: 'failure' }, strategy: 'escalate' });

    // the inspection is recorded BEFORE any verified claim (plan evidence on the current candidate)
    expect(await addEvidence({
      projectRoot: root, missionId: MID, kind: 'verification', ref: 'b39-lane3-378', ok: true,
      summary: `case matrix: ${cases.map((c) => `${c.failures} failure(s)->${c.selected}`).join(', ')}; nextStep names the exact failed job j-378-3`,
      candidate: 'c-378',
    })).toMatchObject({ ok: true });
    const ev = readPlan(root, MID, { now: T0 + 4 * 60_000 }).evidence.at(-1);
    expect(ev).toMatchObject({ kind: 'verification', ref: 'b39-lane3-378', ok: true, candidate: 'c-378', stale: false });
    expect(ev.summary).toContain('1 failure(s)->retry');
    expect(ev.summary).toContain('3 failure(s)->escalate');

    // the verified claim is traced against the recorded Next (G22 trace contract): the Next is
    // recorded first, then the executed step links it in the trace with its result
    expect(await setNext({ projectRoot: root, missionId: MID, action: 'call owner steering verified only after the recorded case matrix' })).toMatchObject({ ok: true });
    expect(await setNext({ projectRoot: root, missionId: MID, verified: 'case matrix recorded in plan evidence b39-lane3-378', result: 'ok' })).toMatchObject({ ok: true });
    const st = readPlan(root, MID, { now: T0 + 4 * 60_000 });
    expect(st.trace.at(-1)).toMatchObject({ next: 'call owner steering verified only after the recorded case matrix', executed: 'case matrix recorded in plan evidence b39-lane3-378', result: 'ok' });
  }, 60_000);

  it(title('380', 'the actual error, wait, and recovery statuses are captured when owner steering cannot reach its passing outcome: an invalid outcome errors, the running job reports await-job with its deadline, the deadline pass reports reconcile-job with the timeout status, recovery selects retry then reassign then escalate, the blocker is set, and no record claims success'), { timeout: 60_000 }, async () => {
    identity('380');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', "'await-job'", "'reconcile-job'", 'deadline-passed', 'export async function setPlanBlocker');
    const root = await seedPlanRoot('b39-l3-380-', 'c-380');

    // ERROR: an invalid outcome is captured as an actual error, never as a result
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-380-a', outcome: 'exploded' })).toEqual({ ok: false, reason: 'invalid' });

    // WAIT: the running job reports the wait status with its real deadline
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-380', kind: 'verify', candidate: 'c-380', sessionKey: 's1', now: T0 })).toMatchObject({ ok: true, attempt: 1 });
    expect(nextStep(readPlan(root, MID, { now: T0 }))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'j-380', kind: 'verify', deadlineAt: T0 + 30 * 60 * 1000 }] });

    // TIMEOUT: past the deadline the actual status is timeout + reconcile (never a fabricated pass)
    const st2 = readPlan(root, MID, { now: T0 + 31 * 60 * 1000 });
    expect(st2.jobs.find((j) => j.jobId === 'j-380')).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(st2)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'j-380', kind: 'verify', status: 'timeout' } });

    // RECOVERY: retry → reassign → escalate over the real failed attempts
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-380', outcome: 'timeout', ref: 'run-1' })).toMatchObject({ ok: true });
    let st3 = readPlan(root, MID, { now: T0 + 32 * 60 * 1000 });
    expect(jobRecovery(st3, st3.jobs.find((j) => j.jobId === 'j-380'))).toBe('retry');
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-380r', kind: 'verify', candidate: 'c-380', sessionKey: 's1', now: T0 + 32 * 60 * 1000 })).toMatchObject({ ok: true, attempt: 2 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-380r', outcome: 'failure', ref: 'run-2' })).toMatchObject({ ok: true });
    st3 = readPlan(root, MID, { now: T0 + 33 * 60 * 1000 });
    expect(jobRecovery(st3, st3.jobs.at(-1))).toBe('reassign');
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-380r2', kind: 'verify', candidate: 'c-380', sessionKey: 's1', now: T0 + 33 * 60 * 1000 })).toMatchObject({ ok: true, attempt: 3 });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-380r2', outcome: 'failure', ref: 'run-3' })).toMatchObject({ ok: true });
    st3 = readPlan(root, MID, { now: T0 + 34 * 60 * 1000 });
    expect(nextStep(st3)).toMatchObject({ kind: 'recover-job', job: { jobId: 'j-380r2', status: 'failure' }, strategy: 'escalate' });

    // the escalation is captured as a blocker with its prerequisite
    expect(await setPlanBlocker({ projectRoot: root, missionId: MID, id: 'blk-380', cause: 'reassign exhausted after a timeout and two failures on the verify lane', prerequisite: 'owner decision on the verify lane' })).toMatchObject({ ok: true });
    expect(nextStep(readPlan(root, MID, { now: T0 + 34 * 60 * 1000 }))).toEqual({ kind: 'blocked', blockers: [{ id: 'blk-380', cause: 'reassign exhausted after a timeout and two failures on the verify lane', prerequisite: 'owner decision on the verify lane', milestone: '', ts: expect.any(Number) }] });

    // a cancelled job keeps the genuine reported result next to its disposition
    expect(await startJob({ projectRoot: root, missionId: MID, jobId: 'j-380c', kind: 'audit', candidate: 'c-380', sessionKey: 's1', now: T0 + 35 * 60 * 1000 })).toMatchObject({ ok: true });
    expect(await endJob({ projectRoot: root, missionId: MID, jobId: 'j-380c', outcome: 'cancelled', reported: 'success', ref: 'run-c' })).toMatchObject({ ok: true });
    const st4 = readPlan(root, MID, { now: T0 + 36 * 60 * 1000 });
    expect(st4.jobs.find((j) => j.jobId === 'j-380c')).toMatchObject({ status: 'cancelled', reported: 'success' });

    // no fabricated pass anywhere: every job record holds its real non-passing status
    expect(st4.jobs.map((j) => j.status)).toEqual(['timeout', 'failure', 'failure', 'cancelled']);
    expect(nextStep(st4).kind).toBe('blocked');
  }, 60_000);

  it(title('408', 'the discriminating condition for sol and verification packets: every fully-implemented verdict/counter packet passes the real gates while every partially-implemented packet (missing keys, extra keys, wrong-phase verdict, malformed grounds/findings/counter entries) is refused — the partial packets can never sneak through'), { timeout: 60_000 }, async () => {
    identity('408');
    sourceContains('.claude/ukit/runtime/sol-review.mjs', 'export function validateVerdict', 'export function validateCounter', 'EVIDENCE_REQUIRED');
    const finding = { ref: 'tests/trace/b39', status: 'open', severity: 'major', blocking: true, root_cause: 'a partially-implemented packet would pass', issue: 'the gate accepts an incomplete packet', evidence: 'no discriminating condition recorded', new_evidence: '', verify: 'drive the real gates with partial packets' };
    const planPacket = { verdict: 'ĐỒNG Ý', grounds: ['the plan satisfies the mapped requirements'], findings: [finding] };
    const finalPacket = { verdict: 'ĐẠT', grounds: ['the integrated result is verified'], findings: [{ ...finding, status: 'closed' }] };

    // the full packets pass (a partially-implemented gate fails these too — but full must pass)
    expect(validateVerdict('plan', planPacket)).toBe(true);
    expect(validateVerdict('final', finalPacket)).toBe(true);
    // an older reviewer reply without `verify` is still valid (the optional key)
    const { verify: _drop, ...legacy } = finding;
    expect(validateVerdict('final', { verdict: 'CẦN SỬA', grounds: ['not there yet'], findings: [legacy] })).toBe(true);

    // PARTIAL packets — every one must FAIL the discriminating condition
    const partial = [
      ['missing grounds', () => validateVerdict('plan', { verdict: 'ĐỒNG Ý', findings: [] })],
      ['missing findings', () => validateVerdict('plan', { verdict: 'ĐỒNG Ý', grounds: [] })],
      ['extra key on the packet', () => validateVerdict('plan', { ...planPacket, note: 'extra' })],
      ['wrong-phase verdict (plan carries a final verdict)', () => validateVerdict('plan', { ...planPacket, verdict: 'ĐẠT' })],
      ['wrong-phase verdict (final carries a plan verdict)', () => validateVerdict('final', { ...finalPacket, verdict: 'PHẢN BIỆN' })],
      ['verdict outside the phase enum', () => validateVerdict('plan', { ...planPacket, verdict: 'MAYBE' })],
      ['grounds not a string array', () => validateVerdict('plan', { ...planPacket, grounds: ['ok', 5] })],
      ['findings not an array', () => validateVerdict('plan', { ...planPacket, findings: 'none' })],
      ['finding missing a required key', () => validateVerdict('plan', { ...planPacket, findings: [{ ...finding, root_cause: undefined }] })],
      ['finding with an extra key', () => validateVerdict('plan', { ...planPacket, findings: [{ ...finding, verify: 'x', extra: 1 }] })],
      ['finding with a bad severity', () => validateVerdict('plan', { ...planPacket, findings: [{ ...finding, severity: 'blocker' }] })],
      ['finding with a bad status', () => validateVerdict('plan', { ...planPacket, findings: [{ ...finding, status: 'fixed' }] })],
      ['finding with a non-boolean blocking', () => validateVerdict('plan', { ...planPacket, findings: [{ ...finding, blocking: 'yes' }] })],
    ];
    const refused = [];
    for (const [name, run] of partial) {
      expect(run(), `partial packet refused: ${name}`).toBe(false);
      refused.push(name);
    }
    // verification-packet counter: a partial counter is refused with its reason, a full one accepted
    expect(validateCounter([{ id: 'R-1', decision: 'ACCEPTED', evidence: 'adopted into the plan with the fixture change', action: 'apply' }])).toBeNull();
    const counterRefusals = [
      ['counter not an array', () => validateCounter({ id: 'R-1' })],
      ['entry without a string id', () => validateCounter([{ decision: 'ACCEPTED' }])],
      ['duplicate id in one counter', () => validateCounter([{ id: 'R-1', decision: 'ACCEPTED' }, { id: 'R-1', decision: 'NEEDS_EVIDENCE' }])],
      ['unknown decision', () => validateCounter([{ id: 'R-1', decision: 'SURE_WHATEVER' }])],
      ['rejection without the required evidence', () => validateCounter([{ id: 'R-2', decision: 'REJECTED_WITH_EVIDENCE', evidence: 'too short' }])],
      ['already-resolved without evidence', () => validateCounter([{ id: 'R-3', decision: 'ALREADY_RESOLVED' }])],
      ['out-of-scope with 14-char evidence', () => validateCounter([{ id: 'R-4', decision: 'OUT_OF_SCOPE', evidence: '12345678901234' }])],
    ];
    for (const [name, run] of counterRefusals) {
      expect(typeof run(), `partial counter refused with a reason: ${name}`).toBe('string');
    }
    // the discriminating condition holds: full in, partial out — recorded on both planes
    expect(refused.length).toBe(partial.length);
    expect(counterRefusals.length).toBe(7);
  }, 60_000);
});
