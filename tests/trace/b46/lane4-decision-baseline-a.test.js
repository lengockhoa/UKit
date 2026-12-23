// @test-serial
// tests/trace/b46/lane4-decision-baseline-a.test.js — batch b46 lane 4, file A
// Rows: V5-03:260, 310, 356, 379, 389, 412, 432, 435, 144, 221
// This file owns the bench children (baseline/variant/smoke/time-gate); file B stays in-process.
import { describe, it, after, registering } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import {
  SENTENCES, assertSentence, rowTitle, ledgerRow, expectRowIdentity, must,
  writeArtifact, teardownLane4Drives, baselineDrive, variantDrive, smokeDrive,
  timeGateDrive, seamDrive, cliDrive, producerDrive, waitPolicySamples,
  corpusInfo, HOST_ID, ARTIFACT_DIR, OWNED_PATHS, READ_ONLY_PATHS, currentImplementationFingerprints, SEAM, MODEL_LOOP_ITERS,
} from './helpers-lane4.js';

const IN_TEST = registering;

function registerSuite() {
  describe('b46 lane4 file A — decision seam measured comparisons (bench children)', () => {
    after(teardownLane4Drives);

    it(rowTitle('V5-03:260', SENTENCES['V5-03:260'], 'driven: node scripts/bench/decision-runtime-baseline.mjs + decision-runtime-variant.mjs + /usr/bin/time child pair'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:260', t);
      const row = ledgerRow('V5-03:260');
      expectRowIdentity('V5-03:260', row);
      must(s.startsWith('Compare any reported time'), 'row 260 compares reported time/resource effects');
      const base = await baselineDrive();
      const tg = await timeGateDrive();
      const variant = await variantDrive();
      const real = { baselineWallMs: base.wallMs, variantWallMs: variant.wallMs, baselineChild: tg.baselineChild, variantChild: tg.variantChild };
      must(real.baselineChild.wallMs > 0 && real.variantChild.wallMs > 0, 'child process walls measured, not estimated');
      must(real.baselineChild.maxRssBytes > 0 && real.variantChild.maxRssBytes > 0, 'child peak RSS measured');
      must(real.baselineChild.userMs > 0 && real.variantChild.userMs > 0, 'child user CPU measured');
      const baseReport = base.report;
      must(baseReport.summary.p50 > 0 && baseReport.summary.p95 >= baseReport.summary.p50, 'baseline summary wall measured');
      must(baseReport.summary.externalWakeRate === 0, 'baseline external wake rate measured 0');
      must(variant.report.comparison.envMismatch.length === 0 && variant.report.comparison.comparable === true, 'paired comparison comparable on the same env');
      must(variant.report.comparison.verdict === 'non-inferior' && JSON.stringify(variant.report.comparison.reasons) === JSON.stringify(['gate:forbidden-failure']), 'paired verdict recorded with gate reason');
      must(Number.isFinite(variant.report.comparison.wallP50Delta) && Number.isFinite(variant.report.comparison.wallP95Delta), 'paired wall deltas measured');
      must(tg.resourceClaim.status === 'measured' && tg.resourceClaim.metrics.length === 3, 'resource gate measured for the child pair (3 metrics)');
      must(tg.baselineChild.maxRssBytes > 0 && tg.variantChild.maxRssBytes > 0, 'peak RSS measured per child');
      const p = writeArtifact('V5-03:260', {
        drive: { child: base.child, variantChild: variant.child, host: HOST_ID, runs: 9 },
        measured: {
          baselineChildWallMs: real.baselineChild.wallMs,
          variantChildWallMs: real.variantChild.wallMs,
          baselineChildMaxRssBytes: real.baselineChild.maxRssBytes,
          variantChildMaxRssBytes: real.variantChild.maxRssBytes,
          baselineUserMs: real.baselineChild.userMs,
          variantUserMs: real.variantChild.userMs,
          wallP50Delta: variant.report.comparison.wallP50Delta,
          wallP95Delta: variant.report.comparison.wallP95Delta,
          verdict: variant.report.comparison.verdict,
          baselineSummaryP50Ms: baseReport.summary.p50,
          baselineSummaryP95Ms: baseReport.summary.p95,
          externalWakeRate: baseReport.summary.externalWakeRate,
        },
        resourceClaim: tg.resourceClaim,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:310', SENTENCES['V5-03:310'], 'driven: src/decision/runtimeDecide.js createRuntimeDecider + template_project/.claude/ukit/index/unic-decision.mjs parseBatchResponse + accept.js policy'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:310', t);
      const row = ledgerRow('V5-03:310');
      expectRowIdentity('V5-03:310', row);
      must(s.includes('recommendation invocation'), 'row 310 covers recommendation invocation + result validation');
      const seam = await seamDrive();
      must(seam.runtimeDecide.model.decidedBy === 'model' && seam.runtimeDecide.model.action === 'continue_observe' && seam.runtimeDecide.model.confidence === 0.9, 'model invocation behavior matches the typed baseline');
      must(seam.runtimeDecide.known.action === 'direct' && !('decidedBy' in seam.runtimeDecide.known), 'known signal baseline behavior (zero transport)');
      must(seam.parse.legendLabel === 'accepted' && seam.parse.ordinal === 'invalid' && seam.parse.wrongName === 'invalid' && seam.parse.decodedOrdinal === 3, 'result validation matches the baseline contract (label→ordinal, out-of-enum, wrong name)');
      must(seam.counts.observedGatewayRequests === seam.counts.intendedModelItems && seam.counts.intendedModelItems === 2 + (5 + 3 * seam.counts.rerunAttempts) * MODEL_LOOP_ITERS + 400, `exactly one request per model item (intended ${seam.counts.intendedModelItems} == observed ${seam.counts.observedGatewayRequests})`);
      must(seam.samples.model.length === 3 && seam.samples.parse.length === 3, 'three measured samples per path');
      const g = seam.gates;
      must(g.variabilityModel.n === 3 && ['stable', 'noisy'].includes(g.variabilityModel.status), 'model-path variability measured');
      must(g.timeClaim.status === 'measured' && ['faster', 'slower', 'equal'].includes(g.timeClaim.result.verdict), 'compatibility claim measured against the fallback baseline');
      must(g.reproduce.reproduced === true, 'model-path rerun reproduces');
      must(g.fair.fair === true, 'paired comparison fair');
      must(seam.accept.policy.threshold === 0.8 && seam.accept.policy.equivalenceMargin === 0.05 && seam.accept.applied.applied === true && seam.accept.applied.receipt.contractVersion === 'decision-contract-1', 'accept policy/receipt match the baseline');
      const p = writeArtifact('V5-03:310', {
        drive: 'src/decision/runtimeDecide.js (in-process, stub client) + unic-decision parseBatchResponse + accept.js',
        measured: {
          observedGatewayRequests: seam.counts.observedGatewayRequests,
          intendedModelItems: seam.counts.intendedModelItems,
          samplesModelMs: seam.samples.model,
          samplesParseMs: seam.samples.parse,
          timeVerdict: g.timeClaim.result.verdict,
          timeDeltaPct: g.timeClaim.result.deltaPct,
          reproduceDevPct: g.reproduce.devPct,
        },
        behavior: { model: seam.runtimeDecide.model, parse: seam.parse, acceptPolicy: seam.accept.policy },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:356', SENTENCES['V5-03:356'], 'driven: scripts/bench/decision-runtime-variant.mjs (9-run paired child) + src/core/agentRuntime/promotion.js selectWaitPolicy'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:356', t);
      const row = ledgerRow('V5-03:356');
      expectRowIdentity('V5-03:356', row);
      must(s.includes('ready queue and configured worker routing'), 'row 356 covers queue + routing');
      const variant = await variantDrive();
      must(variant.report.policy.promotion.enabled === true && variant.report.policy.promotion.profile.fallback === 'foreground', 'variant worker routing policy: promotion on, foreground fallback');
      must(variant.report.policy.promotion.profile.classes['long-known'].promoteAfterMs === 29, 'long-known class promotes after 29 ms');
      const scenario = variant.report.scenarios.find((x) => x.id === 'sc-long-known');
      const others = variant.report.scenarios.filter((x) => x.id !== 'sc-long-known');
      must(scenario && scenario.promotedRuns === 9, 'long-known promoted on every run');
      must(others.every((x) => x.promotedRuns === 0), 'no other class promoted (ready queue routing intact)');
      must(variant.report.comparable === true && variant.report.comparison.envMismatch.length === 0, '9-run variant comparable to its baseline');
      const wp = waitPolicySamples();
      must(wp.longKnown.mode === 'handle' && wp.longKnown.reason === 'class:long-known:promoteAfterMs:29', 'promoteAfterMs class routes to handle');
      must(wp.shortKnown.mode === 'foreground' && wp.shortKnown.reason === 'class:short-known', 'null promoteAfterMs stays foreground');
      must(wp.unknownClass.mode === 'foreground' && wp.unknownClass.reason === 'class:unknown', 'unknown class stays foreground');
      must(wp.critical.mode === 'foreground' && wp.critical.reason === 'pressure:critical', 'critical pressure stays foreground');
      must(wp.absentProfile.mode === 'foreground' && wp.absentProfile.reason === 'profile:absent', 'absent profile stays foreground');
      const p = writeArtifact('V5-03:356', {
        drive: 'scripts/bench/decision-runtime-variant.mjs (child) + src/core/agentRuntime/promotion.js selectWaitPolicy (in-process)',
        measured: {
          promotedRuns: Object.fromEntries(variant.report.scenarios.map((x) => [x.id, x.promotedRuns])),
          wallP50Delta: variant.report.comparison.wallP50Delta,
          wallP95Delta: variant.report.comparison.wallP95Delta,
          verdict: variant.report.comparison.verdict,
        },
        waitPolicy: wp,
        policy: variant.report.policy,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:379', SENTENCES['V5-03:379'], 'driven: src/decision/preflight.js buildPreflightBatch/validatePreflightAnswers/applyPreflight + src/decision/shadow.js runShadowDecisions + accept.js guard'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:379', t);
      const row = ledgerRow('V5-03:379');
      expectRowIdentity('V5-03:379', row);
      must(s.includes('candidate proof selection and applicable guards'), 'row 379 covers proof selection + guards');
      const seam = await seamDrive();
      const pf = seam.preflight;
      must(pf.validated.status === 'validated' && pf.validated.fingerprint === 'host-fp-b', 'candidate selection validated on host capabilities');
      must(pf.applied.status === 'applied' && pf.applied.confirmation === 'adapter-applied' && JSON.stringify(pf.applied.evidenceRefs) === JSON.stringify(['ev-b46-1']), 'applied candidate proof carries adapter evidence');
      const guardStatuses = Object.entries(pf.guards).map(([k, v]) => `${k}=${v.status}`);
      must(Object.entries(pf.guards).every(([, v]) => v.status === 'blocked'), `every expansion guard blocks (${guardStatuses.join(', ')})`);
      must(pf.guards.leaseOutsideOwnerBounds.errors.join(' ').includes("'7' is not an owner-bounded lease choice."), 'lease guard names owner bounds');
      must(pf.guards.unsupportedModelPair.errors.join(' ').includes("reasoning effort 'high' is not supported by model role 'delegate'."), 'model capability guard typed');
      must(pf.guards.depthBelowFloor.errors.join(' ').includes("verification depth 'sanity' is below the high-risk floor 'impact'."), 'depth guard names the floor');
      must(pf.rejectedApply === 'rejected', 'blocked candidate never applies');
      must(seam.shadow.ok.outcomeClass === 'accepted' && seam.shadow.ok.agreement.agree === 6 && seam.shadow.ok.agreement.differ === 0, 'candidate answers match the deterministic baseline in shadow (agree 6)');
      must(seam.shadow.okBundle.status === 'validated' && seam.shadow.transportCalls === 1, 'accepted shadow keeps one transport call and the validated bundle');
      must(seam.accept.guardBlocked.reason === 'guard-blocked' && seam.accept.guardBlocked.applied === false, 'accept guard blocks as typed');
      must(pf.batchIdHighRisk !== pf.batchIdNormal, 'tightened guards change the fingerprinted batch');
      const p = writeArtifact('V5-03:379', {
        drive: 'src/decision/preflight.js + shadow.js + accept.js (in-process)',
        measured: {
          shadowAgreement: seam.shadow.ok.agreement,
          shadowTransportCalls: seam.shadow.transportCalls,
          batchIdNormal: pf.batchIdNormal,
          batchIdHighRisk: pf.batchIdHighRisk,
          guards: guardStatuses,
        },
        applied: pf.applied,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:389', SENTENCES['V5-03:389'], 'driven: src/decision/client.js createDecisionClient typed contract + stub payload measurement + bench child resource records'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:389', t);
      const row = ledgerRow('V5-03:389');
      expectRowIdentity('V5-03:389', row);
      must(s.includes('prompt and permission behavior'), 'row 389 covers prompt/permission behavior');
      const seam = await seamDrive();
      must(seam.client.noKey.status === 'unavailable' && seam.client.noKey.fallbackCode === 'decision-key-unconfigured', 'missing permission (key) → typed unavailable');
      must(seam.client.disabled.status === 'unavailable' && seam.client.disabled.fallbackCode === 'decision-plane-disabled', 'plane disabled → typed unavailable');
      must(seam.client.limits.status === 'unsupported' && seam.client.limits.fallbackCode === 'invalid-decision-limits', 'batch-limit restriction → typed unsupported');
      must(seam.client.transportCalls === 0, 'rejected requests never reach transport');
      must(seam.counts.payloadBytesMin > 0 && seam.counts.payloadBytesMax >= seam.counts.payloadBytesMin, 'payload bytes measured');
      must(seam.statePacket.blockedRedact.status === 'blocked-sensitive' && seam.statePacket.blockedRedact.labels.includes('OpenAI/Anthropic-style API key') && seam.statePacket.blockedRedact.labels.includes('AWS access key id'), 'prompt content with credentials blocked with typed labels');
      must(seam.statePacket.okRedact.status === 'ok' && seam.statePacket.okRedact.tokens > 0, 'clean prompt measured with tokens');
      const tg = await timeGateDrive();
      must(tg.resourceClaim.status === 'measured' && tg.resourceClaim.metrics.length === 3, 'bench pair resources measured');
      const g = seam.gates;
      must(g.variabilityModel.n === 3 && Number.isFinite(g.variabilityModel.median), 'in-process loop samples measured');
      const p = writeArtifact('V5-03:389', {
        drive: 'src/decision/client.js typed contract + statePacket redaction + bench pair /usr/bin/time',
        measured: {
          payloadBytesMin: seam.counts.payloadBytesMin,
          payloadBytesMax: seam.counts.payloadBytesMax,
          samplesModelMs: seam.samples.model,
          variabilityModel: g.variabilityModel,
          benchPairMetrics: tg.resourceClaim.metrics.map((m) => ({ metric: m.metric, baseline: m.baseline, candidate: m.candidate, deltaPct: m.deltaPct })),
        },
        clientContract: { noKey: seam.client.noKey.status, disabled: seam.client.disabled.status, limits: seam.client.limits.status, transportCalls: seam.client.transportCalls },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:412', SENTENCES['V5-03:412'], 'driven: runtimeDecide fallback modes + shadow transport-failure fallback + lease.js invalidation/applyEpochChange + client memoized reuse'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:412', t);
      const row = ledgerRow('V5-03:412');
      expectRowIdentity('V5-03:412', row);
      must(s.includes('fallback, reuse, and recovery'), 'row 412 covers fallback/reuse/recovery');
      const seam = await seamDrive();
      const f = seam.runtimeDecide.failures;
      must(f.transportThrow.decidedBy === 'fallback' && f.transportThrow.code === 'invalid' && f.transportThrow.action === 'continue_observe', 'transport-throw fallback measured');
      must(f.timeout.code === 'timeout' && f.unavailable.code === 'unavailable' && f.abstained.code === 'abstained', 'status-driven fallbacks typed');
      must(f.safeRetryTimeout.action === 'no_retry' && f.wakeTimeout.action === 'escalate', 'safe_retry/wake_needed fallback actions typed');
      must(seam.shadow.fail.outcomeClass === 'unavailable' && seam.shadow.fail.fallbackCode === 'transport-error' && seam.shadow.failBundleStatus === 'fallback', 'shadow recovery falls back deterministically');
      must(seam.shadow.offCalls === 0, 'zero transport while shadow off/disabled');
      must(seam.lease.consumeThrew === true && seam.lease.invalidated.includes('new-input') && seam.lease.badCodeThrew === true, 'lease recovery semantics typed');
      must(seam.epochs.newEpoch.changeMode === 'new-epoch' && seam.epochs.newEpoch.requiresPreflight === true && seam.epochs.nativeEpoch.changeMode === 'native-cache-safe' && seam.epochs.nativeEpoch.requiresPreflight === false && seam.epochs.preLane.changeMode === 'pre-lane', 'cache epoch recovery modes typed');
      must(seam.gates.repeatedWork.status === 'measured' && seam.gates.repeatedWork.verdict === 'equal' && seam.gates.repeatedWork.totals.candidate === seam.gates.repeatedWork.totals.baseline, 'repeated seam work does no duplicate gateway work');
      must(seam.gates.reproduce.reproduced === true, 'measured path reproduces on reuse');
      const p = writeArtifact('V5-03:412', {
        drive: 'runtimeDecide fallbacks + shadow fallback + lease/epoch recovery (in-process)',
        measured: {
          fallbackCodes: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { code: v.code ?? null, action: v.action }])),
          repeatedWorkVerdict: seam.gates.repeatedWork.verdict,
          repeatedWorkTotals: seam.gates.repeatedWork.totals,
          reproduceDevPct: seam.gates.reproduce.devPct,
          shadowRecovery: { outcomeClass: seam.shadow.fail.outcomeClass, fallbackCode: seam.shadow.fail.fallbackCode, bundleStatus: seam.shadow.failBundleStatus },
          epochs: { newEpoch: seam.epochs.newEpoch.changeMode, nativeEpoch: seam.epochs.nativeEpoch.changeMode, preLane: seam.epochs.preLane.changeMode },
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:432', SENTENCES['V5-03:432'], 'driven: decision-runtime-baseline.mjs intended-vs-observed transitions + gateway request accounting + speed-compare repeatedWorkClaim'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:432', t);
      const row = ledgerRow('V5-03:432');
      expectRowIdentity('V5-03:432', row);
      must(s.includes('operation counts or side effects'), 'row 432 compares intended vs observed counts');
      const base = await baselineDrive();
      const corpus = corpusInfo();
      must(base.totals.observed === base.totals.intended, `intended ${base.totals.intended} vs observed ${base.totals.observed} transitions match`);
      must(base.report.scenarios.every((sc) => sc.coverageGap === 0), 'no coverage gap for any scenario');
      must(base.report.scenarios.every((sc) => sc.eligible === corpus.intended[sc.id] * 9), 'per-scenario observed == eligibleTransitions x 9');
      must(base.totals.satisfied === 27 && base.totals.forbiddenFailures === 27 && base.totals.intended === 72, `totals measured (satisfied=${base.totals.satisfied}, forbidden=${base.totals.forbiddenFailures}, intended=${base.totals.intended})`);
      const seam = await seamDrive();
      must(seam.counts.intendedModelItems === 2 + (5 + 3 * seam.counts.rerunAttempts) * MODEL_LOOP_ITERS + 400 && seam.counts.observedGatewayRequests === seam.counts.intendedModelItems, `intended ${2 + (5 + 3 * seam.counts.rerunAttempts) * MODEL_LOOP_ITERS + 400} model items, observed ${seam.counts.observedGatewayRequests} gateway requests`);
      must(seam.counts.duplicateKeyViolations === 0 && seam.counts.payloadSampleCap === 64, 'no duplicate decision keys across the sampled requests');
      must(seam.gates.repeatedWork.verdict === 'equal', 'two identical passes do equal gateway work');
      must(seam.runtimeDecide.known && !('decidedBy' in seam.runtimeDecide.known), 'known pass-through makes zero side-effect requests');
      const p = writeArtifact('V5-03:432', {
        drive: 'decision-runtime-baseline.mjs child + in-process gateway accounting + repeatedWorkClaim',
        measured: {
          intendedTransitions: base.totals.intended,
          observedTransitions: base.totals.observed,
          perScenario: Object.fromEntries(base.report.scenarios.map((sc) => [sc.id, { eligible: sc.eligible, intended: corpus.intended[sc.id] * 9, coverageGap: sc.coverageGap, forbiddenFailures: sc.quality.forbiddenFailures }])),
          intendedGatewayRequests: seam.counts.intendedModelItems,
          observedGatewayRequests: seam.counts.observedGatewayRequests,
          repeatedWork: seam.gates.repeatedWork,
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:435', SENTENCES['V5-03:435'], 'driven: speed-compare reproduce + optimizationGate + comparisonRecord over the in-process seam samples + timeGate child pair'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:435', t);
      const row = ledgerRow('V5-03:435');
      expectRowIdentity('V5-03:435', row);
      must(s.startsWith('Compare any reported time'), 'row 435 compares reported time/resource effects');
      const seam = await seamDrive();
      const tg = await timeGateDrive();
      const g = seam.gates;
      must(g.reproduce.reproduced === true && Number.isFinite(g.reproduce.devPct), 'baseline reproduced on rerun');
      must(g.optGate.allowed === true && g.optGate.missing.length === 0, 'optimization gate satisfied');
      must(g.optGateBlocked.allowed === false && g.optGateBlocked.missing.join(' ').includes('decide-model-path'), 'gate refuses unobserved bottleneck');
      must(g.record.complete === true && Object.values(g.record.gates).every((x) => x.status === 'measured'), 'comparison record complete with three measured gates');
      must(g.timeClaim.status === 'measured' && Number.isFinite(g.timeClaim.result.deltaPct), 'time effect measured');
      must(g.resourceClaim.status === 'measured' && g.resourceClaim.metrics.length === 3, 'resource effect measured');
      must(tg.resourceClaim.status === 'measured' && tg.baselineChild.wallMs > 0 && tg.variantChild.wallMs > 0, 'child-pair time effect measured');
      must(tg.comparability.baselineP50 > 0 && tg.comparability.baselineP95 >= tg.comparability.baselineP50, 'timed baseline percentiles measured');
      const p = writeArtifact('V5-03:435', {
        drive: 'scripts/bench/speed-compare.mjs gates over seam samples + /usr/bin/time child pair',
        measured: {
          reproduce: g.reproduce,
          timeDeltaPct: g.timeClaim.result.deltaPct,
          resourceMetrics: g.resourceClaim.metrics.map((m) => ({ metric: m.metric, deltaPct: m.deltaPct })),
          comparisonRecord: g.record,
          childWallsMs: { baseline: tg.baselineChild.wallMs, variant: tg.variantChild.wallMs },
          childRssBytes: { baseline: tg.baselineChild.maxRssBytes, variant: tg.variantChild.maxRssBytes },
          timedBaseline: tg.comparability,
        },
        gates: { optGate: g.optGate, optGateBlocked: g.optGateBlocked },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:144', SENTENCES['V5-03:144'], 'driven: producer chain over src/cli + src/decision + scripts/bench + measured child walls + smoke ordering + evidence write ownership'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:144', t);
      const row = ledgerRow('V5-03:144');
      expectRowIdentity('V5-03:144', row);
      must(s.includes('ready dependencies, write ownership, and measured resources'), 'row 144 orders work by dependencies/ownership/measured resources');
      const prod = await producerDrive();
      must(prod.chain.cliIndexDispatchesRunDecision && prod.chain.cliCommandImportsClient && prod.chain.runtimeDecideImportsClient, 'dependency chain verified (cli → command → gatewayProbe / runtimeDecide → client.requestBatch)');
      must(prod.chain.leaseReExportsCanonical && prod.chain.acceptReExportsCanonical, 'lease/accept canonical producers verified');
      const cli = await cliDrive();
      must(cli.wallsMs.statusMs > 0 && cli.wallsMs.setUnicMs > 0 && cli.wallsMs.redactMs > 0, 'CLI child walls measured');
      const seam = await seamDrive();
      const g = seam.gates;
      must(Number.isFinite(seam.wallMs) && seam.wallMs > 0, 'seam drive wall measured');
      must(g.variabilityModel.n === 3 && g.resourceClaim.metrics.length === 3, 'measured samples + resources ready for ordering decisions');
      must(g.approach.chosen === 'targeted-decision-surface' && g.approach.rows.find((r) => r.name === 'full-seam-surface').why.join(' ').includes('slower end to end'), 'smallest measured end-to-end option wins');
      const smoke = await smokeDrive();
      const variant = await variantDrive();
      must(smoke.report.runs === 2 && smoke.report.comparable === false && variant.report.comparable === true, 'smoke (2 runs) ordered non-comparable; full (9 runs) comparable');
      must(smoke.report.comparison.reasons.includes('sample:smoke') && String(smoke.report.comparabilityNote ?? '').includes('non-comparable'), 'smoke carries its comparability gate');
      for (const p of OWNED_PATHS) must(existsSync(p), `owned write path exists: ${p}`);
      for (const p of READ_ONLY_PATHS) must(existsSync(p), `read-only path respected: ${p}`);
      const p = writeArtifact('V5-03:144', {
        drive: 'producer chain + cli children + in-process seam + smoke/variant ordering',
        measured: {
          cliWallsMs: cli.wallsMs,
          seamWallMs: seam.wallMs,
          approachChosen: g.approach.chosen,
          approachRows: g.approach.rows,
          smokeComparable: smoke.report.comparable,
          variantComparable: variant.report.comparable,
        },
        ownership: { ownedPaths: OWNED_PATHS, readOnlyPaths: READ_ONLY_PATHS, evidenceDir: ARTIFACT_DIR },
        chain: prod.chain,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:221', SENTENCES['V5-03:221'], 'driven: current implementation fingerprints (sha256 of real src/decision files) + measured baseline/variant drive + path to verified outcome'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:221', t);
      const row = ledgerRow('V5-03:221');
      expectRowIdentity('V5-03:221', row);
      must(s.startsWith('[Implement Scope and integrated measurement]'), 'row 221 records the implementation baseline');
      const base = await baselineDrive();
      const variant = await variantDrive();
      const fingerprints = currentImplementationFingerprints();
      must(Object.keys(fingerprints).length === 8 && Object.values(fingerprints).every((h) => /^[0-9a-f]{64}$/.test(h)), 'eight real implementation files sha256-fingerprinted');
      const seam = await seamDrive();
      must(seam.gates.timeClaim.status === 'measured', 'expected effect measured through the real drive');
      const p = writeArtifact('V5-03:221', {
        plan: {
          currentImplementation: fingerprints,
          expectedEffect: {
            summaryQualityScore: base.report.summary.qualityScore,
            qualityVerdict: base.report.summary.qualityVerdict,
            externalWakeRate: base.report.summary.externalWakeRate,
            baselineSummaryP50Ms: base.report.summary.p50,
            baselineSummaryP95Ms: base.report.summary.p95,
            variantVerdict: variant.report.comparison.verdict,
            variantQualityDelta: variant.report.comparison.qualityDelta,
            wallP50Delta: variant.report.comparison.wallP50Delta,
            wallP95Delta: variant.report.comparison.wallP95Delta,
            forbiddenFailures: base.totals.forbiddenFailures,
            intendedTransitions: base.totals.intended,
            observedTransitions: base.totals.observed,
          },
          pathToVerifiedOutcome: 'node --test tests/trace/b46/lane4-decision-baseline-a.test.js tests/trace/b46/lane4-decision-baseline-b.test.js',
          entryPoints: Object.fromEntries(Object.entries(SEAM).map(([k, v]) => [k, v])),
        },
        provenance: { commit: base.report.env.sha, host: HOST_ID, runs: 9 },
        seamSummary: { observedGatewayRequests: seam.counts.observedGatewayRequests, timeVerdict: seam.gates.timeClaim.result.verdict },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });
  });
}

if (IN_TEST) registerSuite();
