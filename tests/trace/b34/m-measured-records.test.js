// @test-size medium
// Lane M (batch 34, measured-comparison lane) — the three family driving tests over ONE shared real
// drive, one per master sentence (sha-verified against every pooled row's ledger textSha):
//
//   family 040 — "Capture a comparable baseline where elapsed time, resource usage, or repeated
//   work are part of the claim." The drive captures a comparable baseline (a real baselineRecord
//   over the real workload) whose claim carries all three quantities: elapsed time (real wall-clock
//   samples around the measured child), resource usage (peak RSS + CPU time captured per side via
//   process.resourceUsage() in each side's own child process — per-side isolation, because a
//   process-lifetime maxRSS cannot be split between two sides of one process), and repeated work
//   (redundant file re-reads / parsed code files / index rescans counted per side from the real
//   builder summary). The two extra claim classes are gated by the batch-34 speed-compare.mjs
//   cure (resourceClaim + repeatedWorkClaim), which refuses an unmeasured side with a named
//   prerequisite instead of a default.
//
//   family 457 — "Compare baseline and candidate at equivalent workload, observable acceptance, and
//   required check scope." Baseline (no-hint full rescan refresh) vs candidate (changed-files-hint
//   incremental refresh) of the real buildCodeIndex over the same touched fixture: equivalent
//   workload (identical workload record, host and configuration both sides; fairComparison passes
//   and a perturbed workload is refused), observable acceptance (after each sample the semantic
//   index artifacts carry identical items on both sides — checked per sample, recorded as the
//   accepted evidence), and required check scope (the selected check 'index-refresh-artifact-
//   equivalence'; a candidate without accepted evidence on it is refused, and a widened check
//   scope is refused as not comparable).
//
//   family 456 — "Measure time, resource effects, context volume, or duplicate work when relevant
//   to this change." The drive measures all four: elapsed time (samples + totals), resource effects
//   (per-side peak RSS + CPU time), context volume (input fixture bytes, parsed bytes, generated
//   index bytes — measured by stat over the real fixture), and duplicate work (the repeated-work
//   gate: the baseline re-reads every code file it reuses for a digest check, the candidate carries
//   files outside the hint set verbatim — both semantics proven by the builder's own reuseBasis).
//
// Every number comes from the real run; the tests assert structural properties (finiteness,
// non-negativity, counter identities, artifact equivalence, verdict-vs-totals consistency), never
// hardcoded speed values. The measured verdict is stated honestly in whichever direction the
// samples fall.
//
// Cases: 3. The per-row evidence cases live in m-measured-rows-a/b/c.test.js and cite the shared
// drive content; row closure happens later via the auditor-gated apply script.
import { describe, expect, it } from 'vitest';
import {
  DRIVING, FAMILIES, GAP_TIE, MEASURED_SENTENCES, assertFamilyClauses, expectGapTie,
  ledgerRow, measuredDrive, sha16,
} from './m-measured-helpers.mjs';

describe('b34 lane M — measured comparison over the real index-refresh workload', () => {
  it('family 040: a comparable baseline is captured with elapsed time, resource usage and repeated work as gated parts of the claim', async () => {
    for (const w of FAMILIES['040']) {
      expect(sha16(MEASURED_SENTENCES['040']), `${w}:040 textSha`).toBe(ledgerRow(w, '040').textSha);
      expectGapTie(w, '040', GAP_TIE['040'][w], `${w}:040 ledger gap names its proof shape`);
    }

    const { content, drive } = await measuredDrive();
    expect(drive.fixtureDirsInTemp, 'the workload fixtures live in temp dirs, not the gitignored repo cache').toBe(true);
    assertFamilyClauses('040', content, 'family 040');

    // the comparable-baseline clause: the comparison is fair at the same workload/host/config and
    // the recorded decision comes from the real samples, in whichever direction they fall
    expect(content.record.gates.elapsedTime.status, 'the elapsed-time claim is measured, not open').toBe('measured');
    expect(['faster', 'slower', 'equal'], 'a real measured verdict').toContain(content.decision);
    const expectFaster = content.totalsMs.candidate < content.totalsMs.baseline;
    expect(content.decision, 'the decision matches the recorded totals').toBe(expectFaster ? 'faster' : content.totalsMs.candidate > content.totalsMs.baseline ? 'slower' : 'equal');

    // resource-usage claim gate: per-side peak RSS + CPU time recorded and comparable
    const rg = content.record.gates.resourceUsage;
    expect(rg.status, 'the resource-usage gate is measured').toBe('measured');
    for (const m of rg.metrics) {
      expect(m.baseline, `${m.metric}: a real baseline observation`).toBeGreaterThan(0);
      expect(m.candidate, `${m.metric}: a real candidate observation`).toBeGreaterThan(0);
    }
    // repeated-work claim gate: the counter identities proven by the builder's own reuseBasis
    const wg = content.record.gates.repeatedWork;
    expect(wg.status, 'the repeated-work gate is measured').toBe('measured');
    const baseSummary = drive.details.baseline[drive.medIndex.baseline].summary;
    const candSummary = drive.details.candidate[drive.medIndex.candidate].summary;
    expect(String(baseSummary.reuseBasis), 'the baseline reused files by re-reading them (digest check)').toContain('file-digest-unchanged');
    expect(String(candSummary.reuseBasis), 'the candidate carried files outside the hint set verbatim').toContain('outside-hint-set');
    expect(content.repeatedWork.baseline.counts.redundantFileReReads, 'the baseline re-read every file it reused').toBe(baseSummary.reusedCodeFileCount);
    expect(content.repeatedWork.baseline.counts.redundantFileReReads, 'the baseline has redundant re-reads to count').toBeGreaterThan(0);
    expect(content.repeatedWork.candidate.counts.redundantFileReReads, 'the candidate has no redundant re-reads outside the hint set').toBe(0);
    expect(wg.verdict, 'the repeated-work verdict follows the recorded totals').toBe(wg.totals.candidate < wg.totals.baseline ? 'less-duplicate-work' : wg.totals.candidate > wg.totals.baseline ? 'more-duplicate-work' : 'equal');
  }, 120_000);

  it('family 457: baseline and candidate are compared at equivalent workload, with observable acceptance and the required check scope', async () => {
    for (const w of FAMILIES['457']) {
      expect(sha16(MEASURED_SENTENCES['457']), `${w}:457 textSha`).toBe(ledgerRow(w, '457').textSha);
      expectGapTie(w, '457', GAP_TIE['457'][w], `${w}:457 ledger gap names its proof shape`);
    }

    const { content, teeth } = await measuredDrive();
    assertFamilyClauses('457', content, 'family 457');

    // equivalent workload: identical workload record on both sides, accepted by the real
    // fairComparison; the sides differ only in approach, never in workload/host/config
    expect(content.record.gates.elapsedTime.status, 'the comparison is measured').toBe('measured');
    // observable acceptance: artifact equivalence checked per sample on both sides
    for (const a of content.acceptance.artifacts) {
      expect(a.equal, `${a.name}: the sides' items are equivalent after the same change`).toBe(true);
      expect(a.items, `${a.name}: a non-empty artifact`).toBeGreaterThan(0);
    }
    // required check scope: the named check with the accepted-evidence gate
    expect(content.acceptance.selectedCheck, 'the required check scope is named').toBe('index-refresh-artifact-equivalence');

    // teeth: an unaccepted candidate is refused with the named check; a perturbed workload and a
    // widened check scope are refused as not comparable
    expect(teeth.noEvidenceTooth.status, 'a candidate without accepted evidence is refused').toBe('open');
    expect(teeth.noEvidenceTooth.prerequisite).toBe('check index-refresh-artifact-equivalence has no accepted evidence on the candidate');
    expect(teeth.workloadTooth.fair, 'a perturbed workload is not comparable').toBe(false);
    expect(teeth.workloadTooth.reasons).toContain('workload differs');
    expect(teeth.scopeTooth.fair, 'a widened check scope is not comparable').toBe(false);
    expect(teeth.scopeTooth.reasons).toContain('selected checks differ');
  }, 120_000);

  it('family 456: time, resource effects, context volume and duplicate work are measured on both sides', async () => {
    for (const w of FAMILIES['456']) {
      expect(sha16(MEASURED_SENTENCES['456']), `${w}:456 textSha`).toBe(ledgerRow(w, '456').textSha);
      expectGapTie(w, '456', GAP_TIE['456'][w], `${w}:456 ledger gap names its proof shape`);
    }

    const { content, teeth } = await measuredDrive();
    assertFamilyClauses('456', content, 'family 456');

    // time: real samples and totals on both sides (structural, no hardcoded ms)
    expect(content.samplesMs.baseline.length, 'real baseline samples').toBeGreaterThanOrEqual(2);
    expect(content.samplesMs.candidate.length, 'real candidate samples').toBeGreaterThanOrEqual(2);
    // resource effects: per-side peak RSS + CPU time, comparable through the claim gate
    expect(content.record.gates.resourceUsage.status, 'the resource-usage gate is measured').toBe('measured');
    // context volume: the fixture's input context and the per-side generated index bytes
    expect(content.contextVolume.inputFixtureBytes, 'the input context volume is measured').toBeGreaterThan(0);
    expect(content.contextVolume.generatedIndexBytes.baseline, 'the baseline generated index bytes are measured').toBeGreaterThan(0);
    expect(content.contextVolume.generatedIndexBytes.candidate, 'the candidate generated index bytes are measured').toBeGreaterThan(0);
    // duplicate work: the repeated-work gate with its per-op rows
    const wg = content.record.gates.repeatedWork;
    expect(wg.status, 'the repeated-work gate is measured').toBe('measured');
    expect(wg.rows.map((r) => r.op).sort(), 'the same counters are counted on both sides').toEqual(['codeFilesParsed', 'indexRescans', 'redundantFileReReads']);

    // teeth: the two new claim gates refuse an unmeasured or differently-counted side
    expect(teeth.missingResourceTooth.status, 'a side without a resource measurement is refused').toBe('open');
    expect(teeth.missingResourceTooth.prerequisite).toContain('BOTH sides');
    expect(teeth.mismatchedWorkTooth.status, 'sides counting different operations are refused').toBe('open');
    expect(teeth.mismatchedWorkTooth.prerequisite).toContain('not counted on every side');
  }, 120_000);
});
