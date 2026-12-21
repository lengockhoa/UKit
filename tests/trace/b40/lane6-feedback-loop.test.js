// @test-size medium
// V5-12 lane 6 — measured comparisons, theme: developer feedback loops (rows 002/121/161/184/338/339/340).
// Measure class: every case runs the REAL Safe Patch post-edit check through its real hook CLI
// boundary (cold/warm wall clocks), the real delegation child drive, the real `ukit feedback`
// command, and the real slot coordinator — one memoized real drive shared by the rows.
import { afterAll, describe, it } from 'vitest';
import {
  SENTENCES, expectGapTie, expectRowIdentity, feedbackLoopDrive, teardownLane6Drives, title, writeArtifact,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

describe('V5-12 lane 6 — developer feedback loops (measured)', () => {
  it(title('121', SENTENCES['121'], 'driven: the real edit -> relevant-check baseline with expected effect observed'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:121';
    expectRowIdentity('121', title('121', SENTENCES['121'], 'driven: the real edit -> relevant-check baseline with expected effect observed'), label);
    expectGapTie('121', label);
    const d = await feedbackLoopDrive();
    const b = d.baseline;
    if (!(b.currentImplementation.name.includes('post-edit-verify.mjs'))) throw new Error(`121: the baseline must name the real current implementation (${b.currentImplementation.name})`);
    if (!(b.currentImplementation.coldMedianMs > 0 && b.currentImplementation.warmMedianMs > 0)) throw new Error(`121: the baseline medians must be real measured numbers (${b.currentImplementation.coldMedianMs} / ${b.currentImplementation.warmMedianMs})`);
    if (!(b.currentImplementation.coldSamplesMs.length === 2 && b.currentImplementation.warmSamplesMs.length === 2)) throw new Error('121: both phases must carry their real samples');
    if (!(b.expectedEffect.normalEditStatus === 'ok' && b.expectedEffect.deltaReported === true && b.expectedEffect.verifiedOutcomeRecorded === true && b.expectedEffect.overBudgetEditBlocked === true)) throw new Error(`121: the expected effect must be observed on the real drive (${JSON.stringify(b.expectedEffect)})`);
    const artifact = writeArtifact('lane6-feedback-loop.json', d);
    if (!artifact.endsWith('lane6-feedback-loop.json')) throw new Error('121: the measured record must land in the lane artifact file');
  });

  it(title('002', SENTENCES['002'], 'driven: delegation-to-verified-outcome wall clock measured on the real delegate child'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:002';
    expectRowIdentity('002', title('002', SENTENCES['002'], 'driven: delegation-to-verified-outcome wall clock measured on the real delegate child'), label);
    expectGapTie('002', label);
    const d = await feedbackLoopDrive();
    const g = d.delegation;
    if (!(g.samplesMs.length === 2 && g.medianMs > 0 && g.medianMs < 120_000)) throw new Error(`002: the delegation-to-verified wall clock must be measured with sane bounds (${g.medianMs} ms over ${g.samplesMs.length} samples)`);
    if (!(g.last.clockAgree === true)) throw new Error(`002: the child event-derived verified time must agree with the independent parent wall clock (${JSON.stringify(g.last.clock)})`);
    if (!(g.last.postEditRows === 1)) throw new Error(`002: the verified outcome must be the recorded post-edit evidence row (${g.last.postEditRows})`);
    if (!g.last.operationRef.startsWith('op:b40-delegate-')) throw new Error(`002: the measured delegation must carry its direct operation reference (${g.last.operationRef})`);
    if (!(d.coldWarmRow.status === 'measured' && d.coldWarmRow.baselineMs > 0 && d.coldWarmRow.candidateMs > 0)) throw new Error('002: the scoped-verification side of the same drive must be measured, never 0/UNKNOWN');
  });

  it(title('161', SENTENCES['161'], 'driven: recommendation, real waiting, and evidence reconciliation on the real slot coordinator'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:161';
    expectRowIdentity('161', title('161', SENTENCES['161'], 'driven: recommendation, real waiting, and evidence reconciliation on the real slot coordinator'), label);
    expectGapTie('161', label);
    const d = await feedbackLoopDrive();
    const s = d.ownerTurns.slot;
    if (!(s.queuedMs >= 220)) throw new Error(`161: the owner-turn waiting must be a real measured slot wait (queuedMs ${s.queuedMs})`);
    if (!(s.busyWaitedMs >= 170 && s.busyHolders === 1 && s.contentionSlots >= 1)) throw new Error(`161: the busy refusal must carry the real waited time, holders and contention (${JSON.stringify({ busyWaitedMs: s.busyWaitedMs, busyHolders: s.busyHolders, contentionSlots: s.contentionSlots })})`);
    if (!/UVE slots busy/.test(s.busyDetail)) throw new Error(`161: the recommendation must be the real coordinator detail (${s.busyDetail})`);
    if (!(d.ownerTurns.reconciliation.parity === true && d.ownerTurns.reconciliation.unchanged.length === 1)) throw new Error(`161: the evidence inventory must reconcile with no loss (${JSON.stringify(d.ownerTurns.reconciliation)})`);
    if (!/missing/.test(d.ownerTurns.noProgressReason)) throw new Error(`161: a no-progress measurement must stay UNKNOWN with its named reason (${d.ownerTurns.noProgressReason})`);
  });

  it(title('184', SENTENCES['184'], 'driven: the nondeterministic runs really repeated and variability recorded'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:184';
    expectRowIdentity('184', title('184', SENTENCES['184'], 'driven: the nondeterministic runs really repeated and variability recorded'), label);
    expectGapTie('184', label);
    const d = await feedbackLoopDrive();
    const rep = d.repetition;
    if (!(rep.variability.n === 3 && rep.variability.prerequisite === null)) throw new Error(`184: the runs must be repeated (n=${rep.variability.n}, prerequisite=${rep.variability.prerequisite})`);
    if (!(rep.variability.medianMs > 0 && Number.isFinite(rep.variability.spreadPct))) throw new Error(`184: the repetition must record real median and spread (${JSON.stringify(rep.variability)})`);
    if (!/repeat the run/.test(rep.singleSamplePrerequisite)) throw new Error(`184: the unrepeated shape must still name the repeat prerequisite (${rep.singleSamplePrerequisite})`);
    if (!(rep.refs.length === 3 && rep.refs.every((r) => r.startsWith('op:b40-feedback-repeat-')))) throw new Error(`184: every repeated run must carry its operation reference (${rep.refs.join(',')})`);
  });

  it(title('338', SENTENCES['338'], 'driven: the claimed effect stays open until the authoritative result is observed'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:338';
    expectRowIdentity('338', title('338', SENTENCES['338'], 'driven: the claimed effect stays open until the authoritative result is observed'), label);
    expectGapTie('338', label);
    const d = await feedbackLoopDrive();
    if (!(d.claim.noBaseline.status === 'open' && d.claim.noBaseline.prerequisite === 'capture a comparable baseline for the same workload')) throw new Error(`338: an unobserved effect must stay open with its exact prerequisite (${JSON.stringify(d.claim.noBaseline)})`);
    if (!(d.claim.measured.status === 'measured' && ['faster', 'slower', 'equal'].includes(d.claim.measured.verdict))) throw new Error(`338: the authoritative same-cache result must be measured (${JSON.stringify(d.claim.measured)})`);
    if (!(d.coldWarmFairRefusal.includes('cache state differs (cold vs warm)'))) throw new Error(`338: the cold-vs-warm comparison must be refused at the same-cache gate by design (${d.coldWarmFairRefusal.join('; ')})`);
    if (!(d.coldWarmRow.status === 'measured' && d.coldWarmRow.baselineMs > 0 && d.coldWarmRow.candidateMs > 0)) throw new Error(`338: the cold/warm medians must be measured rows (${JSON.stringify(d.coldWarmRow)})`);
  });

  it(title('339', SENTENCES['339'], 'driven: the real user-facing diagnostics are usable in the normal workflow'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:339';
    expectRowIdentity('339', title('339', SENTENCES['339'], 'driven: the real user-facing diagnostics are usable in the normal workflow'), label);
    expectGapTie('339', label);
    const d = await feedbackLoopDrive();
    if (!/OK: 'scripts\/app\.js' delta changedLines=/.test(d.diagnostics.postEditOkMessage)) throw new Error(`339: the post-edit check diagnostic must be the real OK message (${d.diagnostics.postEditOkMessage})`);
    if (!d.diagnostics.feedbackConfirmed.includes('feedback recorded')) throw new Error(`339: the real feedback command must confirm the write (${d.diagnostics.feedbackConfirmed})`);
    if (!(d.diagnostics.manualLine.text === 'wrong route picked' && d.diagnostics.manualLine.targetFile === 'scripts/app.js')) throw new Error(`339: the recorded label must carry the real fields (${JSON.stringify(d.diagnostics.manualLine)})`);
    if (!d.diagnostics.listHead.includes('feedback-events')) throw new Error(`339: the --list diagnostic must be usable (${d.diagnostics.listHead})`);
  });

  it(title('340', SENTENCES['340'], 'driven: the supported runtime boundary with the intended fixture and policy'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:340';
    expectRowIdentity('340', title('340', SENTENCES['340'], 'driven: the supported runtime boundary with the intended fixture and policy'), label);
    expectGapTie('340', label);
    const d = await feedbackLoopDrive();
    if (!(d.policy.normalStatus === 'ok')) throw new Error(`340: the normal source edit must verify ok through the real boundary (${d.policy.normalStatus})`);
    if (!(d.policy.overBudgetStatus === 'blocked')) throw new Error(`340: the over-budget edit must be blocked by the real policy (${d.policy.overBudgetStatus})`);
    if (!/BLOCKED: 'scripts\/app\.js' exceeded Safe Patch delta budget \(changedLines=150\/120/.test(d.policy.overBudgetMessage)) throw new Error(`340: the block must name the exact budget (${d.policy.overBudgetMessage})`);
    if (!(d.policy.hookExitCode === 2)) throw new Error(`340: the hook-convention boundary must exit 2 on the block (${d.policy.hookExitCode})`);
    if (!/\[ukit-safe-patch\] BLOCKED: 'scripts\/app\.js' exceeded Safe Patch delta budget/.test(d.policy.hookStderr)) throw new Error(`340: the hook boundary must announce the block on stderr (${d.policy.hookStderr})`);
    if (d.policy.systemMessageEmitted !== true) throw new Error('340: the paired stdout systemMessage must be emitted for the model');
  });
});
