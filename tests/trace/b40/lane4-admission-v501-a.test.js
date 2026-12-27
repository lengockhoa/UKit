// @test-size medium — honest resource profile: 7 integration-shaped row drives over the real
// sol-review runtime (.claude/ukit/runtime/sol-review.mjs — the copy this repo's hooks run: scope
// validation, source availability, sol/verification packet gates) and the real mission plan
// record. All state lives in per-test temp project roots (real git repos for the fingerprint
// drives, real sol-review state files, real plan stores); the only child processes are git
// fixture commits. No sleeps, no network, no process.env mutation.
//
// Batch 40 lane 4 (pool-plan §"Lane 4 — Sol-review admission recorded evidence artifacts — b39
// lane-3 continuation (V5-01, class=report)", part a/3): one literal it(title('NNN', …)) per
// ledger row, every title byte-contains `[V5-01:NNN]` and the exact master sentence (the composer
// throws on any byte drift); the identity bar (sha16(sentence) === ledger textSha, flip-safe gap
// tie) is asserted in-test via expectRowIdentity. This part carries the 7 sol/packet rows
// V5-01:318/411/412/413/414/415/416; the mission rows live in lane4-admission-v501-b.test.js and
// the installed-copy rows in lane4-admission-v501-c.test.js (byte-exact refs win).
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  currentFingerprint, diffIfListingStable, patchPathsAllowed, readSolReviewConfig, solObligations,
  validateCounter, validateVerdict,
} from '../../../.claude/ukit/runtime/sol-review.mjs';
import { sensitivePath } from '../../../.claude/ukit/runtime/sol-advisor.mjs';
import {
  addEvidence, readPlan, setCandidate, setPlan,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import {
  MID, SENTENCES, SOL_REVIEW_ENTRY, T0, disposeInstalled, expectEntryPoints, expectRowIdentity,
  makeGitRepo, makeTmpTracker, measureMs, pathOf, readMissionEvents, readSolStateFile, seedMission,
  solTaskState, sourceContains, title, writeSolStateFile,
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

// A temp project with the stored solReview policy the drives read back, over a real git repo so
// fingerprints/bundles have a real HEAD.
const seedConfiguredGitRoot = (name, files) => {
  const root = tmp(name);
  makeGitRepo(root, files);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview: { reviewerModel: 'unic-sol-b40', maxRounds: 4 } }));
  return root;
};

// A temp plan store with a folded plan + candidate (the recorded-evidence surface for the
// measured-comparison and expectation-first rows).
const seedPlanRoot = async (name, candidate) => {
  const root = tmp(name);
  seedMission(root, ['s1']);
  await setPlan({ projectRoot: root, missionId: MID, objective: `b40 lane4 ${name} mission` });
  await setCandidate({ projectRoot: root, missionId: MID, id: candidate });
  return root;
};

const iso = (ms) => new Date(ms).toISOString();

// A valid sol finding (every required key the packet gate enforces).
const finding = (n, over = {}) => ({
  ref: `tests/trace/b40#${n}`, status: 'open', severity: 'major', blocking: true,
  root_cause: `root cause ${n}`, issue: `issue ${n}`, evidence: `evidence ${n}`,
  new_evidence: '', verify: `verify ${n}`, ...over,
});
const planPacket = (n = 1, over = {}) => ({ verdict: 'ĐỒNG Ý', grounds: [`the plan satisfies the mapped requirements ${n}`], findings: [finding(n)], ...over });
const finalPacket = (n = 1, over = {}) => ({ verdict: 'ĐẠT', grounds: [`the integrated result is verified ${n}`], findings: [finding(n, { status: 'closed' })], ...over });
// A finding as the finding-ledger (t.review.<phase>) stores it: uppercase status (solObligations'
// OPEN_S/DONE_S) plus the ledger id the advisory view reports.
const reviewFinding = (n, over = {}) => ({ id: `F-${n}`, ...finding(n, { status: 'OPEN', ...over }) });

describe('b40 lane 4 (a/3) — sol-review admission recorded evidence artifacts (V5-01)', () => {
  it(title('318', SENTENCES['318'], 'authorized scoped fixtures over the real scope-validation + source-availability surfaces: a patch naming a sensitive path is refused by scope validation, an injected listing instability omits the diff instead of shipping a stale patch, recovery through the stabilized listing lets the same diff through, and the live source fingerprint observes every available source byte (tracked change + untracked file) deterministically'), { timeout: 60_000 }, async () => {
    identity('318');
    expectEntryPoints();
    sourceContains(SOL_REVIEW_ENTRY, 'export function patchPathsAllowed', 'export function diffIfListingStable', 'export async function currentFingerprint', 'function untracked');
    const root = seedConfiguredGitRoot('b40-l4-318-', {
      'src/app.js': 'export const b40 = 318;\n',
      '.env': 'PLACEHOLDER=1\n',
    });
    const sens = (p) => sensitivePath(p);

    // AUTHORIZED SCOPED MUTATION fixture: a patch that writes a sensitive path — scope validation refuses it
    const sensPatch = 'diff --git a/.env b/.env\nindex 1..2\n--- a/.env\n+++ b/.env\n+SECRET=1\n';
    expect(patchPathsAllowed(sensPatch, sens), 'a patch touching the sensitive path is refused').toBe(false);
    expect(sens('.env'), 'the sensitive path itself is in scope-refusal set').toBe(true);
    // the allowed path passes scope validation
    const okPatch = 'diff --git a/src/app.js b/src/app.js\nindex 1..2\n--- a/src/app.js\n+++ b/src/app.js\n+// b40\n';
    expect(patchPathsAllowed(okPatch, sens)).toBe(true);
    // a mixed patch (one allowed + one sensitive header) is refused whole — no partial admission
    expect(patchPathsAllowed(`${okPatch}${sensPatch}`, sens), 'a mixed patch is refused, never partially admitted').toBe(false);

    // FAILURE INJECTION (authorized scoped fixture): the listing changes between the name-status
    // read and the patch read — the unstable diff is OMITTED, never shipped stale
    const skipped = [];
    expect(diffIfListingStable(okPatch, 'listing-a', 'listing-a', skipped), 'a stable listing passes the diff through').toBe(okPatch);
    expect(skipped).toEqual([]);
    expect(diffIfListingStable(okPatch, 'listing-a', 'listing-b', skipped), 'the injected instability omits the diff').toBe('[diff omitted: worktree changed while bundling]');
    expect(skipped, 'the omission is recorded, not silent').toEqual(['(git diff)']);

    // RECOVERY along the same surfaces: re-stabilize the listing (the injected failure reverted)
    // and the identical diff passes again; the scope refusal for the reverted mutation recovers too
    const skipped2 = [];
    expect(diffIfListingStable(okPatch, 'listing-c', 'listing-c', skipped2), 'recovery: the stabilized listing passes the same diff').toBe(okPatch);
    expect(skipped2).toEqual([]);
    expect(patchPathsAllowed('diff --git a/src/recovered.js b/src/recovered.js\nindex 1..2\n--- a/src/recovered.js\n+++ b/src/recovered.js\n+// b40 recovered\n', sens), 'recovery: scope validation admits the reverted path').toBe(true);

    // SOURCE AVAILABILITY: the fingerprint observes the actual available source — deterministic on
    // unchanged bytes, and it moves when a tracked source file or an untracked source file changes
    const fp0 = await currentFingerprint(root);
    expect(fp0).toMatch(/^[0-9a-f]{64}$/);
    expect(await currentFingerprint(root), 'controlled replay over unchanged bytes is identical').toBe(fp0);
    fs.appendFileSync(path.join(root, 'src/app.js'), '// b40 source availability probe\n');
    const fp1 = await currentFingerprint(root);
    expect(fp1, 'a tracked source change is live-observed, not replayed stale').not.toBe(fp0);
    fs.writeFileSync(path.join(root, 'src/untracked-b40.js'), 'export const u = 318;\n');
    const fp2 = await currentFingerprint(root);
    expect(fp2, 'an untracked source file is also live-observed').not.toBe(fp1);
    expect(await currentFingerprint(root), 'the observed state stays deterministic per source state').toBe(fp2);
    // the stored policy is part of the read-back scope (source availability of the intended settings)
    expect(readSolReviewConfig(root)).toMatchObject({ enabled: true, reviewerModel: 'unic-sol-b40', maxRounds: 4 });
  }, 60_000);

  it(title('411', SENTENCES['411'], 'live observation vs controlled replay on the real fingerprint surface: recomputing over unchanged bytes is an identical replay, a source edit is a live observation that moves the fingerprint, and a material finding (the fingerprint-bound final verdict) resolves ONLY against the actual final source — a stale replay fingerprint reopens the obligation'), { timeout: 60_000 }, async () => {
    identity('411');
    sourceContains(SOL_REVIEW_ENTRY, 'export async function currentFingerprint', 'function diffBase');
    const root = seedConfiguredGitRoot('b40-l4-411-', { 'src/gate.js': 'export const gate = 411;\n' });
    const sid = 's1';

    // CONTROLLED REPLAY: the same bytes re-fingerprint identically (deterministic, no live drift)
    const fpReplay = await currentFingerprint(root);
    expect(await currentFingerprint(root)).toBe(fpReplay);

    // LIVE OBSERVATION: an edit to the actual final source moves the fingerprint
    fs.appendFileSync(path.join(root, 'src/gate.js'), '// b40 live edit\n');
    const fpLive = await currentFingerprint(root);
    expect(fpLive, 'the live observation differs from the replay of the old bytes').not.toBe(fpReplay);
    expect(await currentFingerprint(root), 'the new state replays identically too').toBe(fpLive);

    // the material finding (fingerprint-bound final verdict) resolves against the ACTUAL final source
    const task = { plan: { verdict: 'ĐỒNG Ý', at: iso(T0) }, final: { verdict: 'ĐẠT', fingerprint: fpLive, at: iso(T0) } };
    writeSolStateFile(root, solTaskState(sid, 'T-411', task), sid);
    expect(solObligations(root, sid, 'T-411', { fingerprint: fpLive }).wouldMiss, 'bound to the live fingerprint the finding resolves (nothing missing)').toEqual([]);
    // the STALE replay fingerprint is not the actual final source: the obligation reopens
    expect(solObligations(root, sid, 'T-411', { fingerprint: fpReplay }).wouldMiss, 'a stale replay fingerprint can never resolve the final obligation').toEqual(['sol-review-final-approval']);
    // no fingerprint at all: the distinction is still enforced (missing, not silently resolved)
    expect(solObligations(root, sid, 'T-411').wouldMiss).toEqual(['sol-review-final-approval']);

    // the reported record distinguishes the two modes explicitly (the recorded state carries the
    // binding; the obligation view reports what resolved and what stayed open)
    const st = readSolStateFile(root, sid);
    expect(st.tasks['T-411'].final.fingerprint).toBe(fpLive);
    expect(solObligations(root, sid, 'T-411', { fingerprint: fpLive })).toMatchObject({ active: true, advisoryOnly: true });
  }, 60_000);

  it(title('412', SENTENCES['412'], 'measured comparison for sol and verification packets: a representative workload (120-finding verdict packet + 120-entry counter, 40 runs) is timed against the equivalent minimal workload (1-finding packet + 1-entry counter, 40 runs), every decision is stable across repeats, and the measured numbers are recorded in the plan evidence — the resource effect stays bounded, never super-linear'), { timeout: 120_000 }, async () => {
    identity('412');
    sourceContains(SOL_REVIEW_ENTRY, 'export function validateVerdict', 'export function validateCounter');
    const root = await seedPlanRoot('b40-l4-412-', 'c-412');

    // the representative workload: packet shapes a real review round produces, at real scale
    const repFindings = Array.from({ length: 120 }, (_, i) => finding(i + 1, { status: i % 2 ? 'closed' : 'open' }));
    const repVerdict = { verdict: 'ĐẠT', grounds: Array.from({ length: 40 }, (_, i) => `ground ${i}`), findings: repFindings };
    const repCounter = Array.from({ length: 120 }, (_, i) => ({ id: `R-${i + 1}`, decision: 'ACCEPTED', evidence: `adopted with the fixture change ${i}`, action: 'apply' }));
    const baseVerdict = finalPacket(1);
    const baseCounter = [{ id: 'R-1', decision: 'ACCEPTED', evidence: 'adopted with the fixture change', action: 'apply' }];

    // every decision is stable across repeats (the gates are deterministic under load)
    for (let i = 0; i < 5; i += 1) {
      expect(validateVerdict('final', repVerdict), `representative verdict run ${i}`).toBe(true);
      expect(validateVerdict('final', baseVerdict), `baseline verdict run ${i}`).toBe(true);
      expect(validateCounter(repCounter), `representative counter run ${i}`).toBeNull();
      expect(validateCounter(baseCounter), `baseline counter run ${i}`).toBeNull();
    }

    // the measured comparison: N runs of the representative workload vs the equivalent minimal one
    const RUNS = 40;
    // best of five rounds each: the minimal workload takes microseconds, so one round measures the machine's noise
    const best = (fn) => Array.from({ length: 5 }, () => measureMs(fn)).reduce((a, b) => (b.ms < a.ms ? b : a));
    const tRep = best(() => { for (let i = 0; i < RUNS; i += 1) { validateVerdict('final', repVerdict); validateCounter(repCounter); } });
    const tBase = best(() => { for (let i = 0; i < RUNS; i += 1) { validateVerdict('final', baseVerdict); validateCounter(baseCounter); } });
    expect(tRep.ms, 'the representative workload produced a recorded duration').toBeGreaterThan(0);
    expect(tBase.ms, 'the equivalent minimal workload produced a recorded duration').toBeGreaterThan(0);
    // the resource effect is bounded: 120x the packet size must not approach super-linear cost
    // (a quadratic gate would put this ratio in the tens of thousands)
    const ratio = tRep.ms / tBase.ms;
    expect(ratio, `measured ratio ${ratio.toFixed(2)} stays bounded`).toBeLessThan(200);

    // the comparison is recorded in the existing task record (the recorded evidence artifact)
    const summary = `b40-412 measured sol/verification packet comparison: representative ${tRep.ms}ms vs minimal ${tBase.ms}ms over ${RUNS} runs (ratio ${ratio.toFixed(2)}, bounded < 200); all decisions stable across repeats`;
    expect(await addEvidence({ projectRoot: root, missionId: MID, kind: 'measurement', ref: 'b40-lane4-412', ok: true, summary, candidate: 'c-412' })).toMatchObject({ ok: true });
    const ev = readPlan(root, MID).evidence.at(-1);
    expect(ev).toMatchObject({ kind: 'measurement', ref: 'b40-lane4-412', ok: true, candidate: 'c-412', stale: false });
    expect(ev.summary).toContain(`${tRep.ms}ms`);
    expect(ev.summary).toContain(`${tBase.ms}ms`);
  }, 120_000);

  it(title('413', SENTENCES['413'], 'coverage boundaries made explicit on the real config/policy surfaces: every invalid stored setting falls back to its named default (reviewerModel charset, effort enum, maxRounds, timeoutMs), the policy boundaries report degraded-vs-missing per phase, a foreign/absent task is inactive, and the material finding still resolves only on the fingerprint-matched final source'), { timeout: 60_000 }, async () => {
    identity('413');
    sourceContains(SOL_REVIEW_ENTRY, 'export function readSolReviewConfig', 'export function solObligations');

    // CONFIGURATION boundary: invalid stored values fall back, valid ones are honored — explicit
    const cfgRoot = (solReview) => {
      const r = tmp(`b40-l4-413-${Math.random().toString(36).slice(2, 8)}-`);
      fs.mkdirSync(path.join(r, '.ukit', 'storage'), { recursive: true });
      fs.writeFileSync(path.join(r, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview }));
      return r;
    };
    expect(readSolReviewConfig(cfgRoot({ reviewerModel: 'ok-model.v2', maxRounds: 5, effort: 'medium', timeoutMs: 120000 })))
      .toMatchObject({ reviewerModel: 'ok-model.v2', maxRounds: 5, effort: 'medium', timeoutMs: 120000, enabled: true, repoAccess: false });
    expect(readSolReviewConfig(cfgRoot({ reviewerModel: 'bad model; rm -rf', effort: 'HIGH!', maxRounds: 0, timeoutMs: -5 })))
      .toMatchObject({ reviewerModel: 'unic-sol', effort: 'high', maxRounds: 3, timeoutMs: 600000 }, 'every invalid value falls back to its named default');
    expect(readSolReviewConfig(cfgRoot({ maxRounds: '4', enabled: false })))
      .toMatchObject({ maxRounds: 4, enabled: false }, 'a numeric string maxRounds is honored; the disable switch is honored');
    expect(readSolReviewConfig(tmp('b40-l4-413-empty-'))).toMatchObject({ enabled: true, reviewerModel: 'unic-sol', effort: 'high', maxRounds: 3, repoAccess: false });

    // POLICY boundary per phase: missing vs degraded are distinct and recorded
    const root = tmp('b40-l4-413-state-');
    const sid = 's1';
    writeSolStateFile(root, solTaskState(sid, 'T-413', {}), sid);
    let ob = solObligations(root, sid, 'T-413');
    expect(ob).toMatchObject({ active: true, advisoryOnly: true, missing: [] });
    expect(ob.wouldMiss, 'both phase obligations map to missing when nothing is recorded').toEqual(['sol-review-plan-approval', 'sol-review-final-approval']);
    expect(ob.degraded).toEqual([]);
    // a reviewer-unavailable phase degrades instead of blocking (the actual policy boundary)
    writeSolStateFile(root, solTaskState(sid, 'T-413', { plan: { reviewerUnavailable: { at: iso(T0), reason: 'timeout' } } }), sid);
    ob = solObligations(root, sid, 'T-413');
    expect(ob.degraded).toEqual([{ phase: 'plan', reason: 'timeout' }]);
    expect(ob.wouldMiss).toEqual(['sol-review-final-approval']);

    // COVERAGE boundary: an unknown task and a foreign session are inactive — nothing is fabricated
    expect(solObligations(root, sid, 'T-nope')).toEqual({ active: false, missing: [], waitingOn: null, advisory: [] });
    expect(solObligations(tmp('b40-l4-413-other-'), sid, 'T-413').active).toBe(false);

    // the material finding resolves only against the fingerprint-matched actual final source
    const fp = await currentFingerprint(seedConfiguredGitRoot('b40-l4-413-fp-', { 'src/a.js': 'x\n' }));
    writeSolStateFile(root, solTaskState(sid, 'T-413', {
      plan: { verdict: 'ĐỒNG Ý', at: iso(T0) },
      final: { verdict: 'ĐẠT', fingerprint: fp, at: iso(T0) },
    }), sid);
    expect(solObligations(root, sid, 'T-413', { fingerprint: fp }).wouldMiss).toEqual([]);
    expect(solObligations(root, sid, 'T-413', { fingerprint: 'f'.repeat(64) }).wouldMiss).toEqual(['sol-review-final-approval']);
  }, 60_000);

  it(title('414', SENTENCES['414'], 'the expected observation for sol and verification packets is recorded BEFORE its output is inspected: the evidence record states the exact wouldMiss set and the accept/refuse packet matrix derived from the recorded state alone (event order proven), then the inspected solObligations and gate outputs match the recorded expectation — including after a candidate change'), { timeout: 60_000 }, async () => {
    identity('414');
    sourceContains(SOL_REVIEW_ENTRY, 'export function validateVerdict', 'export function validateCounter', 'export function solObligations');
    sourceContains('template_project/.claude/ukit/runtime/mission/plan.mjs', 'export async function addEvidence');
    const root = await seedPlanRoot('b40-l4-414-', 'c-414-a');
    const sid = 's1';

    // the recorded sol state the expectation is derived from (plan approved, final open)
    writeSolStateFile(root, solTaskState(sid, 'T-414', { plan: { verdict: 'ĐỒNG Ý', at: iso(T0) } }), sid);

    // EXPECTATION FIRST: recorded in the task record BEFORE any inspection of the outputs
    expect(await addEvidence({
      projectRoot: root, missionId: MID, kind: 'expectation', ref: 'b40-lane4-414', ok: true,
      summary: 'expected sol/verification observation: wouldMiss exactly [sol-review-final-approval]; plan packet ĐỒNG Ý accepted; final packet ĐẠT refused on the plan phase; extra packet key refused; counter ACCEPTED accepted; counter REJECTED_WITH_EVIDENCE with short evidence refused',
      candidate: 'c-414-a',
    })).toMatchObject({ ok: true });
    const evSeq = readMissionEventsSeq(root, 'evidence.add');
    const st0 = readPlan(root, MID);
    const recorded = st0.evidence.at(-1);
    expect(recorded).toMatchObject({ kind: 'expectation', ref: 'b40-lane4-414', ok: true, candidate: 'c-414-a', stale: false });

    // THEN inspect: the outputs match the recorded expectation exactly
    const ob = solObligations(root, sid, 'T-414');
    expect(ob.wouldMiss).toEqual(['sol-review-final-approval']);
    expect(validateVerdict('plan', planPacket(1))).toBe(true);
    expect(validateVerdict('plan', finalPacket(1)), 'a final verdict on the plan phase is refused').toBe(false);
    expect(validateVerdict('plan', { ...planPacket(1), note: 'extra' }), 'an extra packet key is refused').toBe(false);
    expect(validateCounter([{ id: 'R-1', decision: 'ACCEPTED', evidence: 'adopted with the fixture change', action: 'apply' }])).toBeNull();
    expect(typeof validateCounter([{ id: 'R-2', decision: 'REJECTED_WITH_EVIDENCE', evidence: 'short' }])).toBe('string');

    // event order: the recorded expectation precedes the candidate change it is re-checked against
    await setCandidate({ projectRoot: root, missionId: MID, id: 'c-414-b' });
    const candSeq = readMissionEventsSeq(root, 'candidate.set');
    expect(evSeq, 'the recorded expectation precedes the inspected change').toBeLessThan(candSeq);
    // the SAME recorded expectation still matches a re-inspection after the change (outputs are
    // candidate-independent), and the expectation record is preserved (stale, not deleted)
    expect(solObligations(root, sid, 'T-414').wouldMiss).toEqual(['sol-review-final-approval']);
    expect(validateVerdict('plan', finalPacket(1))).toBe(false);
    expect(readPlan(root, MID).evidence.at(-1)).toMatchObject({ ref: 'b40-lane4-414', stale: true });
  }, 60_000);

  it(title('415', SENTENCES['415'], 'preserved relevant behavior is part of the sol/verification packet verification: an older reviewer reply without the optional verify key still validates, the state-file roundtrip preserves verdict/fingerprint/findings through an unrelated mutation, obligations keep degraded reasons and advisory findings, and accepted counter decisions re-validate identically'), { timeout: 60_000 }, async () => {
    identity('415');
    sourceContains(SOL_REVIEW_ENTRY, 'export function validateVerdict', 'export function validateCounter', 'export function solObligations');
    const root = tmp('b40-l4-415-');
    const sid = 's1';

    // preserved reviewer-reply shape: the legacy finding (no `verify` key) still validates
    const { verify: _legacyDrop, ...legacyFinding } = finding(1);
    expect('verify' in legacyFinding).toBe(false);
    expect(validateVerdict('final', { verdict: 'CẦN SỬA', grounds: ['not there yet'], findings: [legacyFinding] }), 'the preserved legacy shape stays valid').toBe(true);

    // preserved recorded verdicts: the state-file roundtrip keeps plan/final verdicts and review
    // findings intact through an unrelated mutation (impact on the phase it touched only)
    const fp = await currentFingerprint(seedConfiguredGitRoot('b40-l4-415-fp-', { 'src/p.js': 'x\n' }));
    const task = {
      plan: { verdict: 'ĐỒNG Ý', at: iso(T0) },
      final: { verdict: 'ĐẠT', fingerprint: fp, at: iso(T0) },
      review: { plan: { outcome: 'completed', findings: [reviewFinding(2)] }, final: { outcome: 'completed', findings: [reviewFinding(3, { status: 'CLOSED' })] } },
    };
    writeSolStateFile(root, solTaskState(sid, 'T-415', task), sid);
    expect(solObligations(root, sid, 'T-415', { fingerprint: fp }).wouldMiss).toEqual([]);

    const st = readSolStateFile(root, sid);
    st.tasks['T-415'].note = 'unrelated mutation (authorized scoped fixture)';
    writeSolStateFile(root, st, sid);
    const after = readSolStateFile(root, sid).tasks['T-415'];
    expect(after.plan).toEqual(task.plan, 'the plan verdict is preserved byte-for-byte');
    expect(after.final).toEqual(task.final, 'the fingerprint-bound final verdict is preserved');
    expect(after.review).toEqual(task.review, 'the recorded review findings are preserved');
    expect(after.note).toBe('unrelated mutation (authorized scoped fixture)');
    expect(solObligations(root, sid, 'T-415', { fingerprint: fp }).wouldMiss, 'the preserved verdicts still resolve the obligations').toEqual([]);

    // preserved policy behavior: a degraded phase keeps its reason; advisory findings survive
    writeSolStateFile(root, solTaskState(sid, 'T-415b', {
      plan: { reviewerUnavailable: { at: iso(T0), reason: 'timeout' } },
      review: { plan: { outcome: 'unavailable', findings: [reviewFinding(4)] } },
    }), sid);
    const ob = solObligations(root, sid, 'T-415b');
    expect(ob.degraded).toEqual([{ phase: 'plan', reason: 'timeout' }]);
    expect(ob.advisory).toEqual([expect.objectContaining({ phase: 'plan', id: 'F-4', severity: 'major', status: 'OPEN' })]);

    // preserved counter behavior: an accepted decision re-validates identically (idempotent)
    const entries = [{ id: 'R-1', decision: 'ACCEPTED', evidence: 'adopted with the fixture change', action: 'apply' }];
    expect(validateCounter(entries)).toBeNull();
    expect(validateCounter(entries), 'the same counter validates to the same result').toBeNull();
    expect(validateCounter(entries.map((e) => ({ ...e }))), 'a copied counter validates identically').toBeNull();
  }, 60_000);

  it(title('416', SENTENCES['416'], 'the chosen packet implementation respects concrete project, owner, and operation limits: verdict/counter packets are refused outside their enums, key sets, phases and evidence minimums; the stored project config clamps invalid bounds to named defaults; and the owner limit holds — a Sol verdict never blocks (missing is always empty, advisory only)'), { timeout: 60_000 }, async () => {
    identity('416');
    sourceContains(SOL_REVIEW_ENTRY, 'export function validateVerdict', 'export function validateCounter', 'EVIDENCE_REQUIRED');

    // OPERATION limits on the verdict gate: each refusal names a concrete limit
    const verdictLimits = [
      ['verdict outside the phase enum', () => validateVerdict('plan', { ...planPacket(1), verdict: 'MAYBE' })],
      ['wrong-phase verdict (plan carries a final verdict)', () => validateVerdict('plan', finalPacket(1))],
      ['wrong-phase verdict (final carries a plan verdict)', () => validateVerdict('final', planPacket(1))],
      ['extra key on the packet', () => validateVerdict('plan', { ...planPacket(1), note: 'extra' })],
      ['grounds not a string array', () => validateVerdict('plan', { ...planPacket(1), grounds: ['ok', 5] })],
      ['findings not an array', () => validateVerdict('plan', { ...planPacket(1), findings: 'none' })],
      ['finding missing a required key', () => validateVerdict('plan', { ...planPacket(1), findings: [{ ...finding(9), root_cause: undefined }] })],
      ['finding with an extra key', () => validateVerdict('plan', { ...planPacket(1), findings: [{ ...finding(9), extra: 1 }] })],
      ['finding with a bad severity', () => validateVerdict('plan', { ...planPacket(1), findings: [finding(9, { severity: 'blocker' })] })],
      ['finding with a bad status', () => validateVerdict('plan', { ...planPacket(1), findings: [finding(9, { status: 'fixed' })] })],
      ['finding with a non-boolean blocking', () => validateVerdict('plan', { ...planPacket(1), findings: [finding(9, { blocking: 'yes' })] })],
    ];
    for (const [name, run] of verdictLimits) expect(run(), `operation limit enforced: ${name}`).toBe(false);
    // the full packets still pass (the limits refuse partial packets, never complete ones)
    expect(validateVerdict('plan', planPacket(1))).toBe(true);
    expect(validateVerdict('final', finalPacket(1))).toBe(true);

    // OPERATION limits on the verification counter: concrete evidence minimums and enums
    expect(typeof validateCounter([{ id: 'R-1', decision: 'OUT_OF_SCOPE', evidence: '12345678901234' }]), 'out-of-scope with 14-char evidence refused (15 required)').toBe('string');
    expect(validateCounter([{ id: 'R-1', decision: 'OUT_OF_SCOPE', evidence: '123456789012345' }]), 'out-of-scope with 15-char evidence accepted').toBeNull();
    expect(typeof validateCounter([{ id: 'R-1', decision: 'REJECTED_WITH_EVIDENCE' }]), 'rejection without evidence refused').toBe('string');
    expect(typeof validateCounter([{ id: 'R-1', decision: 'ALREADY_RESOLVED' }]), 'already-resolved without evidence refused').toBe('string');
    expect(typeof validateCounter([{ id: 'R-1', decision: 'SURE_WHATEVER' }]), 'unknown decision refused').toBe('string');
    expect(typeof validateCounter([{ id: 'R-1', decision: 'ACCEPTED' }, { id: 'R-1', decision: 'NEEDS_EVIDENCE' }]), 'duplicate id refused').toBe('string');

    // PROJECT limits on the stored config: invalid bounds fall back to named defaults, valid ones honored
    const cfgRoot = (solReview) => {
      const r = tmp(`b40-l4-416-${Math.random().toString(36).slice(2, 8)}-`);
      fs.mkdirSync(path.join(r, '.ukit', 'storage'), { recursive: true });
      fs.writeFileSync(path.join(r, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview }));
      return r;
    };
    expect(readSolReviewConfig(cfgRoot({ maxRounds: -1, timeoutMs: 0, effort: 'Not-Lower' })))
      .toMatchObject({ maxRounds: 3, timeoutMs: 600000, effort: 'high' });
    expect(readSolReviewConfig(cfgRoot({ maxRounds: 7, timeoutMs: 900000, effort: 'low' })))
      .toMatchObject({ maxRounds: 7, timeoutMs: 900000, effort: 'low' });

    // OWNER limit: Sol is advisory only — a verdict never blocks an edit or completion
    const root = tmp('b40-l4-416-owner-');
    const sid = 's1';
    writeSolStateFile(root, solTaskState(sid, 'T-416', {
      review: { plan: { outcome: 'completed', findings: [reviewFinding(5)] } },
    }), sid);
    const ob = solObligations(root, sid, 'T-416');
    expect(ob.missing, 'missing is ALWAYS empty — Sol never holds work').toEqual([]);
    expect(ob.advisoryOnly).toBe(true);
    expect(ob.advisory.length, 'the still-open finding is reported as advisory, with its evidence').toBeGreaterThan(0);
    expect(ob.advisory[0]).toMatchObject({ phase: 'plan', id: 'F-5', severity: 'major', status: 'OPEN' });
    // the project limit read-back is part of the same owner-facing view
    expect(readSolReviewConfig(root)).toMatchObject({ enabled: true, reviewerModel: 'unic-sol' });
    void pathOf; // imported for the owner-component mapping surface; asserted via sourceContains
  }, 60_000);
});

// Seq of the last event of a kind (event-order proofs on the real journal, read through the
// helper's real journal reader).
function readMissionEventsSeq(root, kind) {
  const evs = readMissionEvents(root).filter((e) => e.kind === kind);
  return evs.at(-1).seq;
}
