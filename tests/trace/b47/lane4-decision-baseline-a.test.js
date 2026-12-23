// @test-serial compares real wall times: the release suite runs it alone (scripts/release/core-plan.mjs)
// tests/trace/b47/lane4-decision-baseline-a.test.js — batch b47 lane 4, rows 1-10 (V5-03:237..436)
// class=measure: every row drives real bench children / CLI children / the in-process decision seam and
// asserts clauses of the master sentence against the recorded or measured output. Numbers are measured.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, it, after, registering } from '../nodeTestCompat.mjs';

import * as metricsMod from '../../../scripts/bench/decision-runtime-metrics.mjs';
import {
  ROOT, SENTENCES, assertSentence, baselineDrive, cliDrive, corpusInfo, currentImplementationFingerprints,
  deriveReadyCondition, expectRowIdentity, EXPECTED_ORACLE, gitCommit, HOST_ID, ledgerRow, must, producerDrive,
  repoPkgVersion, rowTitle, runNodeChild, SEAM, seamDrive, teardownLane4Drives, timeGateDrive, trackedTmp,
  variantDrive, writeArtifact,
} from './helpers-lane4.js';

const IN_TEST = registering;

function registerSuite() {
  describe('V5 batch b47 lane4 — decision baseline rows (V5-03:237..436, class=measure)', () => {
    after(teardownLane4Drives);

    // Row 1 — V5-03:237
    it(rowTitle('V5-03:237', SENTENCES['V5-03:237'], 'driven: node scripts/bench/decision-runtime-baseline.mjs --runs 9 (real child; evidence recorded for a fresh authorized session)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:237';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('enough exact evidence') && s.includes('another authorized session') && s.includes('continue scope and integrated measurement') && s.includes('current state'), 'sentence clauses present');
      const base = await baselineDrive();
      const rep = base.report;
      must(rep.env.sha === gitCommit(), 'recorded evidence pins the actual revision');
      const recompute = rep.scenarios.map((sc) => {
        const q = metricsMod.computeQualityScore({ satisfied: sc.quality.satisfied, eligible: sc.quality.eligible, forbiddenFailures: sc.quality.forbiddenFailures });
        return { id: sc.id, score: q.score, verdict: q.verdict, recorded: sc.verdict };
      });
      must(recompute.every((r) => r.verdict === r.recorded), 'another session recomputing from the record derives the same measured verdicts');
      const p = writeArtifact(item, {
        drive: { entry: base.child, reportPath: base.outPath, wallMs: base.wallMs },
        evidence: {
          sha: rep.env.sha, package: rep.env.package, node: rep.env.node, os: rep.env.os, arch: rep.env.arch, fs: rep.env.fs, host: HOST_ID,
          summary: rep.summary, totals: base.totals,
          scenarioVerdicts: Object.fromEntries(rep.scenarios.map((sc) => [sc.id, sc.verdict])),
          oracle: EXPECTED_ORACLE,
        },
        continuation: { canResumeFromCurrentState: true, inputsForAnotherSession: ['reportPath', 'sha', 'summary', 'totals', 'scenarioVerdicts', 'oracle'], recompute },
      });
      const fresh = JSON.parse(readFileSync(p, 'utf8'));
      must(fresh.item === item && fresh.evidence.sha === gitCommit() && fresh.continuation.recompute.length === rep.scenarios.length, 'fresh parse of the persisted record keeps the exact continuation evidence');
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 2 — V5-03:238
    it(rowTitle('V5-03:238', SENTENCES['V5-03:238'], 'driven: decision-runtime-baseline.mjs children over real + missing corpus (ready condition derived from observable state)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:238';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('real ready condition') && s.includes('observable policy, source, and execution state'), 'sentence clauses present');
      const corpus = corpusInfo();
      const base = await baselineDrive();
      const rep = base.report;
      const policyResolved = typeof rep.summary?.qualityVerdict === 'string' && rep.version === 1;
      const sourceOk = existsSync(SEAM.corpus) && rep.corpus.path === SEAM.corpus;
      const executionOk = rep.scenarios.length === corpus.ids.length && rep.env.sha === gitCommit();
      const real = deriveReadyCondition({ corpusExists: existsSync(SEAM.corpus), corpusParsed: sourceOk, policyResolved, childExit: 0, reportComplete: executionOk, shaMatchesHead: rep.env.sha === gitCommit() });
      must(real.ready === true, 'the real drive satisfies the ready condition from observable policy/source/execution state');
      // negative 1: missing corpus source -> child exit 2, ready false
      const tmp = trackedTmp('b47-ready');
      const missingCorpus = tmp.file('missing.yaml');
      const miss = runNodeChild([SEAM.baselineScript, '--corpus', missingCorpus, '--out', tmp.file('x.json'), '--runs', '9'], 60_000);
      must(miss.status === 2 && miss.stderr.includes('[decision-runtime-baseline] corpus not found:'), `missing corpus refused with typed exit 2 (got ${miss.status})`);
      const missReady = deriveReadyCondition({ corpusExists: existsSync(missingCorpus), corpusParsed: false, policyResolved: false, childExit: miss.status, reportComplete: false, shaMatchesHead: true });
      must(missReady.ready === false, 'missing corpus source fails the ready condition');
      // negative 2: incomplete report (scenario dropped) -> ready false
      const truncated = JSON.parse(JSON.stringify(rep));
      truncated.scenarios = truncated.scenarios.slice(1);
      const truncReady = deriveReadyCondition({ corpusExists: true, corpusParsed: true, policyResolved: true, childExit: 0, reportComplete: truncated.scenarios.length === corpus.ids.length, shaMatchesHead: true });
      must(truncReady.ready === false, 'incomplete report fails the ready condition');
      const p = writeArtifact(item, {
        readyCondition: { real, missingCorpus: { exit: miss.status, stderrHead: miss.stderr.slice(0, 160), ready: missReady.ready }, truncatedReport: { ready: truncReady.ready } },
        observable: { policy: policyResolved, source: sourceOk, execution: executionOk, corpusIds: corpus.ids },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 3 — V5-03:239
    it(rowTitle('V5-03:239', SENTENCES['V5-03:239'], 'driven: bin/ukit decision children over a temp HOME + variant child consuming the baseline report (stored settings and generated copies)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:239';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('earlier data, stored settings, or generated copies') && s.includes('depend on the current behavior') && s.includes('path to verified outcome'), 'sentence clauses present');
      const base = await baselineDrive();
      const variant = await variantDrive();
      must(variant.report.env.sha === base.report.env.sha && variant.report.comparison.comparable === true, 'the generated variant copy depends on the earlier baseline data (paired provenance)');
      const cli = await cliDrive();
      must(cli.storedSettings.baseUrlSource === 'gatewayDecision-json', 'stored settings written by the earlier child run are read back by a fresh caller');
      // generated copy overwrite: re-run into the SAME out path (2 runs), then restore the exact earlier bytes
      const originalBytes = readFileSync(base.outPath);
      const over = runNodeChild([SEAM.baselineScript, '--corpus', SEAM.corpus, '--out', base.outPath, '--runs', '2'], 120_000);
      must(over.status === 0, `overwrite child exited ${over.status}`);
      const overwritten = JSON.parse(readFileSync(base.outPath, 'utf8'));
      must(overwritten.runs === 2 && overwritten.runs !== base.report.runs, 'the generated copy changes with the current run behavior (overwrite measured)');
      writeFileSync(base.outPath, originalBytes);
      const restored = JSON.parse(readFileSync(base.outPath, 'utf8'));
      must(restored.runs === 9 && restored.summary.qualityScore === base.report.summary.qualityScore && restored.env.sha === base.report.env.sha, 'the earlier verified outcome is restorable byte-exact at the same path');
      const p = writeArtifact(item, {
        storedSettings: cli.storedSettings,
        generatedCopy: { variantConsumedBaseline: true, overwriteRuns: overwritten.runs, restoredRuns: restored.runs, restoredQualityScore: restored.summary.qualityScore },
        dependency: { baselineSha: base.report.env.sha, variantSha: variant.report.env.sha, comparable: variant.report.comparison.comparable },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 4 — V5-03:240
    it(rowTitle('V5-03:240', SENTENCES['V5-03:240'], 'driven: decision-runtime-baseline.mjs missing-corpus child + seam fallback outcomes (typed recovery conditions)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:240';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('exact recovery or fallback condition') && s.includes('material failure'), 'sentence clauses present');
      const tmp = trackedTmp('b47-recovery');
      const absent = tmp.file('absent.yaml');
      const miss = runNodeChild([SEAM.baselineScript, '--corpus', absent, '--out', tmp.file('x.json'), '--runs', '9'], 60_000);
      must(miss.status === 2 && miss.stderr.includes(`corpus not found: ${absent}`), `material failure carries the exact recovery condition (exit ${miss.status})`);
      const seam = await seamDrive();
      const f = seam.runtimeDecide.failures;
      must(f.transportThrow.decidedBy === 'fallback' && f.transportThrow.code === 'invalid' && f.transportThrow.action === 'continue_observe', 'transport failure recovers through the typed fallback condition');
      must(f.timeout.code === 'timeout' && f.wakeTimeout.action === 'escalate' && f.safeRetryTimeout.action === 'no_retry', 'timeout fallback conditions are exact per decision key');
      const sh = seam.shadow.fail;
      must(sh.outcomeClass === 'unavailable' && sh.fallbackCode === 'transport-error' && sh.agreement.noAnswer === 6, 'shadow transport failure records the exact fallback condition');
      must(seam.shadow.failBundleStatus === 'fallback', 'the deterministic fallback bundle takes over on material failure');
      const p = writeArtifact(item, {
        recovery: {
          childFailure: { exit: miss.status, stderrHead: miss.stderr.slice(0, 200) },
          seamFallbacks: { transportThrow: f.transportThrow, timeout: f.timeout, wakeTimeout: f.wakeTimeout, safeRetryTimeout: f.safeRetryTimeout },
          shadowFallback: { outcomeClass: sh.outcomeClass, fallbackCode: sh.fallbackCode, bundleStatus: seam.shadow.failBundleStatus },
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 5 — V5-03:314
    it(rowTitle('V5-03:314', SENTENCES['V5-03:314'], 'driven: src/decision/runtimeDecide.js counting decider (measured provider-call counts across material input changes)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:314';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('zero avoidable provider calls') && s.includes('one eligible recommended action') && s.includes('material inputs change') && s.includes('before final integration'), 'sentence clauses present');
      const seam = await seamDrive();
      const r = seam.reeval;
      must(r.zeroCallCount === 0, 'known signal -> measured 0 provider calls');
      must(r.oneActionCount === 1, 'one eligible recommended action -> measured exactly 1 provider call');
      must(r.changedCount === 2 && r.payloadsDiffer, 'material input change -> exactly one fresh call whose payload differs (measured)');
      must(r.knownAgainCount === 2, 'unchanged known input after reevaluation -> still 0 extra provider calls');
      must(seam.counts.intendedModelItems === seam.counts.observedGatewayRequests, 'no avoidable calls anywhere in the integrated drive (intended == observed)');
      const p = writeArtifact(item, { reeval: r, integratedCounts: seam.counts });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 6 — V5-03:429
    it(rowTitle('V5-03:429', SENTENCES['V5-03:429'], 'driven: bench children + producer chain over the worktree (accepted master revision and source scope)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:429';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('actual accepted master revision') && s.includes('compatible source or artifact scope'), 'sentence clauses present');
      const base = await baselineDrive();
      const variant = await variantDrive();
      must(base.report.env.sha === gitCommit() && variant.report.env.sha === gitCommit(), 'both bench children ran the actual accepted master revision');
      must(base.report.env.package === repoPkgVersion() && variant.report.env.package === repoPkgVersion(), 'artifact version scope matches the repo package');
      must(JSON.stringify(variant.report.comparison.envMismatch) === '[]', 'baseline/variant scope compatible (no env mismatch)');
      const producer = await producerDrive();
      must(Object.values(producer.chain).every(Boolean), 'canonical producer chain resolves callers (source scope compatible)');
      const fps = currentImplementationFingerprints();
      must(Object.values(fps).every((h) => /^[0-9a-f]{64}$/.test(h)), 'every seam source fingerprinted at the actual revision');
      must(base.report.corpus.path === SEAM.corpus && SEAM.corpus.startsWith(ROOT), 'corpus scope is inside the same source tree');
      const p = writeArtifact(item, { revision: gitCommit(), package: repoPkgVersion(), fingerprints: fps, chain: producer.chain, envMismatch: variant.report.comparison.envMismatch });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 7 — V5-03:430
    it(rowTitle('V5-03:430', SENTENCES['V5-03:430'], 'driven: src/decision/accept.js decideAcceptance measured before/after dependents are verified'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:430';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('affected dependents are verified before accepting') && s.includes('fewer avoidable decisions and interventions'), 'sentence clauses present');
      const seam = await seamDrive();
      const dep = seam.accept.dependents;
      must(dep.before.applied === false && dep.before.reason === 'guard-blocked', 'acceptance refused while dependents are unverified (measured guard-blocked)');
      must(dep.after.applied === true && dep.after.value === 'feature' && dep.after.receipt.eligibility.source === 'model', 'acceptance applies only after dependents verify (measured)');
      must(seam.accept.policy.threshold === 0.8 && seam.accept.applied.receipt.threshold === 0.8, 'acceptance threshold enforced');
      must(seam.counts.intendedModelItems === seam.counts.observedGatewayRequests && seam.counts.duplicateKeyViolations === 0, 'no avoidable decisions/interventions: zero duplicate or extra provider calls');
      const p = writeArtifact(item, { dependents: dep, policy: seam.accept.policy, counts: seam.counts });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 8 — V5-03:433
    it(rowTitle('V5-03:433', SENTENCES['V5-03:433'], 'driven: scripts/bench/speed-compare.mjs baselineRecord refusing a fabricated prediction + measured record accepted'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:433';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('logs, plans, or unsupported predictions are not used in place of') && s.includes('correct task effects'), 'sentence clauses present');
      const seam = await seamDrive();
      must(seam.gates.nanPredictRefused.threw === true && seam.gates.nanPredictRefused.message.includes('samples must be non-negative numbers'), 'a fabricated (non-finite) prediction is refused at record level with a typed error');
      const g = seam.gates;
      must(g.timeClaim.status === 'measured' && Number.isFinite(g.timeClaim.result.deltaPct), 'the accepted record is a real measured comparison (not a log or plan)');
      must(g.fair.fair === true, 'the record passes the fairness gate (same workload, checks, host, config)');
      must(g.record.complete === true && Object.values(g.record.gates).every((x) => x.status === 'measured'), 'all three gates in the record are measured status');
      const p = writeArtifact(item, {
        refused: seam.gates.nanPredictRefused,
        acceptedMeasuredRecord: { time: { status: g.timeClaim.status, verdict: g.timeClaim.result.verdict, deltaPct: g.timeClaim.result.deltaPct }, fair: g.fair, gates: g.record.gates },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 9 — V5-03:434
    it(rowTitle('V5-03:434', SENTENCES['V5-03:434'], 'driven: speed-compare gates over fresh in-process samples (live observation) vs reproduce of the same workload spec (controlled replay)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:434';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('Distinguish supported live observation from controlled replay'), 'sentence clauses present');
      const seam = await seamDrive();
      const live = seam.gates.timeClaim;
      const replay = seam.gates.reproduce;
      must(live.status === 'measured' && ['faster', 'slower', 'equal'].includes(live.result.verdict), 'live observation: measured verdict over fresh samples');
      must(replay.reproduced === true && Number.isFinite(replay.devPct), 'controlled replay: rerun reproduces the measured result within tolerance');
      must(seam.samples.model !== seam.samples.rerun && seam.samples.model.length === 3 && seam.samples.rerun.length === 3 && seam.samples.model.every(Number.isFinite) && seam.samples.rerun.every(Number.isFinite), 'live and replay each carry their own distinct measured sample sets');
      const p = writeArtifact(item, {
        liveObservation: { status: live.status, verdict: live.result.verdict, deltaPct: live.result.deltaPct, samples: seam.samples.model },
        controlledReplay: { reproduced: replay.reproduced, devPct: replay.devPct, samples: seam.samples.rerun },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 10 — V5-03:436
    it(rowTitle('V5-03:436', SENTENCES['V5-03:436'], 'driven: timed bench child pair via /usr/bin/time -l + report env (explicit platform, mode, configuration, policy coverage boundaries)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:436';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('boundaries of platform, mode, configuration, and policy coverage explicit'), 'sentence clauses present');
      const base = await baselineDrive();
      const variant = await variantDrive();
      const timed = await timeGateDrive();
      must(base.report.env.node === process.version && base.report.env.os === process.platform && base.report.env.arch === process.arch, 'platform boundary recorded from the real child run');
      must(timed.baselineChild.maxRssBytes > 0 && timed.variantChild.maxRssBytes > 0 && timed.resourceClaim.metrics.length === 3, 'child resource measurement boundary explicit (RSS bytes + user/sys CPU)');
      must(timed.resourceClaim.status === 'measured', 'resource coverage measured, not assumed');
      must(variant.report.policy.promotion.profile.version === 1 && variant.report.policy.promotion.profile.fallback === 'foreground', 'policy boundary explicit (promotion profile + fallback)');
      must(variant.report.comparable === true && variant.report.runs === 9, 'configuration boundary explicit (9-run comparable mode)');
      const p = writeArtifact(item, {
        coverage: {
          covers: ['darwin child measurement via /usr/bin/time -l (RSS bytes, CPU seconds)', 'in-process decision seam with stub gateway client (no network)', '9-run comparable bench pair on this host', 'promotion policy profile g6-promotion'],
          excludes: ['other OS/arch hosts', 'live gateway provider calls', 'token metering (tokens recorded UNKNOWN)'],
          platform: { node: base.report.env.node, os: base.report.env.os, arch: base.report.env.arch, fs: base.report.env.fs, host: HOST_ID },
          mode: { runs: base.report.runs, comparable: variant.report.comparable },
          policy: variant.report.policy.promotion,
        },
        childResources: { baseline: timed.baselineChild, variant: timed.variantChild },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });
  });
}

if (IN_TEST) registerSuite();
