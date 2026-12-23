// @test-size large
// V5-14: is the decision path of the INSTALLED package fast enough as it is? The recorded measurement
// (docs/release/evidence/v5-b48-l7-decision-cost.json, scripts/e2e/v5-decision-cost-installed.mjs, 30 rounds, history of 300
// events, replay gateway) is checked against a short new run of the same drive. Equal answers and counts are asserted on both;
// times are reported from the record and never asserted as a winner of this run. Plan: 4 cases, one install, removed afterwards.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { driveDecisionCost } from '../../../scripts/e2e/v5-decision-cost-installed.mjs';
import { openRecommend } from '../../../scripts/e2e/v5-recommend-installed.mjs';

const rec = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-decision-cost.json'), 'utf8'));
let work; let h; let run; const runs = () => [['record', rec.cases], ['this package', run.cases]];
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-l7-cost-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = await openRecommend({ spec: path.join(work, meta.filename), work }); run = await driveDecisionCost(h, { rounds: 2, history: 80 });
}, 900_000);
afterAll(async () => { h?.close(); for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10 }); });

describe('installed decision path: measured primitives', () => {
  it('V5-14:018 the stored decision gives the same result as asking the model again, without the model call', () => {
    for (const [id, c] of runs()) {
      expect(c.answer.answers.stored, id).toEqual([{ intent: 'mutation', applied: true, reason: null }]); expect(c.answer.answers.modelAgain, id).toEqual(c.answer.answers.stored);
      expect(c.answer.modelCalls, id).toBe(c.answer.time.modelAgain.n); // every call belongs to the other arm
    }
    // recorded on one host, interleaved: the slowest stored read is still below the fastest model round trip
    expect(rec.cases.answer.time.stored.n).toBe(12); expect(rec.cases.answer.time.stored.maxMs).toBeLessThan(rec.cases.answer.time.modelAgain.minMs);
  });
  it('V5-14:094 the config file is read directly: a copy kept by time and size is faster and gives a wrong default', () => {
    for (const [id, c] of runs()) {
      const { direct, kept } = Object.fromEntries(['direct', 'kept'].map((k) => [k, Object.fromEntries(Object.entries(c.source.answers).map(([e, a]) => [e, a[k].value]))]));
      expect(direct, id).toEqual({ none: null, saved: 'mutation', changed: 'investigation', 'same-size-same-time': 'mutation' });
      expect(kept, id).toEqual({ ...direct, 'same-size-same-time': 'delivery' }); // not equal in behavior, so its speed does not count
    }
    expect(rec.cases.source.time.direct.n).toBe(300); expect(rec.cases.source.time.direct.medianMs).toBeLessThan(1);
  });
  it('V5-14:155 valid, stale and out-of-scope grants get the same answer from the kept fold and from replaying the events', () => {
    const want = { 'no-grant': [false, false, false], valid: [true, false, false], 'stale-candidate': [false, false, false], 'candidate-restored': [true, false, false] }; // 1.0.1 · 1.0.2 · 1.0.1 on next
    for (const [id, c] of runs()) for (const [state, l] of Object.entries(want)) {
      const d = l.map((x) => (x ? 'eligible' : 'not-eligible')); const s = c.grant.states[state];
      expect([s.first, s.answers.fold, s.answers.replay], `${id} ${state}`).toEqual([d, [d], [d]]);
    }
    for (const s of Object.values(rec.cases.grant.states)) { expect([s.time.fold.n, s.time.replay.n]).toEqual([30, 30]); expect(s.time.fold.medianMs).toBeLessThan(s.time.replay.minMs); }
  });
  it('V5-14:132 reading the plan is a small part of the real publish check, and a kept decision would miss a new candidate', () => {
    for (const [id, c] of runs()) {
      expect(c.workflow.guardExits, id).toEqual([0]); // the check really authorized the publish while it was timed
      expect(c.workflow.afterCandidateChange, id).toEqual({ keptDecision: 'eligible', now: 'not-eligible', guardExit: 1 });
    }
    expect(rec.cases.workflow.sharePercent).toBeLessThan(5);
    expect(rec.cases.workflow.sharePercent).toBeCloseTo(100 * rec.cases.workflow.planRead.medianMs / rec.cases.workflow.guard.medianMs, 1);
  });
});
