// @test-size small
// b29 lane D3 (review-policy rows): the deterministic review policy keeps legitimate configured
// settings effective along the independent review of the exact requirement (evaluateReviewPolicy —
// fixLoopThreshold, round cap, claimed-criterion signal, exact criteria identity) while the
// ownership protections hold (claimed-verification still fires under lenient settings, escalate
// bypasses the cap); stored policy copies (the reviewRounds counter + lastReviewPolicy stamped in
// the real .claude/ukit/skill-router-state.json) are rechecked against the CURRENT policy behavior
// each stop instead of being reused; and the review-verdict family is only available at its
// configured decisionPlane stage — 'off' never asks the model, the deterministic verdict answers.
// The verdict request layer is a fake requestBatchImpl (the real one is the external gateway).
// 3 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkRoot } from './_d3-helpers.js';
import { evaluateReviewPolicy } from '../../../template_project/.claude/ukit/index/review-policy.mjs';
import { evaluateStopReviewPolicy } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { runReviewVerdict } from '../../../template_project/.claude/ukit/index/review-verdict.mjs';

let root;
beforeEach(() => { root = mkRoot('ukit-b29d3-rp-'); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const crit = (name, status) => ({ name, status });
const stateFile = () => path.join(root, '.claude', 'ukit', 'skill-router-state.json');
const writeState = (routeSummary) => {
  fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
  fs.writeFileSync(stateFile(), JSON.stringify({ routeSummary }, null, 2));
};
const persisted = () => JSON.parse(fs.readFileSync(stateFile(), 'utf8')).routeSummary;

describe('b29 D3: review policy settings, stored-copy recheck, configured verdict availability', () => {
  it('[V5-01:211] configured review-policy settings stay effective along the independent review of the exact requirement: custom fix-loop threshold and round cap steer the action while claimed-criterion detection and the escalate bypass keep ownership protections intact', async () => {
    // the configured fix-loop threshold: two same-fingerprint fix rounds escalate at the default…
    const def = evaluateReviewPolicy({ doneCriteria: [crit('c1', 'missing')], fixLoopCount: 2, round: 0 });
    expect(def).toMatchObject({ action: 'escalate', signalsHit: ['fix-loop-same-fingerprint'] });
    // …but stay under a custom threshold of 3 — only the targeted evidence check fires.
    const custom = evaluateReviewPolicy({ doneCriteria: [crit('c1', 'missing')], fixLoopCount: 2, fixLoopThreshold: 3, round: 0 });
    expect(custom).toMatchObject({ action: 'run-targeted-check', signalsHit: [] });
    // the configured round cap: at round 2 the default cap reports the honest 'inconclusive'…
    const capDef = evaluateReviewPolicy({ doneCriteria: [crit('c1', 'missing')], round: 2 });
    expect(capDef).toMatchObject({ action: 'inconclusive' });
    expect(capDef.rationale).toContain('review round cap reached (round=2 ≥ cap=2)');
    // …while a custom cap of 3 lets the round-2 recheck still run.
    expect(evaluateReviewPolicy({ doneCriteria: [crit('c1', 'missing')], round: 2, cap: 3 }))
      .toMatchObject({ action: 'run-targeted-check' });
    // ownership protection: a claimed criterion IS the verification signal even under lenient custom
    // settings — the check demands verbatim captured output, never a claim.
    const claimed = evaluateReviewPolicy({
      doneCriteria: [crit('c1', 'claimed'), crit('c2', 'verified')], fixLoopThreshold: 9, cap: 9,
    });
    expect(claimed.signalsHit).toContain('claimed-verification');
    expect(claimed).toMatchObject({ action: 'run-targeted-check' });
    expect(claimed.namedCheck).toContain('re-run the claimed verification');
    // and the fix-loop escalation bypasses even a tiny custom cap — never masked as 'inconclusive'.
    expect(evaluateReviewPolicy({ doneCriteria: [crit('c1', 'missing')], fixLoopCount: 2, round: 5, cap: 1 }))
      .toMatchObject({ action: 'escalate' });
    // the exact requirement and candidate: the decision carries exactly the criteria it was given.
    expect(claimed.verified).toEqual(['c2']);
    expect(claimed.notVerified).toEqual(['c1']);
    expect(claimed.missingEvidence).toEqual(['c1']);
  });

  it('[V5-07:178] stored policy copies are rechecked against the current review policy each stop: the stamped round counter drives the same stored inputs to inconclusive at the cap, a policy change (criteria now verified) flips it to finish, and the verdict family only runs at its configured stage', async () => {
    writeState({
      executionContract: { completionEvidence: ['vitest-pass tests/trace'] },
      verificationRecipe: { evidenceRequired: ['lint-clean'] },
      suspicionSignals: {}, historySignals: {},
    });
    // first stop: the gate did not release the stop, so the stored criteria read 'missing' — one
    // targeted check is demanded and the policy stamps its round counter for the NEXT stop.
    const d1 = await evaluateStopReviewPolicy({ projectRoot: root, completionKind: null });
    expect(d1).toMatchObject({ action: 'run-targeted-check' });
    expect(d1.missingEvidence).toEqual(['vitest-pass tests/trace', 'lint-clean']);
    expect(persisted().reviewRounds).toBe(1);
    expect(persisted().lastReviewPolicy).toMatchObject({ action: 'run-targeted-check' });
    // second stop rechecks the SAME stored copy — round 2 is still inside the cap.
    await evaluateStopReviewPolicy({ projectRoot: root, completionKind: null });
    expect(persisted().reviewRounds).toBe(2);
    // the third stop rechecks the stored counter (2 ≥ cap 2): the honest 'inconclusive' report
    // instead of looping — the stored data changed the outcome, the copy was not reused.
    const d3 = await evaluateStopReviewPolicy({ projectRoot: root, completionKind: null });
    expect(d3).toMatchObject({ action: 'inconclusive' });
    expect(d3.rationale).toContain('review round cap reached');
    expect(persisted().lastReviewPolicy.action).toBe('inconclusive');
    // review-policy change: the criteria now verify (gate released the stop) — the SAME stored
    // criteria are rechecked against the current policy and it flips to 'finish'.
    const d4 = await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'complete' });
    expect(d4).toMatchObject({ action: 'finish', verified: ['vitest-pass tests/trace', 'lint-clean'] });
    expect(persisted().lastReviewPolicy.action).toBe('finish');
    // configured verdict-family availability: with no decisionPlane config the review verdict stage
    // is 'off' — the model is never asked and the deterministic verdict answers the exact findings.
    const findings = [{ id: 'f1', severity: 'important', location: 'src/a.js:1', claim: 'unclosed handle' }];
    let asked = 0;
    const reqImpl = async (batch) => {
      asked += 1;
      expect(batch.boundary).toBe('review-verdict');
      expect(batch.statePacket.findings.map((f) => f.id)).toEqual(['f1']);
      return { status: 'accepted', answers: [
        { decisionKey: 'review.verdict.v1', value: 'APPROVED', validationStatus: 'valid' },
        { decisionKey: 'review.finding-bucket.v1#f1', value: 'Noted', validationStatus: 'valid' },
      ] };
    };
    const off = await runReviewVerdict({ findings, mode: 'solo', config: {}, requestBatchImpl: reqImpl });
    expect(off).toMatchObject({
      stage: 'off', outcomeClass: 'skipped', fallbackCode: 'stage-off',
      verdict: 'APPROVED-WITH-MINOR', verdictSource: 'deterministic',
    });
    expect(asked).toBe(0);
    // the family is configured available (stage 'default'): the batch goes out and the model verdict
    // is folded — for the SAME candidate (same batch id, derived from the same finding set). The
    // ownership clamp holds: a model APPROVED weaker than the deterministic floor over the full
    // finding set (an important finding) is raised back, never shipped as-is.
    const on = await runReviewVerdict({ findings, mode: 'solo', config: { decisionPlane: { enabled: true, families: { review: { stage: 'default' } } } }, requestBatchImpl: reqImpl });
    expect(on).toMatchObject({ stage: 'default', outcomeClass: 'accepted', verdict: 'APPROVED-WITH-MINOR', verdictSource: 'deterministic', fallbackCode: 'safety-floor' });
    expect(on.batchId).toBe(off.batchId);
    expect(asked).toBe(1);
    // and when the model verdict is not weaker than the floor, it is used as-is.
    const clean = await runReviewVerdict({
      findings: [{ id: 'c1', severity: 'minor', location: 'src/b.js:2', claim: 'nit' }], mode: 'solo',
      config: { decisionPlane: { enabled: true, families: { review: { stage: 'default' } } } },
      requestBatchImpl: async () => ({ status: 'accepted', answers: [
        { decisionKey: 'review.verdict.v1', value: 'APPROVED', validationStatus: 'valid' },
        { decisionKey: 'review.finding-bucket.v1#c1', value: 'Noted', validationStatus: 'valid' },
      ] }),
    });
    expect(clean).toMatchObject({ stage: 'default', verdict: 'APPROVED', verdictSource: 'model', fallbackCode: null });
    expect(asked).toBe(1);
  });

  it('[V5-07:239] stored copies are rechecked against the current final candidate evidence and the observed review cost: released evidence verifies the criteria, withdrawn evidence re-demands the check, recorded fix loops escalate and spent review rounds cap the loop', async () => {
    // final candidate evidence: the gate released the stop — the stored criteria verify, 'finish'.
    writeState({
      executionContract: { completionEvidence: ['release-gate'] },
      verificationRecipe: { evidenceRequired: [] }, historySignals: {},
    });
    expect((await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'complete' })))
      .toMatchObject({ action: 'finish', verified: ['release-gate'] });
    // the same stored criteria are rechecked when the evidence no longer holds: the finished copy is
    // NOT reused — the targeted check is demanded again with the exact missing evidence named.
    const re = await evaluateStopReviewPolicy({ projectRoot: root, completionKind: null });
    expect(re).toMatchObject({ action: 'run-targeted-check', missingEvidence: ['release-gate'] });
    // observed review cost — fix loops: two recorded same-fingerprint attempts escalate even though
    // the criteria verify (the escalation bypasses the round cap).
    writeState({
      executionContract: { completionEvidence: [] },
      verificationRecipe: { evidenceRequired: ['e1'] }, historySignals: { fixLoopCount: 2 },
    });
    const loop = await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'complete' });
    expect(loop).toMatchObject({ action: 'escalate', signalsHit: ['fix-loop-same-fingerprint'] });
    // observed review cost — rounds already spent: a stored counter of 2 caps the same missing
    // evidence at 'inconclusive' instead of a third check round.
    writeState({
      executionContract: { completionEvidence: [] },
      verificationRecipe: { evidenceRequired: ['e1'] }, historySignals: {}, reviewRounds: 2,
    });
    const capped = await evaluateStopReviewPolicy({ projectRoot: root, completionKind: null });
    expect(capped).toMatchObject({ action: 'inconclusive' });
    expect(capped.rationale).toContain('round=2 ≥ cap=2');
  });
});
