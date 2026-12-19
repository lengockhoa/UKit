// @test-size medium — honest resource profile: the verifier cases drive the real bounded
// release verifier and real npm pack child processes per sample (b34 m-measured-* convention —
// real child processes are integration-shaped, never unit)
// Batch-36 lane 6 — the V5-13 verifier rows: the total verifier time and its effect on supported
// callers measured on the REAL scripts/release/verify-release.mjs (release-cycle pass bound by
// the real publish decision record + a live bounded --post-publish run), and the elapsed time /
// subprocess count / package size / memory comparison between the REAL npm pack flows.
import { describe, expect, it } from 'vitest';
import {
  expectGapTie, ledgerRow, packFlowDrive, publishRecord, sentenceOf, sha16,
  verifyPostPublishDrive,
} from './lane6-helpers.mjs';

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-36 lane 6 — V5-13 (total verifier time on the real verifier + measured pack-flow comparison)', () => {
  it('V5-13:202 — "Measure total verifier time and effect on supported callers."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-13', '202');
    expectGapTie('V5-13', '202', 'V5-13:202 gap text names exactly this measured verifier surface');
    const rec = await publishRecord();
    expect(rec.source).toBe('publish-decision-record');
    expect(rec.record.dryRun).toBe(false);
    const v = await verifyPostPublishDrive();
    // The caller at publish time waited the full real release-cycle verify to a passed result —
    // bound by the publish decision record, never re-fabricated here.
    expect(v.releaseCycleEvidence.result).toBe('passed');
    expect(v.releaseCycleEvidence.exitCode).toBe(0);
    expect(v.releaseCycleEvidence.phases).toBe(15);
    expect(v.releaseCycleEvidence.candidate).toBe(rec.record.candidate);
    expect(Date.parse(v.releaseCycleEvidence.finishedAt)).not.toBeNaN();
    // Registry parity measured live (read-only): registry latest === newest publish decision, and
    // the tree version is at or ahead of the published channel (bump-tolerant binding — between
    // releases the tree carries the NEXT candidate; exact equality is the post-publish state).
    expect(v.registryParity.registryVersion).toBe(v.registryParity.recordVersion);
    expect(v.registryParity.atLeast).toBe(true);
    expect(v.registryParity.source).toContain('npm registry');
    expect(v.registryParity.source).toContain('npm registry');
    // The live bounded run is wall-timed; its total time IS the caller's measured wait.
    expect(v.wallMs).toBeGreaterThan(0);
    expect(v.callerWaitMs).toBe(v.wallMs);
    expect(v.exitCode === 0 || v.exitCode === 1).toBe(true);
    if (v.exitCode === 0) {
      expect(v.outcome).toContain('passed');
    } else {
      // The real caller effect at HEAD: a decisive candidate-drift rejection (the post-publish
      // CHANGELOG.md correction moved the worktree past the published tarball bytes).
      expect(v.outcome).toContain('candidate-drift rejection');
      expect(v.output).toContain('Registry parity (post-publish)');
    }
    expect(v.caller).toContain('publish-guard');
  });

  it('V5-13:205 — "Compare elapsed time, subprocess count, package size, and memory where affected."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-13', '205');
    expectGapTie('V5-13', '205', 'V5-13:205 gap text names exactly this measured comparison surface');
    const p = await packFlowDrive();
    // All four affected dimensions measured, each row carrying its per-side operation reference.
    const metrics = p.rows.map((r) => r.metric);
    expect(metrics).toEqual(['elapsedMs', 'subprocessCount', 'packageSizeBytes', 'npmPeakRssBytes']);
    expect(p.rows.every((r) => r.status === 'measured')).toBe(true);
    expect(p.rows.every((r) => r.baseline.operationRef === 'op:pack-flow-baseline')).toBe(true);
    expect(p.rows.every((r) => r.candidate.operationRef === 'op:pack-flow-candidate')).toBe(true);
    // Elapsed time: real medians over repeated samples of both real flows. The measured verdict
    // is whatever the real samples say (npm timing is noisy at ~1 s scale); the direction is
    // asserted consistent with the recorded totals, never a hardcoded direction.
    expect(p.totalsMs.baseline).toBeGreaterThan(0);
    expect(p.totalsMs.candidate).toBeGreaterThan(0);
    expect(['faster', 'equal', 'slower']).toContain(p.verdict);
    expect((p.verdict === 'faster') === (p.totalsMs.candidate < p.totalsMs.baseline)).toBe(true);
    // Subprocess count: real pack + tar listing (2) vs dry-run pack (1).
    expect(p.sides.baseline.subprocessCount).toBe(2);
    expect(p.sides.candidate.subprocessCount).toBe(1);
    // Package size: the identical acceptance — the same packed file list and size on both sides.
    expect(p.sides.baseline.fileCount).toBe(p.sides.candidate.fileCount);
    expect(p.sides.baseline.packageSizeBytes).toBe(p.sides.candidate.packageSizeBytes);
    expect(p.sides.baseline.packageSizeBytes).toBeGreaterThan(0);
    expect(p.sides.baseline.artifactBytes).toBeGreaterThan(0);
    // Memory: the npm-child peak RSS measured per side via /usr/bin/time + the shipped parser.
    expect(p.sides.baseline.npmRss).toBeGreaterThan(0);
    expect(p.sides.candidate.npmRss).toBeGreaterThan(0);
    expect(p.resource.status).toBe('measured');
    // The shipped record composes the gates; the dry-run flow does less duplicate work.
    expect(p.record.complete).toBe(true);
    expect(p.record.gates.elapsedTime.status).toBe('measured');
    expect(p.record.gates.repeatedWork.verdict).toBe('less-duplicate-work');
    expect(p.repeatedWork.rows.some((r) => r.op === 'subprocesses' && r.baseline === 2 && r.candidate === 1)).toBe(true);
  });
});
