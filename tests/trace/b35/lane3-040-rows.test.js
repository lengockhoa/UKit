// @test-size medium — honest resource profile: every 040 case drives the real comparator through
// lane3-helpers, which spawns one child process per sample side (b34 m-measured-* convention —
// real child processes are integration-shaped, never unit)
// Batch-35 lane 3 — the 040 family (comparable-baseline capture) driving tests, one literal
// it() per row. Every case: the row's master-sentence identity (sha256 16-hex prefix === the
// ledger textSha), the flip-safe gap tie over the row's own ledger text, and the REAL domain
// drive through the shipped comparator gates (tests/trace/b35/lane3-helpers.mjs). All numbers
// come from the real runs; structural assertions only, never invented values.
import { describe, expect, it } from 'vitest';
import {
  expectGapTie, ledgerRow, resumeDrive, sha16, sentenceOf, stopGuardDrive,
} from './lane3-helpers.mjs';

// One assertion block over the 040 sentence's clauses, driven by the given real record.
const expectComparableBaseline = (label, content) => {
  expect(content.kind, `${label}: a measured-comparison-record artifact is captured`).toBe('measured-comparison-record');
  expect(content.workload, `${label}: a comparable workload is named for both sides`).toBeTruthy();
  expect(content.record.complete, `${label}: the comparison record is complete`).toBe(true);
  const gates = content.record.gates;
  expect(gates.elapsedTime.status, `${label}: elapsed time is captured`).toBe('measured');
  expect(gates.resourceUsage.status, `${label}: resource usage is captured`).toBe('measured');
  expect(gates.repeatedWork.status, `${label}: repeated work is captured`).toBe('measured');
  for (const side of ['baseline', 'candidate']) {
    expect(Array.isArray(content.samplesMs[side]) && content.samplesMs[side].length > 0, `${label}: real elapsed samples on ${side}`).toBe(true);
    for (const ms of content.samplesMs[side]) expect(ms, `${label}: ${side} sample is a real positive number`).toBeGreaterThan(0);
    expect(content.resource[side].peakRssBytes, `${label}: real peak RSS on ${side}`).toBeGreaterThan(0);
    expect(content.resource[side].cpuUserMs, `${label}: real user CPU time on ${side}`).toBeGreaterThanOrEqual(0);
    expect(content.repeatedWork[side].counts, `${label}: repeated-work counts on ${side}`).toBeTruthy();
  }
};

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `V5-${ws.replace('V5-', '')}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-35 lane 3 — 040 family (comparable baseline capture)', () => {
  it('V5-08:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (resume recovery)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-08', '040');
    expectGapTie('V5-08', '040', 'V5-08:040 gap names the missing resume baseline');
    const { content, drive } = await resumeDrive();
    expectComparableBaseline('V5-08:040', content);
    expect(content.domain).toBe('resume-recovery');
    // The gap: no baseline of resume time/resource/repeated work. The drive resumes the same
    // real mission plan cold vs repeated with the identical next step as observable acceptance.
    expect(content.contextVolume.planStateBytes).toBeGreaterThan(0);
    expect(content.contextVolume.missionId).toMatch(/^M-/);
    expect(content.repeatedWork.baseline.counts.planReads).toBe(1);
    expect(content.repeatedWork.candidate.counts.planReads).toBe(1);
    expect(JSON.parse(content.acceptance.step).kind).toBe('reconcile-mutation');
    expect(content.acceptance.identical).toBe(true);
    expect(drive.fixtureRootInTemp).toBe(true);
  });

  it('V5-09:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (STOP-guard handling)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-09', '040');
    expectGapTie('V5-09', '040', 'V5-09:040 gap names the missing STOP-guard baseline');
    const { content, drive } = await stopGuardDrive();
    expectComparableBaseline('V5-09:040', content);
    expect(content.domain).toBe('stop-guard-handling');
    // The gap: no comparable baseline measurement of elapsed time/resource/repeated work for
    // STOP handling. The drive decides a real event over a real seeded route-state marker.
    expect(content.acceptance.decision).toBe('deny');
    expect(content.acceptance.identical).toBe(true);
    expect(content.repeatedWork.baseline.counts.guardEvaluations).toBe(1);
    expect(content.repeatedWork.candidate.counts.guardEvaluations).toBe(1);
    expect(drive.routeStateMarker).toContain('real seeded route-state STOP marker');
  });

});
