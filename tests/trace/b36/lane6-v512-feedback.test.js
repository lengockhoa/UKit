// @test-size medium — honest resource profile: the feedback cases drive real node child
// @test-serial
// processes per sample (b34 m-measured-* convention — real child processes are
// integration-shaped, never unit)
// Batch-36 lane 6 — the V5-12 developer-feedback rows, cured by the REAL
// template_project/.claude/ukit/index/post-edit-verify.mjs gate over a real edit in a real
// fixture project: baseline = full re-verification sweep (the gate over EVERY check unit),
// candidate = scoped verification (the gate over the edited unit only), 3 real samples per
// side, plus explicit cold/warm observations and a broader-verification change through the
// same real gate.
import { describe, expect, it } from 'vitest';
import {
  expectGapTie, feedbackDrive, ledgerRow, sentenceOf, sha16,
} from './lane6-helpers.mjs';

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-36 lane 6 — V5-12 (measured developer feedback loop through the real post-edit-verify gate)', () => {
  it('V5-12:321 — "Prove faster correct feedback with full applicable final gates at the actual support level claimed by this workstream."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '321');
    expectGapTie('V5-12', '321', 'V5-12:321 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // Faster: the shipped comparator measured it over real samples.
    expect(fb.kind).toBe('measured-comparison-record');
    expect(fb.verdict).toBe('faster');
    expect(fb.record.complete).toBe(true);
    expect(fb.totalsMs.candidate).toBeLessThan(fb.totalsMs.baseline);
    // Correct: every gate on both sides reached the exact real status 'ok'.
    expect(fb.sides.baseline.statuses.length).toBeGreaterThan(0);
    expect(fb.sides.baseline.statuses.every((s) => s === 'ok')).toBe(true);
    expect(fb.sides.candidate.statuses.every((s) => s === 'ok')).toBe(true);
    // Full applicable final gates: every edit's delta matches the real written file state.
    expect(fb.correctness.deltasMatched).toBe(true);
    expect(fb.correctness.afterHashes.every((h) => h.changedLines === 1 && h.hunkCount === 1)).toBe(true);
  });

  it('V5-12:322 — "Compare a representative edit followed by the normal relevant check."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '322');
    expectGapTie('V5-12', '322', 'V5-12:322 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // The workload IS a representative edit + the normal relevant check (the shipped gate).
    expect(fb.workload.command).toContain('representative edit');
    expect(fb.workload.command).toContain('post-edit-verify.mjs');
    expect(fb.workload.command).toContain('Safe Patch gate');
    expect(fb.workload.testScope).toContain('post-edit-verify.mjs');
    // The normal relevant check ran for real: the scoped side edited 1 unit and ran 1 gate.
    expect(fb.sides.candidate.counts.filesEdited).toBe(1);
    expect(fb.sides.candidate.counts.gatesRun).toBe(1);
    expect(fb.sides.candidate.selection.authority).toBe('conservative-fallback');
    expect(fb.sides.candidate.selection.ok).toBe(false);
    expect(fb.sides.candidate.selection.reason).toBe('index-unavailable');
    // The baseline sweep is the full re-verification sweep over the whole applicable check set.
    expect(fb.sides.baseline.counts.filesEdited).toBe(fb.drive.units);
    expect(fb.sides.baseline.counts.gatesRun).toBe(fb.drive.units);
  });

  it('V5-12:323 — "Use both justified cold and warm observations when material."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '323');
    expectGapTie('V5-12', '323', 'V5-12:323 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // Both observations are recorded with their real values and compared by the shipped row.
    expect(fb.coldWarm.row.status).toBe('measured');
    expect(fb.coldWarm.row.metric).toBe('editCheckFeedbackMs');
    expect(fb.coldWarm.row.baseline.operationRef).toBe('op:feedback-cold-first-touch');
    expect(fb.coldWarm.row.candidate.operationRef).toBe('op:feedback-warm-repeat');
    // Cold first touch costs more than the warm repeat in the same fixture.
    expect(fb.coldWarm.row.baseline.value).toBeGreaterThan(fb.coldWarm.row.candidate.value);
    // The capacity change between the two observations IS a cache-state change.
    expect(fb.coldWarm.capacity.changed).toBe(true);
    expect(fb.coldWarm.capacity.changes.some((c) => c.what === 'cache-state')).toBe(true);
    // And the shipped fairness gate refuses a mixed-cache comparison.
    expect(fb.coldWarm.mixedFair.fair).toBe(false);
    expect(fb.coldWarm.mixedFair.reasons.join(' ')).toContain('cache state');
  });

  it('V5-12:324 — "Record scope selected and unexpected reruns."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '324');
    expectGapTie('V5-12', '324', 'V5-12:324 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // Scope selected: per-side numeric counts (units in project, files edited, gates run,
    // skipped reruns, selected tests) recorded from the real children.
    for (const side of ['baseline', 'candidate']) {
      const counts = fb.sides[side].counts;
      expect(counts.unitsInProject).toBe(fb.drive.units + 3);
      expect(Number.isFinite(counts.filesEdited) && Number.isFinite(counts.gatesRun)).toBe(true);
      expect(Number.isFinite(counts.skippedReruns) && Number.isFinite(counts.selectionTests)).toBe(true);
    }
    // Unexpected reruns: zero on both sides — the repeated-work gate measured it.
    expect(fb.repeatedWork.baseline.counts.skippedReruns).toBe(0);
    expect(fb.repeatedWork.candidate.counts.skippedReruns).toBe(0);
    expect(fb.record.gates.repeatedWork.status).toBe('measured');
    expect(fb.record.gates.repeatedWork.totals.candidate).toBeLessThanOrEqual(fb.record.gates.repeatedWork.totals.baseline);
    expect(fb.record.gates.repeatedWork.verdict).toBe('less-duplicate-work');
  });

  it('V5-12:325 — "Measure end-to-end developer feedback separately from isolated tool speed."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '325');
    expectGapTie('V5-12', '325', 'V5-12:325 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // End-to-end feedback (edit + check) recorded separately from its two phases.
    for (const side of ['baseline', 'candidate']) {
      expect(fb.e2e[side].e2eMs).toBeGreaterThan(0);
      expect(fb.e2e[side].editMs).toBeGreaterThan(0);
      expect(fb.e2e[side].checkMs).toBeGreaterThan(0);
      expect(Math.abs(fb.e2e[side].e2eMs - (fb.e2e[side].editMs + fb.e2e[side].checkMs))).toBeLessThan(1);
    }
    // The elapsed-time gate measured the end-to-end totals; the resource gate measured the
    // isolated driver children separately.
    expect(fb.record.gates.elapsedTime.status).toBe('measured');
    expect(fb.record.gates.resourceUsage.status).toBe('measured');
    expect(fb.record.gates.elapsedTime.result.baselineMs).toBeGreaterThan(0);
    expect(fb.record.gates.elapsedTime.result.candidateMs).toBeGreaterThan(0);
    expect(fb.resource.baseline.peakRssBytes).toBeGreaterThan(0);
    expect(fb.resource.candidate.peakRssBytes).toBeGreaterThan(0);
  });

  it('V5-12:326 — "Exercise a change requiring broader verification."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '326');
    expectGapTie('V5-12', '326', 'V5-12:326 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // The broader change really pulled in more units and ran a gate over each.
    expect(fb.broader.editedCount).toBe(3);
    expect(fb.broader.gatesRun).toBe(3);
    expect(fb.broader.statuses.every((s) => s === 'ok')).toBe(true);
    expect(fb.broader.e2eMs).toBeGreaterThan(0);
    // And the broader sweep is honestly the widest scope recorded in this lane.
    expect(fb.broader.gatesRun).toBeGreaterThan(fb.sides.candidate.counts.gatesRun);
  });

  it('V5-12:329 — "Retain command, evidence owner, and exact resulting status for normal source edit and scoped verification in the existing task record."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '329');
    expectGapTie('V5-12', '329', 'V5-12:329 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // The task record carries the real command, the evidence owner (this driving test over the
    // real shipped gate) and the exact resulting status.
    expect(fb.taskRecord.command).toContain('verifyPostEdit');
    expect(fb.taskRecord.evidenceOwner).toContain('tests/trace/b36/lane6-v512-feedback.test.js');
    expect(fb.taskRecord.evidenceOwner).toContain('template_project/.claude/ukit/index/post-edit-verify.mjs');
    expect(fb.taskRecord.status).toBe('ok');
  });

  it('V5-12:331 — "Capture faster correct feedback with full applicable final gates with a direct reference to the actual observed operation."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-12', '331');
    expectGapTie('V5-12', '331', 'V5-12:331 gap names the measured developer feedback comparison the drive records');
    const fb = await feedbackDrive();
    // Direct reference to the actual observed operation: the comparator result names the
    // per-side operation refs measured by the children.
    const result = fb.record.gates.elapsedTime.result;
    expect(result.verdict).toBe('faster');
    expect(result.baselineRef).toBe('op:feedback-baseline');
    expect(result.candidateRef).toBe('op:feedback-candidate');
    expect(Number.isFinite(result.deltaPct)).toBe(true);
    expect(result.candidateMs).toBeLessThan(result.baselineMs);
    // The repeated-work rows name the exact per-operation counts behind the verdict.
    expect(fb.record.gates.repeatedWork.rows.map((r) => r.op)).toEqual(
      expect.arrayContaining(['filesEdited', 'gatesRun']),
    );
  });
});
