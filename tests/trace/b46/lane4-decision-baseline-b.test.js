// @test-serial
// tests/trace/b46/lane4-decision-baseline-b.test.js — batch b46 lane 4, file B
// Rows: V5-03:226, 227, 228, 230, 231, 232, 233, 234, 235, 236
// In-process + CLI children only (no bench children — file A owns those).
import { describe, it, after, registering } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import {
  SENTENCES, assertSentence, rowTitle, ledgerRow, expectRowIdentity, must,
  writeArtifact, teardownLane4Drives, seamDrive, cliDrive, producerDrive, baselineDrive,
  corpusInfo, HOST_ID, ARTIFACT_DIR, OWNED_PATHS, READ_ONLY_PATHS, gitCommit, SEAM,
} from './helpers-lane4.js';

const IN_TEST = registering;

function registerSuite() {
  describe('b46 lane4 file B — decision seam ownership, handoff, guards (in-process)', () => {
    after(teardownLane4Drives);

    it(rowTitle('V5-03:226', SENTENCES['V5-03:226'], 'driven: bin/ukit decision --status children over temp HOME + src/decision/client.js typed controls + statePacket budget + canonical re-exports'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:226', t);
      const row = ledgerRow('V5-03:226');
      expectRowIdentity('V5-03:226', row);
      must(s.includes('Preserve existing service controls, compute restrictions, and path ownership'), 'row 226 preserves controls/restrictions/ownership');
      const cli = await cliDrive();
      must(cli.status.baseUrl === 'https://openai.unicjsc.com' && cli.status.baseUrlSource === 'default', 'default UNIC gateway control preserved');
      must(cli.redaction.apiKey === null && cli.redaction.echoed === false, 'credential control preserved (never echoed)');
      must(existsSync(cli.gatewayWritten), 'gateway template file written by --set-unic');
      const seam = await seamDrive();
      must(seam.client.noKey.fallbackCode === 'decision-key-unconfigured' && seam.client.disabled.fallbackCode === 'decision-plane-disabled' && seam.client.limits.fallbackCode === 'invalid-decision-limits', 'typed service controls preserved');
      must(seam.client.limits.status === 'unsupported' && seam.client.transportCalls === 0, 'compute restriction enforced before transport');
      must(seam.statePacket.dropped === true && seam.statePacket.budgetThrewCode === 'state-too-large', 'state packet allowlist + budget control preserved');
      must(seam.preflight.guards.leaseOutsideOwnerBounds.errors.join(' ').includes("'7' is not an owner-bounded lease choice."), 'owner-bounded lease control preserved');
      const prod = await producerDrive();
      must(prod.chain.leaseReExportsCanonical && prod.chain.acceptReExportsCanonical, 'path ownership: lease/accept re-export the canonical producers');
      for (const p of OWNED_PATHS) must(existsSync(p), `owned path intact: ${p}`);
      for (const p of READ_ONLY_PATHS) must(existsSync(p), `read-only path intact: ${p}`);
      const p = writeArtifact('V5-03:226', {
        drive: 'bin/ukit decision --status/--set-unic children + client/statePacket/preflight controls (in-process)',
        measured: {
          gatewayDefaults: cli.status,
          redaction: cli.redaction,
          clientControls: { noKey: seam.client.noKey.fallbackCode, disabled: seam.client.disabled.fallbackCode, limits: seam.client.limits.fallbackCode, transportCalls: seam.client.transportCalls },
          stateBudgetCode: seam.statePacket.budgetThrewCode,
        },
        ownership: { ownedPaths: OWNED_PATHS, readOnlyPaths: READ_ONLY_PATHS, canonical: { lease: SEAM.leaseCanonical, accept: SEAM.acceptCanonical } },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:227', SENTENCES['V5-03:227'], 'driven: accept.js decideAcceptance applied receipt + shadow.js accepted receipt + preflight adapter-applied evidence + evidence artifact round-trip'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:227', t);
      const row = ledgerRow('V5-03:227');
      expectRowIdentity('V5-03:227', row);
      must(s.includes('Carry verified decision evidence through final integrated acceptance'), 'row 227 carries verified evidence through acceptance');
      const seam = await seamDrive();
      const acc = seam.accept.applied;
      must(acc.applied === true && acc.value === 'feature' && acc.receipt.receiptVersion === 1 && acc.receipt.threshold === 0.8 && acc.receipt.contractVersion === 'decision-contract-1', 'accepted decision carries its typed receipt');
      must(acc.receipt.eligibility.source === 'model' && acc.receipt.eligibility.inCandidates === true, 'acceptance evidence names its eligibility source');
      must(seam.shadow.ok.outcomeClass === 'accepted' && seam.shadow.ok.agreement.differ === 0 && seam.shadow.ok.stage === 'canary', 'shadow acceptance receipt recorded');
      must(seam.preflight.applied.status === 'applied' && JSON.stringify(seam.preflight.applied.evidenceRefs) === JSON.stringify(['ev-b46-1']) && seam.preflight.applied.hostContextFingerprint === 'ctx-fp-b46', 'preflight acceptance carries adapter evidence refs + context fingerprint');
      const g = seam.gates;
      must(g.record.complete === true && Object.values(g.record.gates).every((x) => x.status === 'measured'), 'integrated comparison record complete (evidence measured, not claimed)');
      must(g.reproduce.reproduced === true, 'measured evidence reproduces');
      const p = writeArtifact('V5-03:227', {
        drive: 'accept.js + shadow.js + preflight.js + speed-compare gates (in-process)',
        measured: {
          acceptReceipt: acc.receipt,
          shadowReceipt: seam.shadow.ok,
          preflightReceipt: seam.preflight.applied,
          comparisonRecordComplete: g.record.complete,
          gates: Object.fromEntries(Object.entries(g.record.gates).map(([k, v]) => [k, v.status])),
          reproduceDevPct: g.reproduce.devPct,
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
      const reRead = JSON.parse(readFileSync(p, 'utf8'));
      must(reRead.item === 'V5-03:227' && reRead.commit === gitCommit() && reRead.measured.acceptReceipt.threshold === 0.8, 'artifact round-trips from disk with commit + receipt');
    });

    it(rowTitle('V5-03:228', SENTENCES['V5-03:228'], 'driven: lease.js invalidateLease codes + applyEpochChange modes + differing preflight batchIds + statePacket budget throw'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:228', t);
      const row = ledgerRow('V5-03:228');
      expectRowIdentity('V5-03:228', row);
      must(s.includes('could invalidate correct task effects'), 'row 228 enumerates invalidation paths');
      const seam = await seamDrive();
      must(seam.lease.invalidated.includes('new-input') && seam.lease.badCodeThrew === true, 'unknown invalidation code rejected');
      must(seam.epochs.newEpoch.changeMode === 'new-epoch' && seam.epochs.newEpoch.requiresPreflight === true && seam.epochs.newEpoch.closedEpoch.status === 'closed', 'unverified change closes the epoch and requires preflight');
      must(seam.epochs.nativeEpoch.changeMode === 'native-cache-safe' && seam.epochs.nativeEpoch.requiresPreflight === false && seam.epochs.preLane.changeMode === 'pre-lane' && seam.epochs.preLane.requiresPreflight === true, 'epoch modes cover native-safe and pre-lane');
      must(seam.preflight.batchIdHighRisk !== seam.preflight.batchIdNormal, 'requirement change (risk floor) → different fingerprinted batch');
      must(seam.statePacket.budgetThrewCode === 'state-too-large', 'environment change (oversized state) → typed invalidation');
      must(seam.client.noKey.fallbackCode === 'decision-key-unconfigured', 'missing capability → typed unavailable');
      must(seam.gates.repeatedWork.verdict === 'equal' && seam.gates.repeatedWork.status === 'measured', 'repeat decisions measured with no duplicate side effects');
      must(seam.accept.lowConfidence.reason === 'low-confidence' && seam.accept.uncalibrated.reason === 'uncalibrated' && seam.accept.guardBlocked.reason === 'guard-blocked', 'decision-level invalidation reasons typed');
      const p = writeArtifact('V5-03:228', {
        drive: 'lease.js + epochs + preflight batchIds + statePacket + accept reasons (in-process)',
        measured: {
          invalidationCodes: seam.lease.invalidated,
          epochModes: { newEpoch: seam.epochs.newEpoch, nativeEpoch: seam.epochs.nativeEpoch, preLane: seam.epochs.preLane },
          batchIdNormal: seam.preflight.batchIdNormal,
          batchIdHighRisk: seam.preflight.batchIdHighRisk,
          stateBudgetCode: seam.statePacket.budgetThrewCode,
          acceptReasons: { lowConfidence: seam.accept.lowConfidence.reason, uncalibrated: seam.accept.uncalibrated.reason, guardBlocked: seam.accept.guardBlocked.reason },
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:230', SENTENCES['V5-03:230'], 'driven: preflight applyPreflight receipts + guard error strings + inactive-lease consumeLease throw + evidence artifact receipts'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:230', t);
      const row = ledgerRow('V5-03:230');
      expectRowIdentity('V5-03:230', row);
      must(s.includes('hands off a verified result or precise outstanding prerequisite'), 'row 230 covers verified handoff vs precise prerequisite');
      const seam = await seamDrive();
      must(seam.preflight.applied.status === 'applied' && seam.preflight.applied.confirmation === 'adapter-applied' && JSON.stringify(seam.preflight.applied.evidenceRefs) === JSON.stringify(['ev-b46-1']), 'verified result hands off with a typed receipt + evidence refs');
      must(seam.preflight.fallbackApplied.status === 'applied' && seam.preflight.fallbackApplied.confirmation === 'fallback-applied', 'fallback hands off with its own typed confirmation');
      must(seam.preflight.noAck.status === 'rejected' && seam.preflight.noAck.confirmation === null, 'missing host ack hands off rejection, never half-applied');
      must(seam.preflight.rejectedApply === 'rejected', 'blocked bundle hands off rejection');
      must(seam.preflight.guards.missingAnswer.errors.join(' ').includes('preflight.execution-lane.v1: missing answer.'), 'precise prerequisite named: missing answer');
      must(seam.preflight.guards.unsupportedModelPair.errors.join(' ').includes("reasoning effort 'high' is not supported by model role 'delegate'."), 'precise prerequisite named: unsupported pair');
      must(seam.preflight.guards.depthBelowFloor.errors.join(' ').includes("verification depth 'sanity' is below the high-risk floor 'impact'."), 'precise prerequisite named: depth floor');
      must(seam.lease.consumeThrew === true, 'exhausted lease throws a real error for the next caller');
      must(seam.client.noKey.fallbackCode === 'decision-key-unconfigured' && seam.client.limits.fallbackCode === 'invalid-decision-limits', 'precise prerequisite codes for the next caller');
      const p = writeArtifact('V5-03:230', {
        drive: 'preflight.js applyPreflight + guard errors + lease/client prerequisite codes (in-process)',
        measured: {
          handoffs: {
            applied: seam.preflight.applied,
            fallbackApplied: seam.preflight.fallbackApplied,
            noAck: seam.preflight.noAck,
            rejected: seam.preflight.rejectedApply,
          },
          precisePrerequisites: Object.fromEntries(Object.entries(seam.preflight.guards).map(([k, v]) => [k, v.errors])),
          leaseThrow: seam.lease.consumeThrew,
          clientCodes: { noKey: seam.client.noKey.fallbackCode, limits: seam.client.limits.fallbackCode },
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
      const reRead = JSON.parse(readFileSync(p, 'utf8'));
      must(reRead.measured.handoffs.applied.status === 'applied', 'handoff receipts persist in the artifact');
    });

    it(rowTitle('V5-03:231', SENTENCES['V5-03:231'], 'driven: producer chain bin/ukit → src/cli/index.js → src/cli/commands/decision.js → src/decision/client.js|runtimeDecide.js → canonical lease/accept modules'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:231', t);
      const row = ledgerRow('V5-03:231');
      expectRowIdentity('V5-03:231', row);
      must(s.includes('from the package or installed entry point to the caller that actually owns the operation'), 'row 231 follows the entry-point chain to the owning caller');
      const prod = await producerDrive();
      must(existsSync(SEAM.bin), 'installed entry point bin/ukit exists');
      must(prod.chain.cliIndexDispatchesRunDecision, 'bin → cli index dispatches runDecision');
      must(prod.chain.cliCommandImportsClient, 'cli command imports the decision gateway config owner (core/gatewayProbe.js)');
      must(prod.chain.runtimeDecideImportsClient, 'runtimeDecide consumes client.requestBatch (injected client seam)');
      must(prod.chain.leaseReExportsCanonical && prod.chain.acceptReExportsCanonical, 'seam re-exports reach the canonical owners');
      must(prod.chain.baselineUsesMetricsModule, 'baseline runner computes through the metrics owner');
      const exportsSurface = prod.exportsSurface;
      must(exportsSurface.client.includes('createDecisionClient') && exportsSurface.runtimeDecide.includes('createRuntimeDecider'), 'owning callers export their constructors');
      must(exportsSurface.gates.includes('comparisonRecord') && exportsSurface.metrics.includes('computeQualityScore'), 'easurement owners export their surfaces');
      const cli = await cliDrive();
      must(cli.status.baseUrlSource === 'default', 'installed entry point answers with its real config owner');
      const p = writeArtifact('V5-03:231', {
        drive: 'producerDrive chain text checks + export surfaces + bin/ukit child',
        measured: { chain: prod.chain, cliBaseUrlSource: cli.status.baseUrlSource, cliWallsMs: cli.wallsMs },
        entryPointChain: ['bin/ukit', 'src/cli/index.js', 'src/cli/commands/decision.js', 'src/decision/client.js', 'src/decision/runtimeDecide.js', SEAM.leaseCanonical, SEAM.acceptCanonical],
        exportSurfaces: Object.fromEntries(Object.entries(exportsSurface).map(([k, v]) => [k, v.length])),
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:232', SENTENCES['V5-03:232'], 'driven: docs/AI_HANDOFF/benchmark/corpus.yaml real schema (version 1, eligibleTransitions) + decision-runtime-baseline.mjs child + buildPreflightBatch answer schema'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:232', t);
      const row = ledgerRow('V5-03:232');
      expectRowIdentity('V5-03:232', row);
      must(s.includes('real schema and entry points'), 'row 232 uses the repository real schema');
      const corpus = corpusInfo();
      must(corpus.version === 1, 'corpus schema version 1');
      must(JSON.stringify(corpus.ids) === JSON.stringify(['sc-short-known', 'sc-long-known', 'sc-ambiguous-branch', 'sc-false-completion', 'sc-unsupported-host', 'sc-crash-mid-operation']), 'six real scenario ids in corpus order');
      must(Object.keys(corpus.intended).length === 6 && Object.values(corpus.intended).every((n) => Number.isInteger(n) && n >= 0), 'eligibleTransitions declared per scenario (real schema field)');
      const base = await baselineDrive();
      must(base.report.corpus.scenarios === corpus.ids.length && base.report.version === 1, 'baseline report consumed the real corpus schema');
      must(base.report.scenarios.every((sc) => sc.eligible === corpus.intended[sc.id] * 9 && sc.coverageGap === 0), 'observed transitions match the real eligibleTransitions schema');
      const seam = await seamDrive();
      must(seam.parse.legendLabel === 'accepted' && seam.parse.ordinal === 'invalid', 'batch answer schema version 1 validated (legend label vs ordinal)');
      const p = writeArtifact('V5-03:232', {
        drive: 'corpus.yaml schema + decision-runtime-baseline.mjs child + unic-decision answer schema',
        measured: {
          corpus: { version: corpus.version, ids: corpus.ids, intended: corpus.intended },
          perScenarioObserved: Object.fromEntries(base.report.scenarios.map((sc) => [sc.id, { eligible: sc.eligible, intended: corpus.intended[sc.id] * 9, coverageGap: sc.coverageGap }])),
          reportVersion: base.report.version,
          answerSchemaVersion: seam.parse,
        },
        corpusPath: SEAM.corpus,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:233', SENTENCES['V5-03:233'], 'driven: lease invalidateLease(new-input) + applyEpochChange(new-epoch) + changed risk floor batchId + oversized state invalidation'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:233', t);
      const row = ledgerRow('V5-03:233');
      expectRowIdentity('V5-03:233', row);
      must(s.includes('behaves if input or capability changes between decision and execution'), 'row 233 inspects decision/execution drift');
      const seam = await seamDrive();
      must(seam.lease.invalidated.includes('new-input') && seam.lease.consumeThrew === true, 'new input invalidates the lease; stale consumer throws');
      must(seam.epochs.newEpoch.changeMode === 'new-epoch' && seam.epochs.newEpoch.requiresPreflight === true, 'unverified capability change between decision and execution forces re-preflight');
      must(seam.preflight.batchIdHighRisk !== seam.preflight.batchIdNormal, 'changed input (risk floor) produces a different decision batch');
      must(seam.statePacket.budgetThrewCode === 'state-too-large', 'state drifting over budget between decision and execution is typed');
      must(seam.shadow.ok.batchId && /^[0-9a-f]{16}$/.test(seam.shadow.ok.batchId.slice(3)), 'decision batch fingerprint recorded for drift comparison');
      must(seam.gates.reproduce.reproduced === true && seam.gates.repeatedWork.verdict === 'equal', 'unchanged input reproduces with equal side effects (drift only from real changes)');
      must(seam.client.noKey.fallbackCode === 'decision-key-unconfigured', 'capability withdrawal between decision and execution → typed unavailable');
      const p = writeArtifact('V5-03:233', {
        drive: 'lease.js + applyEpochChange + preflight batchIds + statePacket budget (in-process)',
        measured: {
          invalidatedByNewInput: seam.lease.invalidated,
          epochAfterChange: seam.epochs.newEpoch,
          batchIdNormal: seam.preflight.batchIdNormal,
          batchIdHighRisk: seam.preflight.batchIdHighRisk,
          stateBudgetCode: seam.statePacket.budgetThrewCode,
          shadowBatchId: seam.shadow.ok.batchId,
          reproduce: seam.gates.reproduce,
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:234', SENTENCES['V5-03:234'], 'driven: preflight expansion guards (capabilities/lease/rigor/depth/model-pair) + high-risk candidate tightening + valid bounded path still applies'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:234', t);
      const row = ledgerRow('V5-03:234');
      expectRowIdentity('V5-03:234', row);
      must(s.startsWith('Reassess the chosen change'), 'row 234 reassesses expansion');
      const seam = await seamDrive();
      const guards = seam.preflight.guards;
      must(guards.unknownCapabilitySet.status === 'blocked' && guards.unknownCapabilitySet.errors.join(' ').includes("unknown capability set 'all'."), 'caller expansion (capability set all) blocked');
      must(guards.leaseOutsideOwnerBounds.status === 'blocked' && guards.leaseOutsideOwnerBounds.errors.join(' ').includes("'7' is not an owner-bounded lease choice."), 'authority expansion (lease 7) blocked');
      must(guards.rigorOutOfList.status === 'blocked' && guards.rigorOutOfList.errors.join(' ').includes('out of the candidate legend'), 'out-of-list rigor blocked by the tightened candidate set');
      must(guards.depthBelowFloor.status === 'blocked' && guards.depthBelowFloor.errors.join(' ').includes("below the high-risk floor 'impact'."), 'depth expansion below floor blocked');
      must(guards.unsupportedModelPair.status === 'blocked', 'supported-behavior expansion (unsupported effort/role pair) blocked');
      must(guards.missingAnswer.status === 'blocked', 'under-scoped submission blocked');
      must(seam.preflight.batchIdHighRisk !== seam.preflight.batchIdNormal, 'tightened authority re-fingerprints the batch');
      must(seam.preflight.validated.status === 'validated' && seam.preflight.applied.status === 'applied', 'the bounded within-authority path still applies cleanly');
      const p = writeArtifact('V5-03:234', {
        drive: 'preflight.js guard set + high-risk tightening + applyPreflight (in-process)',
        measured: {
          guards: Object.fromEntries(Object.entries(guards).map(([k, v]) => [k, { status: v.status, errors: v.errors }])),
          batchIdNormal: seam.preflight.batchIdNormal,
          batchIdHighRisk: seam.preflight.batchIdHighRisk,
          boundedPathStillApplies: seam.preflight.applied.status,
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:235', SENTENCES['V5-03:235'], 'driven: speed-compare chooseApproach over measured targeted vs full-seam walls + optimizationGate'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:235', t);
      const row = ledgerRow('V5-03:235');
      expectRowIdentity('V5-03:235', row);
      must(s.startsWith('Scope scope and integrated measurement'), 'row 235 scopes to the smallest actual change');
      const seam = await seamDrive();
      const g = seam.gates;
      must(g.approach.chosen === 'targeted-decision-surface', `smallest measured option chosen (${g.approach.chosen})`);
      const loser = g.approach.rows.find((r) => r.name === 'full-seam-surface');
      must(loser && loser.why.join(' ').includes('slower end to end'), 'broader scope loses with its measured end-to-end reason');
      must(g.optGate.allowed === true && g.optGate.missing.length === 0, 'gate satisfied for the scoped change (baseline + named task + observed bottleneck)');
      must(g.optGateBlocked.allowed === false && g.optGateBlocked.missing.join(' ').includes('decide-model-path'), 'unobserved bottleneck refused');
      must(Number.isFinite(loser.totalMs) && loser.totalMs > 0, 'losing option wall measured, not asserted');
      const p = writeArtifact('V5-03:235', {
        drive: 'scripts/bench/speed-compare.mjs chooseApproach + optimizationGate (in-process)',
        measured: { approach: g.approach, optGate: g.optGate, optGateBlocked: g.optGateBlocked, seamWallMs: seam.wallMs },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    it(rowTitle('V5-03:236', SENTENCES['V5-03:236'], 'driven: canonical producers (metrics module, gates module, canonical lease/accept re-exports) + evidence artifact links commit/producer refs/evidenceRefs/operationRefs'), { timeout: 300_000 }, async (t) => {
      const s = assertSentence('V5-03:236', t);
      const row = ledgerRow('V5-03:236');
      expectRowIdentity('V5-03:236', row);
      must(s.includes('canonical evidence producer'), 'row 236 keeps diagnostics linked to the canonical producer');
      const prod = await producerDrive();
      must(prod.chain.baselineUsesMetricsModule, 'baseline diagnostics flow through the canonical metrics producer');
      must(prod.chain.leaseReExportsCanonical && prod.chain.acceptReExportsCanonical, 'lease/accept diagnostics flow through canonical producers');
      must(prod.exportsSurface.gates.includes('comparisonRecord') && prod.exportsSurface.gates.includes('resourceClaim') && prod.exportsSurface.gates.includes('repeatedWorkClaim'), 'measurement records produced by the canonical gates module');
      const seam = await seamDrive();
      must(seam.gates.record.complete === true, 'comparison record emitted by the canonical producer is complete');
      must(seam.gates.repeatedWork.status === 'measured' && seam.gates.resourceClaim.status === 'measured' && seam.gates.timeClaim.status === 'measured', 'all diagnostics carry producer-recorded status');
      const base = await baselineDrive();
      must(base.report.env.sha === gitCommit(), 'baseline diagnostics linked to the real commit producer');
      must(base.totals.observed === base.totals.intended, 'baseline transition diagnostics reconcile with the corpus producer');
      const p = writeArtifact('V5-03:236', {
        drive: 'producer chain + metrics/gates modules + baseline child (canonical linkage)',
        measured: {
          commit: gitCommit(),
          host: HOST_ID,
          evidenceDir: ARTIFACT_DIR,
          summaryQualityScore: base.report.summary.qualityScore,
          intendedTransitions: base.totals.intended,
          observedTransitions: base.totals.observed,
          gateStatuses: Object.fromEntries(Object.entries(seam.gates.record.gates).map(([k, v]) => [k, v.status])),
        },
        canonicalProducers: {
          metrics: SEAM.metrics,
          gates: SEAM.gates,
          lease: SEAM.leaseCanonical,
          accept: SEAM.acceptCanonical,
          baselineScript: SEAM.baselineScript,
        },
        operationRefs: ['op:b46-lane4-seam-model-path', 'op:b46-lane4-seam-fallback-path', 'op:b46-lane4-baseline-child', 'op:b46-lane4-variant-child'],
        evidenceRefs: ['ev-b46-1', 'ev-b46-2', 'decision-seam-typed-outcomes'],
      });
      must(existsSync(p), 'evidence artifact persisted');
      const reRead = JSON.parse(readFileSync(p, 'utf8'));
      must(reRead.canonicalProducers.metrics === SEAM.metrics && reRead.commit === gitCommit(), 'artifact links diagnostics to canonical producers + commit');
    });
  });
}

if (IN_TEST) registerSuite();
