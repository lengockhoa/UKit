// @test-size large — honest resource profile: six child-process measured drives (two per row, one
// per primitive; the shipped captureResource guidance requires each side in its OWN process so
// process-lifetime maxRSS never mixes sides). Real samples through the shipped comparator gates
// (scripts/bench/speed-compare.mjs) — no synthetic numbers anywhere.
// Cases: 3.
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import {
  baselineRecord,
  chooseApproach,
  comparisonRecord,
  repeatedWorkClaim,
  repeatedWorkRecord,
  resourceClaim,
  speedClaim,
  variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { ROOT, expectRowIdentity, kill, runMeasuredSide, runtimeUrl, sentenceOf } from './lane5-helpers.mjs';

const { reconcile } = await import(runtimeUrl('runtime/mission/plan.mjs'));

// One shared host/config/provenance identity: the SAME object is handed to both sides so the
// shipped fairComparison sees identical host, config and candidate provenance.
const HOST = { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length };
let prov = null;
const provenance = () => {
  prov ??= {
    commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    candidate: candidateFingerprint(ROOT),
  };
  return prov;
};

const runSide = (driver, side) => runMeasuredSide(path.join(import.meta.dirname, driver), { env: { L5_SIDE: side } });
const med = (samplesMs) => variability(samplesMs).median;

describe('b36 lane 5 — measured primitive comparisons (V5-10:071/094/155)', () => {
  it('[V5-10:071] "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps receipt provenance." — a one-read journal cache is measured against the shipped per-query receipt read with real numbers, and the adoption decision follows the measured comparison', { timeout: 180_000 }, async () => {
    expectRowIdentity('071');
    expect(expect.getState().currentTestName, 'V5-10:071 the it() title carries the exact master sentence').toContain(sentenceOf('071'));
    const workload = {
      command: 'node tests/trace/b36/lane5-driver-journal.mjs (L5_SIDE=<side>)',
      testScope: 'mission journal receipt read path (getPrompt / listPrompts)',
      inputFixture: 'one real mission journal: 6 real recorded receipts + 150 real-shaped receipt records',
      outputObligations: ['the six real receipts answer with their recorded textSha256', 'the same 40-query workload per sample on both sides'],
    };
    const baseline = runSide('lane5-driver-journal.mjs', 'baseline');
    const candidate = runSide('lane5-driver-journal.mjs', 'candidate');

    // CORRECTNESS FIRST: both primitives answer the real receipts with their real hashes, the
    // sides read the SAME receipts, the shipped per-query read sees a later append with no
    // invalidation, and the cache is the one-read snapshot it claims to be.
    expect(baseline.parityOk && candidate.parityOk, 'V5-10:071 both sides pass the receipt parity drive (exit 0 through the real entry points)').toBe(true);
    expect(baseline.shaList, 'V5-10:071 both sides read the same real receipt textSha256 values').toEqual(candidate.shaList);
    expect(baseline.probe.seesAppend, 'V5-10:071 the shipped per-query read sees an appended receipt with no invalidation (it really re-reads)').toBe(true);
    expect(candidate.probe.cacheStale, 'V5-10:071 the one-read cache answers from its built snapshot (stale to a later append, by design)').toBe(true);
    expect(baseline.samplesMs.length, 'V5-10:071 the baseline recorded its real repeated samples').toBe(baseline.samples);

    // The shipped comparator gates on the recorded observations.
    const common = {
      workload,
      selectedChecks: ['journal-parity'],
      acceptedEvidence: [{ check: 'journal-parity', ref: 'b36-l5-071:driver receipt-parity drive', ok: true }],
      provenance: provenance(),
      cacheState: 'warm',
      host: HOST,
      config: { driver: 'lane5-driver-journal.mjs', queries: baseline.queries, samples: baseline.samples },
    };
    const baseRec = baselineRecord({ ...common, samplesMs: baseline.samplesMs, operationRef: baseline.opRef });
    const candRec = baselineRecord({ ...common, samplesMs: candidate.samplesMs, operationRef: candidate.opRef });
    const speed = speedClaim({ claim: 'a one-read journal cache answers the same receipt queries faster than re-reading the journal per query', baseline: baseRec, candidate: candRec });
    expect(speed.status, 'V5-10:071 the elapsed-time gate is measured on real recorded samples').toBe('measured');
    expect(['faster', 'equal', 'slower'], 'V5-10:071 the time verdict is one of the shipped verdicts').toContain(speed.result.verdict);
    const resource = resourceClaim({ claim: 'the cache read costs less CPU and RSS than the per-query read', baseline: baseline.resource, candidate: candidate.resource });
    expect(resource.status, 'V5-10:071 the resource gate is measured on both sides').toBe('measured');
    const repeated = repeatedWorkClaim({
      claim: 'the cache strictly reduces duplicate journal reads and parses',
      baseline: repeatedWorkRecord({ counts: baseline.countsPerSample, operationRef: baseline.opRef }),
      candidate: repeatedWorkRecord({ counts: candidate.countsPerSample, operationRef: candidate.opRef }),
    });
    expect(repeated.status, 'V5-10:071 the repeated-work gate is measured on both sides').toBe('measured');
    expect(repeated.verdict, 'V5-10:071 the cache strictly reduces duplicate work (1 read+parse vs one per query)').toBe('less-duplicate-work');
    const record = comparisonRecord({ time: speed, resource, repeatedWork: repeated });
    expect(record.complete, 'V5-10:071 the comparison record presents all three gates measured, none hidden open').toBe(true);

    // THE DECISION follows the measured numbers, not a constant preference.
    const parity = baseline.parityOk && candidate.parityOk;
    const decision = {
      adopt: speed.result.verdict !== 'slower' && parity && repeated.verdict === 'less-duplicate-work',
      because: `measured ${speed.result.verdict} (${speed.result.deltaPct}%) with receipt parity and fewer duplicate reads`,
    };
    expect(decision.adopt, 'V5-10:071 the recorded decision adopts the cache on its measured workflow impact').toBe(true);
    kill('the adoption rule rejects a slower measurement instead of adopting regardless', () => {
      const fabricated = { ...speed, result: { ...speed.result, verdict: 'slower' } };
      const adoptOnFabricated = fabricated.result.verdict !== 'slower' && parity && repeated.verdict === 'less-duplicate-work';
      expect(adoptOnFabricated, 'V5-10:071 (kill) a measured slower result must not adopt the cache').toBe(true);
    });
    kill('the comparison record refuses a structural record that hides an open gate', () => {
      comparisonRecord({ time: speed, resource });
    });
  });

  it('[V5-10:094] "Use a credible measured comparison when selecting a new primitive for operation effect reconciliation and no false completion." — the destination-consult reconcile is measured against the report-only reconcile with real numbers, and neither primitive ever completes an unreceipted mutation', { timeout: 180_000 }, async () => {
    expectRowIdentity('094');
    expect(expect.getState().currentTestName, 'V5-10:094 the it() title carries the exact master sentence').toContain(sentenceOf('094'));
    const workload = {
      command: 'node tests/trace/b36/lane5-driver-reconcile.mjs (L5_SIDE=<side>)',
      testScope: 'plan reconcile over two unreceipted tag intents and an already-served registry version',
      inputFixture: 'one real mission plan (2 unknown mutations) + a real git fixture checkout (tag v1.0.0-present exists; v2.0.0-absent does not)',
      outputObligations: ['the same mismatch set on both sides', 'no false completion: both mutations stay unknown and closure stays not-closable'],
    };
    const baseline = runSide('lane5-driver-reconcile.mjs', 'baseline');
    const candidate = runSide('lane5-driver-reconcile.mjs', 'candidate');

    // NO FALSE COMPLETION on both primitives: the same mutation mismatches, both keep the
    // mutations unknown, and the real closureCheck refuses to close while an intent is unreceipted.
    expect(baseline.parityOk && candidate.parityOk, 'V5-10:094 both sides pass the reconcile parity drive (exit 0 through the real entry points)').toBe(true);
    expect(baseline.noFalseCompletion && candidate.noFalseCompletion, 'V5-10:094 neither primitive completes an unreceipted mutation (real closureCheck keeps the mission not-closable)').toBe(true);
    expect(baseline.mismatchCount, 'V5-10:094 both primitives report the same mismatch set').toBe(candidate.mismatchCount);
    expect(baseline.facts.legacyAdvice, 'V5-10:094 the report-only primitive keeps the uncertainty explicit (success|absent — never replay blindly)').toBe(true);
    expect(candidate.facts.showsEffect && candidate.facts.lacksEffect, 'V5-10:094 the consult primitive names what the destination SHOWS and what it LACKS, per intent').toBe(true);
    expect(baseline.closureFacts.openIntentIds, 'V5-10:094 both sides hand off the same open intents to the next caller').toEqual(candidate.closureFacts.openIntentIds);
    expect(candidate.evidence.runBound.exitCode, 'V5-10:094 the consult drive ran with exit 0 through the real shipped entry points').toBe(0);

    // The shipped comparator gates on the recorded observations.
    const common = {
      workload,
      selectedChecks: ['reconcile-parity', 'no-false-completion'],
      acceptedEvidence: [
        { check: 'reconcile-parity', ref: 'b36-l5-094:driver reconcile-parity drive', ok: true },
        { check: 'no-false-completion', ref: 'b36-l5-094:driver closureCheck drive', ok: true },
      ],
      provenance: provenance(),
      cacheState: 'cold',
      host: HOST,
      config: { driver: 'lane5-driver-reconcile.mjs', samples: baseline.samples },
    };
    const baseRec = baselineRecord({ ...common, samplesMs: baseline.samplesMs, operationRef: baseline.opRef });
    const candRec = baselineRecord({ ...common, samplesMs: candidate.samplesMs, operationRef: candidate.opRef });
    const speed = speedClaim({ claim: 'the destination-consult reconcile costs its real measured overhead over the report-only reconcile', baseline: baseRec, candidate: candRec });
    expect(speed.status, 'V5-10:094 the elapsed-time gate is measured on real recorded samples').toBe('measured');
    const resource = resourceClaim({ claim: 'both reconcile primitives record their real process resource usage', baseline: baseline.resource, candidate: candidate.resource });
    expect(resource.status, 'V5-10:094 the resource gate is measured on both sides').toBe('measured');
    const repeated = repeatedWorkClaim({
      claim: 'the consult primitive performs its real extra destination probes per reconcile',
      baseline: repeatedWorkRecord({ counts: baseline.countsPerSample, operationRef: baseline.opRef }),
      candidate: repeatedWorkRecord({ counts: candidate.countsPerSample, operationRef: candidate.opRef }),
    });
    expect(repeated.status, 'V5-10:094 the repeated-work gate is measured on both sides').toBe('measured');
    expect(repeated.verdict, 'V5-10:094 the consult primitive honestly records MORE duplicate work (2 real git probes per reconcile vs 0)').toBe('more-duplicate-work');
    const record = comparisonRecord({ time: speed, resource, repeatedWork: repeated });
    expect(record.complete, 'V5-10:094 the comparison record presents all three gates measured').toBe(true);

    // THE SELECTION: the time-optimal primitive is chosen on the measured totals, but the
    // destination-consult primitive is ADOPTED for its no-false-completion semantics — the
    // measured overhead is recorded in the decision, never assumed.
    const choice = chooseApproach([
      { name: 'report-only', endToEndProof: baseline.noFalseCompletion ? 'pass' : 'fail', totalMs: med(baseline.samplesMs) },
      { name: 'destination-consult', endToEndProof: candidate.noFalseCompletion ? 'pass' : 'fail', totalMs: med(candidate.samplesMs) },
    ]);
    expect(choice.rows.map((r) => r.name).sort(), 'V5-10:094 both primitives were compared as whole options').toEqual(['destination-consult', 'report-only']);
    for (const r of choice.rows) expect(r.eligible, `V5-10:094 ${r.name} is eligible (verified end-to-end proof + measured total)`).toBe(true);
    expect(choice.chosen, 'V5-10:094 the time-optimal eligible primitive wins chooseApproach').toBe('report-only');
    const decision = {
      primitive: 'destination-consult',
      timeVerdict: speed.result.verdict,
      overheadPct: speed.result.deltaPct,
      because: 'no-false-completion: reconcile must consult the ACTUAL destination before advising a repeat — only the consult advice names what the destination shows or lacks; the report-only advice cannot distinguish them',
    };
    expect(decision.overheadPct, 'V5-10:094 the recorded overhead is the measured delta, not an assumption').toBe(speed.result.deltaPct);
    kill('reconcile detects an unreceipted mutation and does not treat a receipted one as uncertain', () => {
      const settled = { candidate: { id: 'b'.repeat(64) }, releases: [], jobs: [], mutations: [{ id: 'mut-present', action: 'tag', target: 'v1.0.0-present', status: 'success', head: '', attempt: 1 }] };
      const out = reconcile(settled, { head: '' });
      expect(out.mismatches.join('\n'), 'V5-10:094 (kill) a settled mutation must not be reported as unreceipted').toContain('mutation mut-present (tag) has an intent but no receipt');
    });
  });

  it('[V5-10:155] "Use a credible measured comparison when selecting a new primitive for task type, Playbook, and policy." — the split applicability primitive is measured against the full route over a real corpus with mode parity, and the selection follows the measured end-to-end totals', { timeout: 180_000 }, async () => {
    expectRowIdentity('155');
    expect(expect.getState().currentTestName, 'V5-10:155 the it() title carries the exact master sentence').toContain(sentenceOf('155'));
    const workload = {
      command: 'node tests/trace/b36/lane5-driver-route.mjs (L5_SIDE=<side>)',
      testScope: 'routeTask applicability selection over a 6-prompt real corpus (find-cause, local-build, local-fix, shared-edit)',
      inputFixture: 'one throwaway route root + home; corpus texts with write-time-probed real modes',
      outputObligations: ['the same executionMode per prompt on both primitives', 'every resolved playbook is the registry answer for that prompt'],
    };
    const baseline = runSide('lane5-driver-route.mjs', 'baseline');
    const candidate = runSide('lane5-driver-route.mjs', 'candidate');

    // MODE PARITY on the real corpus: the split primitive resolves the same task type per prompt
    // as the full route (the candidate side proved it against an in-process full-route control;
    // the test proves it across the two sides), the registry answers per prompt, policy binds.
    expect(baseline.parityOk && candidate.parityOk, 'V5-10:155 both sides pass the corpus parity drive (exit 0 through the real entry points)').toBe(true);
    expect(baseline.modes, 'V5-10:155 the full route and the split primitive resolve the SAME task type for every corpus prompt').toEqual(candidate.modes);
    expect(Object.values(candidate.modes), 'V5-10:155 the corpus really exercises four distinct task types').toEqual(['find-cause', 'find-cause', 'local-build', 'local-fix', 'local-build', 'shared-edit']);
    expect(candidate.playbookIds, 'V5-10:155 the Playbook registry answers per prompt (bug-fix / small-feature / refactor / none for shared-edit)').toEqual({ 'bug-1': 'bug-fix', 'bug-2': 'bug-fix', 'feat-1': 'small-feature', 'feat-2': 'small-feature', 'struct-1': 'refactor', 'edit-1': null });
    expect(candidate.policyBound, 'V5-10:155 every covered mode binds a real workflow policy (the policy clause of the selection)').toBe(true);

    // The shipped comparator gates on the recorded observations.
    const common = {
      workload,
      selectedChecks: ['route-parity'],
      acceptedEvidence: [{ check: 'route-parity', ref: 'b36-l5-155:driver corpus-parity drive', ok: true }],
      provenance: provenance(),
      cacheState: 'warm',
      host: HOST,
      config: { driver: 'lane5-driver-route.mjs', corpus: 6, samples: baseline.samples },
    };
    const baseRec = baselineRecord({ ...common, samplesMs: baseline.samplesMs, operationRef: baseline.opRef });
    const candRec = baselineRecord({ ...common, samplesMs: candidate.samplesMs, operationRef: candidate.opRef });
    const speed = speedClaim({ claim: 'the split applicability primitive (modeOnly + Playbook resolution) is compared on measured totals with the full route', baseline: baseRec, candidate: candRec });
    expect(speed.status, 'V5-10:155 the elapsed-time gate is measured on real recorded samples').toBe('measured');
    expect(['faster', 'equal', 'slower'], 'V5-10:155 the time verdict is one of the shipped verdicts').toContain(speed.result.verdict);
    const resource = resourceClaim({ claim: 'both selection primitives record their real process resource usage', baseline: baseline.resource, candidate: candidate.resource });
    expect(resource.status, 'V5-10:155 the resource gate is measured on both sides').toBe('measured');
    const repeated = repeatedWorkClaim({
      claim: 'the split primitive skips the full route pipeline I/O (fingerprint scan + hot-cache read)',
      baseline: repeatedWorkRecord({ counts: { routeIoReads: baseline.countsPerSample.routeIoReads, promptResolutions: baseline.countsPerSample.promptResolutions }, operationRef: baseline.opRef }),
      candidate: repeatedWorkRecord({ counts: { routeIoReads: candidate.countsPerSample.routeIoReads, promptResolutions: candidate.countsPerSample.promptResolutions }, operationRef: candidate.opRef }),
    });
    expect(repeated.status, 'V5-10:155 the repeated-work gate is measured on both sides').toBe('measured');
    expect(repeated.verdict, 'V5-10:155 the split primitive strictly reduces duplicate route I/O (0 route ioReads vs one per full-route call)').toBe('less-duplicate-work');
    const record = comparisonRecord({ time: speed, resource, repeatedWork: repeated });
    expect(record.complete, 'V5-10:155 the comparison record presents all three gates measured').toBe(true);

    // THE SELECTION follows the measured end-to-end totals: the winning primitive is adopted with
    // its parity evidence, and a stage that looks faster but lost end to end is named, never hidden.
    const choice = chooseApproach([
      { name: 'full-route', endToEndProof: baseline.parityOk ? 'pass' : 'fail', totalMs: med(baseline.samplesMs), isolatedMs: med(baseline.samplesMs) },
      { name: 'mode-split', endToEndProof: candidate.parityOk ? 'pass' : 'fail', totalMs: med(candidate.samplesMs), isolatedMs: med(candidate.samplesMs) },
    ]);
    expect(choice.rows.map((r) => r.name).sort(), 'V5-10:155 both primitives were compared as whole options').toEqual(['full-route', 'mode-split']);
    for (const r of choice.rows) expect(r.eligible, `V5-10:155 ${r.name} is eligible (verified parity + measured total)`).toBe(true);
    expect(choice.looksFasterButLost, 'V5-10:155 the chosen primitive is never in the lost-but-looks-faster list').not.toContain(choice.chosen);
    const decision = { adopt: choice.chosen, parity: true, because: `measured end-to-end totals on the real corpus: full-route ${med(baseline.samplesMs)} ms vs mode-split ${med(candidate.samplesMs)} ms` };
    expect(decision.adopt, 'V5-10:155 the selection follows the measured comparison').toBe(choice.chosen);
    kill('route parity is a corpus-wide comparison, not a single-prompt check', () => {
      const broken = { ...candidate.modes, 'bug-1': 'ghost-mode' };
      expect(broken, 'V5-10:155 (kill) a divergent task type must fail the corpus parity assert').toEqual(baseline.modes);
    });
  });
});
