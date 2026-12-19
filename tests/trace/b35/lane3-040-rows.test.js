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
  decisionDrive, expectGapTie, ledgerRow, releaseFlowDrive, resumeDrive, schedulingDrive,
  sha16, sentenceOf, solReviewDrive, stopGuardDrive,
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
  it('V5-03:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (decision runtime)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-03', '040');
    expectGapTie('V5-03', '040', 'V5-03:040 gap names the missing decision-drive baseline');
    const { content } = await decisionDrive();
    expectComparableBaseline('V5-03:040', content);
    expect(content.domain).toBe('decision-driven-work');
    // The comparable before/after substance the gap names: first (cold) pass vs repeated pass
    // over the SAME batch, decided identically — a real comparable decision-driven workload.
    expect(content.workload.inputFixture).toContain('40-item');
    expect(content.acceptance.identical).toBe(true);
    expect(content.acceptance.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(content.acceptance.boundary).toContain('deterministic');
    expect(content.contextVolume.decided).toBe(40);
  });

  it('V5-04:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (subagent scheduling)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-04', '040');
    expectGapTie('V5-04', '040', 'V5-04:040 gap names the missing subagent-scheduling baseline');
    const { content } = await schedulingDrive();
    expectComparableBaseline('V5-04:040', content);
    expect(content.domain).toBe('subagent-scheduling');
    // The gap: the 1/4/8 baseline existed only for test-batches workers, not for scheduling
    // time/resource. The drive schedules 4 real child tasks both ways over the same set.
    expect(content.contextVolume.taskFiles).toBe(4);
    expect(content.repeatedWork.baseline.counts.childrenSpawned).toBe(4);
    expect(content.repeatedWork.candidate.counts.childrenSpawned).toBe(4);
    expect(content.repeatedWork.baseline.counts.schedulingRounds).toBe(4);
    expect(content.repeatedWork.candidate.counts.schedulingRounds).toBe(1);
    expect(content.record.gates.repeatedWork.rows.length).toBeGreaterThan(0);
    expect(content.acceptance.identical).toBe(true);
    expect(content.acceptance.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('V5-07:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (sol-review entry path)', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-07', '040');
    expectGapTie('V5-07', '040', 'V5-07:040 gap names the missing sol-review baseline');
    const { content } = await solReviewDrive();
    expectComparableBaseline('V5-07:040', content);
    expect(content.domain).toBe('sol-review-entry-path');
    // Honest boundary disclosure: the preflight over the real Codex CLI is measured; the LLM
    // review round is NOT (probe:false). The repeated-work counts are the real measured CLI
    // invocations (3 per preflight), counted by the drive itself, never hardcoded.
    expect(content.acceptance.boundary).toContain('no LLM review round measured');
    expect(content.repeatedWork.baseline.counts.codexCliInvocations).toBe(3);
    expect(content.repeatedWork.candidate.counts.codexCliInvocations).toBe(3);
    // The preflight outcome is identical on both sides and reaches the real login-status CLI
    // call (3 invocations); a transient auth-status failure under concurrent workers retries
    // once and the retry count is recorded, never hidden.
    expect(['ok', 'unauthenticated', 'codex-cli-missing', 'codex-cli-unsupported', 'gateway-error']).toContain(content.acceptance.outcome.code);
    expect(content.repeatedWork.baseline.counts.preflightRetries).toBe(content.repeatedWork.candidate.counts.preflightRetries);
    expect(content.acceptance.identical).toBe(true);
  });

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

  it('V5-10:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (release closure flow)', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-10', '040');
    expectGapTie('V5-10', '040', 'V5-10:040 gap names the missing closure-verification baseline');
    const flow = await releaseFlowDrive();
    expect(flow.kind).toBe('measured-comparison-record');
    // The gap: no elapsed-time baseline for closure verification. The real release-flow
    // measurement runs over the real release artifacts and records real elapsed baselines.
    expect(flow.record.gates.elapsedTime.status).toBe('measured');
    expect(flow.record.gates.elapsedTime.result.baselineMs).toBeGreaterThan(0);
    expect(flow.record.gates.elapsedTime.result.candidateMs).toBeGreaterThan(0);
    for (const side of ['baseline', 'candidate']) {
      expect(Array.isArray(flow.samplesMs[side]) && flow.samplesMs[side].length > 0, `real child runs on ${side}`).toBe(true);
      for (const ms of flow.samplesMs[side]) expect(ms, `real positive elapsed on ${side}`).toBeGreaterThan(0);
      expect(typeof flow.sides[side], `the ${side} flow shape is recorded`).toBe('string');
    }
    expect(flow.record.complete).toBe(true);
    expect(flow.workload.inputFixture).toContain('release artifacts');
  });

  it('V5-11:040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim." (resource + repeated-work gates now exist)', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-11', '040');
    expectGapTie('V5-11', '040', 'V5-11:040 gap names the missing resource/repeated-work comparable-baseline gates');
    const flow = await releaseFlowDrive();
    // The gap: only elapsed time had a claim gate; a resource-usage claim and a repeated-work
    // claim had no comparable-baseline gate in scripts/bench/speed-compare.mjs. The shipped
    // comparator now gates BOTH over comparable baselines — driven here through the real
    // release-flow record built by those exact gates.
    const gates = flow.record.gates;
    expect(gates.resourceUsage.status).toBe('measured');
    expect(gates.resourceUsage.gate).toBe('resource-usage');
    for (const m of gates.resourceUsage.metrics) {
      expect(m.baseline, `real baseline for ${m.metric}`).toBeGreaterThan(0);
      expect(m.candidate, `real candidate for ${m.metric}`).toBeGreaterThan(0);
    }
    expect(gates.resourceUsage.metrics.map((m) => m.metric)).toEqual(expect.arrayContaining(['peakRssBytes', 'cpuUserMs']));
    expect(gates.repeatedWork.status).toBe('measured');
    expect(gates.repeatedWork.gate).toBe('repeated-work');
    expect(gates.repeatedWork.totals.baseline).toBeGreaterThan(0);
    expect(gates.repeatedWork.totals.candidate).toBeGreaterThan(0);
    expect(gates.repeatedWork.verdict).toBeTruthy();
    expect(flow.repeatedWork.baseline.counts.reads).toBeGreaterThan(0);
    expect(flow.repeatedWork.candidate.counts.reads).toBeGreaterThan(0);
    expect(flow.record.complete).toBe(true);
  });
});
