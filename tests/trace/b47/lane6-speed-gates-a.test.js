// @test-size medium — 10 driving cases (rows 1-10 of batch-47 lane 6, class=measure, mixed
// @test-serial
// grammar keyed the full item id). The heavy driving machinery lives in ./helpers-lane6.js; each
// it() below drives the real surfaces through the memoized serialized records and asserts every
// operative clause of its row's master sentence on the measured output, then persists the row
// evidence artifact. NOT vi-discoverable: registers only under the node:test runner (b46 pattern).
import { describe, it, after, registering } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, EVIDENCE_DIR, SENTENCES, rowTitle, rowIdentityTitle, assertSentence, assertRowIdentity, must,
  isSaneMs, workloadRun, verifyRun, prebuildRun, failRun, persistRowEvidence, teardownLane6Drives,
} from './helpers-lane6.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (item) => {
  const file = evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch47-lane6-${item.replace(':', '-')}.json`));
  must(fs.existsSync(file), `row evidence artifact exists (${file})`);
  const art = JSON.parse(fs.readFileSync(file, 'utf8'));
  must(art.row === item && art.batch === 'b47' && art.lane === 6 && art.class === 'measure', `artifact identity matches row ${item}`);
  must(art.sentence === SENTENCES[item], 'artifact carries the master sentence byte-exact');
  return art;
};

if (!registering) {} else {
  // Fire the shared drive chain eagerly (no await): node --test runs this file in its own
  // process, so starting the drives at load overlaps their cost with the runner's startup and
  // keeps every it() inside its 300s window. The memoized records are awaited by the its below;
  // the catch marks the promise handled so an early rejection surfaces in the owning row.
  workloadRun().catch(() => {});
  verifyRun().catch(() => {});
  prebuildRun().catch(() => {});
  failRun().catch(() => {});
  describe('b47 lane 6 file A — measured comparison/verify/prebuild gates (rows 1-10)', () => {
    after(() => { teardownLane6Drives(); });

    // row 205 — real measurement scope preserved; omitted cases kept with their rationale
    it(rowTitle('V5-10:205', SENTENCES['V5-10:205'], 'driven: the real workload drive measures baseline re-parse vs candidate cache children over a real 400-file temp tree (2 real samples per side, direct operationRefs) and partitionByWorkload records the isolated second-project run as an omitted case with its inputFixture rationale'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:205', SENTENCES['V5-10:205']);
      assertRowIdentity('V5-10:205', rowIdentityTitle('V5-10:205'), 'row 205');
      const w = await workloadRun();
      must(w.times.baselineSamplesMs.length === 2 && w.times.candidateWarmSamplesMs.length === 2, 'both sides carry their real measured samples');
      must(w.times.baselineSamplesMs.every((x) => isSaneMs(x, 120_000)) && w.times.candidateWarmSamplesMs.every((x) => isSaneMs(x, 120_000)), `every sample is a real measured wall (${w.times.baselineSamplesMs.join('/')} / ${w.times.candidateWarmSamplesMs.join('/')})`);
      must(w.gates.before.operationRef && w.gates.after.operationRef, 'the measurement scope carries direct references to the actual observed operations');
      must(w.gates.validateWorkload === true, 'the measured scope is a validated workload (command, scope, fixture, obligations)');
      const p = w.gates.negatives.proj2Partition;
      must(p.included.length === 2 && p.excluded.length === 1, 'the equivalent-scope runs are included and the materially different run is recorded');
      must(/inputFixture/.test(p.excluded[0].rationale), `the omitted case is preserved WITH its rationale (${p.excluded[0].rationale})`);
      must(w.gates.rowMeasured.status === 'measured' && w.gates.rowOpen.status === 'open' && w.gates.rowOpen.candidate.value === 'UNKNOWN', 'unmeasured scope stays UNKNOWN, never 0');
      persistRowEvidence('V5-10:205', {
        command: w.commands.baseline, fileCount: w.fileCount,
        scope: { baselineSamplesMs: w.times.baselineSamplesMs, candidateWarmSamplesMs: w.times.candidateWarmSamplesMs, baselineOperationRef: w.gates.before.operationRef, candidateOperationRef: w.gates.after.operationRef, verdict: w.gates.runs.verdict },
        omitted: p.excluded, includedCount: p.included.length, openRow: w.gates.rowOpen,
      });
      const art = readArtifact('V5-10:205');
      must(art.scope.verdict && art.omitted.length === 1, 'artifact records the measured scope + the omitted case');
    });

    // row 226 — verify + recheck time on equivalent conditions, measured on the real hook script
    it(rowTitle('V5-10:226', SENTENCES['V5-10:226'], 'driven: the real post-edit-verify surface verifies two byte-identical edit conditions over a real temp project (verify + equivalent recheck + fresh-baseline recheck all timed), captures the consumed-baseline recheck status, and runs the real --json CLI child with its own wall time'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:226', SENTENCES['V5-10:226']);
      assertRowIdentity('V5-10:226', rowIdentityTitle('V5-10:226'), 'row 226');
      const v = await verifyRun();
      must(v.verdicts.ok === 'ok' && v.verdicts.freshRecheck.status === 'ok', `verify and recheck reach their passing outcome (${v.verdicts.ok}/${v.verdicts.freshRecheck.status})`);
      must(v.equivalentConditions.sameOriginalBytes && v.equivalentConditions.sameDelta, 'the two verified conditions are byte-equivalent with the same measured delta');
      for (const [k, label] of [['verifyMs', 'verify'], ['equivalentVerifyMs', 'equivalent verify'], ['consumedRecheckMs', 'consumed recheck'], ['freshBaselineRecheckMs', 'fresh-baseline recheck'], ['staleRefusalMs', 'stale refusal'], ['cliChildWallMs', 'CLI child']]) {
        must(isSaneMs(v.times[k], 60_000), `the measured ${label} time is real (${v.times[k]} ms)`);
      }
      must(v.verdicts.consumedRecheck.status === 'skipped' && v.verdicts.consumedRecheck.reason === 'no-backup', `the recheck after consumption captures its real status (${v.verdicts.consumedRecheck.status}/${v.verdicts.consumedRecheck.reason})`);
      must(v.verdicts.cliStatus === 'ok', `the real CLI child verifies too (${v.verdicts.cliStatus})`);
      persistRowEvidence('V5-10:226', {
        command: v.commands.cli,
        times: v.times,
        verdicts: v.verdicts,
        equivalentConditions: v.equivalentConditions,
      });
      const art = readArtifact('V5-10:226');
      must(art.times.verifyMs > 0 && art.times.freshBaselineRecheckMs > 0 && art.verdicts.consumedRecheck.status === 'skipped', 'artifact records the measured verify/recheck times');
    });

    // row 260 — time + resource effect compared for the obligation inventory at equivalent scope
    it(rowTitle('V5-10:260', SENTENCES['V5-10:260'], 'driven: the real workload drive compares the measured time (speedClaim median-of-2 per side) and resource effect (peak RSS + CPU deltas via captureResource on both sides) for the named obligation inventory, at a fairComparison-verified equivalent workload'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:260', SENTENCES['V5-10:260']);
      assertRowIdentity('V5-10:260', rowIdentityTitle('V5-10:260'), 'row 260');
      const w = await workloadRun();
      must(Array.isArray(w.gates.workload.outputObligations) && w.gates.workload.outputObligations.length === 3, `the obligation inventory is named (${w.gates.workload.outputObligations.join(', ')})`);
      must(w.gates.fairness.fair === true, `the representative workload is equivalent on both sides (${JSON.stringify(w.gates.fairness.reasons)})`);
      must(w.gates.speed.status === 'measured' && ['faster', 'slower', 'equal'].includes(w.gates.runs.verdict), `the time effect is measured (${w.gates.runs.verdict} ${w.gates.runs.deltaPct}%)`);
      must(w.gates.resClaim.status === 'measured' && w.gates.resClaim.metrics.length === 3, 'the resource effect is measured on both sides (3 metrics)');
      must(w.gates.resClaim.baselineRef && w.gates.resClaim.candidateRef, 'both resource sides reference the actual observed operations');
      must(Number.isFinite(w.gates.speed.result.deltaPct), 'the time delta is a real computed number');
      persistRowEvidence('V5-10:260', {
        command: w.commands.baseline,
        obligations: w.gates.workload.outputObligations,
        time: { verdict: w.gates.runs.verdict, baselineMs: w.gates.runs.baselineMs, candidateMs: w.gates.runs.candidateMs, deltaPct: w.gates.runs.deltaPct },
        resource: { metrics: w.gates.resClaim.metrics, baselineRef: w.gates.resClaim.baselineRef, candidateRef: w.gates.resClaim.candidateRef },
        fairness: w.gates.fairness,
      });
      const art = readArtifact('V5-10:260');
      must(art.time.deltaPct !== undefined && art.resource.metrics.length === 3, 'artifact records the measured time + resource effects');
    });

    // row 280 — intended vs observed operation counts where duplication is a meaningful risk
    it(rowTitle('V5-10:280', SENTENCES['V5-10:280'], 'driven: the real workload drive counts the intended parse-per-file receipt (1 per file) against the OBSERVED counts of both real children (baseline re-parses every file, warm candidate re-parses none) through the repeatedWorkClaim gate, and compares side effects via captureResource'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:280', SENTENCES['V5-10:280']);
      assertRowIdentity('V5-10:280', rowIdentityTitle('V5-10:280'), 'row 280');
      const w = await workloadRun();
      must(w.counts.baseline.reParses === w.fileCount, `the observed baseline count is the full re-parse receipt (${w.counts.baseline.reParses}/${w.fileCount})`);
      must(w.counts.candidateWarm.reParses === 0 && w.counts.candidateWarm.cacheHits === w.fileCount, `the observed candidate count shows the intended single-parse receipt (${JSON.stringify(w.counts.candidateWarm)})`);
      must(w.gates.dupClaim.status === 'measured' && w.gates.dupClaim.verdict === 'less-duplicate-work', `the counted comparison reaches its verdict (${w.gates.dupClaim.verdict})`);
      must(w.gates.dupClaim.rows.some((r) => r.op === 'reParses' && r.candidate < r.baseline), 'the duplicate-parse row is measured with its real delta');
      must(w.gates.dupClaim.baselineRef !== w.gates.dupClaim.candidateRef, 'the receipt provenance carries distinct observed-operation references');
      must(Number.isFinite(w.gates.resClaim.metrics.find((m) => m.metric === 'peakRssBytes').baseline), 'side effects (peak RSS) are measured for both sides');
      persistRowEvidence('V5-10:280', {
        command: w.commands.baseline,
        intended: { parsePerFileReceipt: 1, fileCount: w.fileCount },
        observed: { baseline: w.counts.baseline, candidateWarm: w.counts.candidateWarm, candidateCold: w.counts.candidateCold },
        claim: { status: w.gates.dupClaim.status, verdict: w.gates.dupClaim.verdict, rows: w.gates.dupClaim.rows, totals: w.gates.dupClaim.totals, baselineRef: w.gates.dupClaim.baselineRef, candidateRef: w.gates.dupClaim.candidateRef },
        duplicationRiskNamed: 're-reading and re-parsing every file on every run',
      });
      const art = readArtifact('V5-10:280');
      must(art.claim.verdict === 'less-duplicate-work' && art.observed.candidateWarm.reParses === 0, 'artifact records the intended-vs-observed count comparison');
    });

    // row 300 — reconciliation + no false completion on the actual accepted master revision
    it(rowTitle('V5-10:300', SENTENCES['V5-10:300'], 'driven: the real workload drive reconciles operation effects (reconcileInventories + proofParity over real requirement inventories and final verifier runs on the two real child artifacts), and the comparison record is complete only when all three measured gates close, with provenance bound to the actual HEAD commit and sha256 fingerprints'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:300', SENTENCES['V5-10:300']);
      assertRowIdentity('V5-10:300', rowIdentityTitle('V5-10:300'), 'row 300');
      const w = await workloadRun();
      must(w.gates.rec.complete === true, 'the comparison record presents all three gates measured (no hidden open gate)');
      must(w.gates.inv.parity === true && w.gates.invLost.parity === false && w.gates.invLost.lost.length === 1, 'operation effect reconciliation reconciles, and lost proof is named');
      must(w.gates.ver.parity === true && w.gates.parity.parity === true, `proof parity holds across the real distinct candidates (${JSON.stringify(w.gates.parity.reasons)})`);
      must(w.gates.before.provenance.commit === w.commit && /^[0-9a-f]{64}$/.test(w.gates.before.provenance.candidate), 'the record uses the actual accepted master revision (real HEAD + sha256 candidate)');
      must(w.gates.before.acceptedEvidence.every((e) => e.ok !== false) && w.gates.after.acceptedEvidence.every((e) => e.ok !== false), 'only actually accepted evidence feeds the record');
      must(w.gates.negatives.openRec.complete === false && w.gates.negatives.openRec.gates.elapsedTime.prerequisite, 'a record with an open gate never completes (no false completion)');
      must(w.children.baselineSha !== w.children.candidateSha, 'the compatible source scope is the two real measured artifacts (distinct fingerprints)');
      persistRowEvidence('V5-10:300', {
        command: w.commands.baseline,
        commit: w.commit,
        candidates: { baseline: w.children.baselineSha, candidate: w.children.candidateSha },
        reconciliation: { inv: { parity: w.gates.inv.parity, changed: w.gates.inv.changed, added: w.gates.inv.added }, invLost: w.gates.invLost, verifierParity: w.gates.ver.parity, proofParity: w.gates.parity.parity },
        comparisonRecord: { complete: w.gates.rec.complete, gates: Object.fromEntries(Object.entries(w.gates.rec.gates).map(([k, g]) => [k, { status: g.status, verdict: g.verdict ?? null }])) },
        openRecordNegative: { complete: w.gates.negatives.openRec.complete },
      });
      const art = readArtifact('V5-10:300');
      must(art.reconciliation.proofParity === true && art.comparisonRecord.complete === true && art.openRecordNegative.complete === false, 'artifact records reconciliation + the no-false-completion boundary');
    });

    // row 360 — material input change forces re-evaluation before final integration
    it(rowTitle('V5-10:360', SENTENCES['V5-10:360'], 'driven: the real workload drive records a material input change (real cold->warm capacity capture via capacityChanges), shows fairComparison breaking and compareRuns refusing a verdict on the changed scope, and the requirement-inventory close (status change) is recorded for re-evaluation'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:360', SENTENCES['V5-10:360']);
      assertRowIdentity('V5-10:360', rowIdentityTitle('V5-10:360'), 'row 360');
      const w = await workloadRun();
      must(w.gates.cap.changed === true && w.gates.cap.changes.some((c) => c.what === 'cache-state'), `the material input change is captured from real runs (${JSON.stringify(w.gates.cap.changes)})`);
      must(w.gates.negatives.unfairFairness.fair === false && w.gates.negatives.unfairFairness.reasons.some((r) => /cache state/.test(r)), 'the changed scope breaks the equivalence with its named reason');
      must(w.gates.negatives.notComparableCacheState.verdict === 'not-comparable', 'compareRuns refuses the verdict on changed material inputs (re-evaluation enforced)');
      must(w.gates.negatives.notComparableWorkload.verdict === 'not-comparable', 'a changed workload likewise refuses the verdict');
      must(w.gates.inv.changed.length === 1 && w.gates.inv.added.length === 1, `the requirement close against actual requirements is recorded (${JSON.stringify({ changed: w.gates.inv.changed, added: w.gates.inv.added })})`);
      must(w.gates.runs.verdict !== 'not-comparable', 'the unchanged real scope still compares (re-evaluation only where inputs changed)');
      persistRowEvidence('V5-10:360', {
        command: w.commands.baseline,
        capacityChange: w.gates.cap,
        refusalOnChangedScope: { fairness: w.gates.negatives.unfairFairness, compareRuns: w.gates.negatives.notComparableCacheState.verdict },
        requirementClose: { changed: w.gates.inv.changed, added: w.gates.inv.added, unchanged: w.gates.inv.unchanged.length },
        unchangedScopeVerdict: w.gates.runs.verdict,
      });
      const art = readArtifact('V5-10:360');
      must(art.capacityChange.changed === true && art.refusalOnChangedScope.compareRuns === 'not-comparable', 'artifact records the material-change re-evaluation');
    });

    // row 380 — actual error, wait, and recovery captured when final verification fails
    it(rowTitle('V5-10:380', SENTENCES['V5-10:380'], 'driven: a real child whose final native-exit verification cannot pass (300ms real wait, exit 3, verbatim stderr) is captured with its actual error and wait; the explicit recovery rerun reaches exit 0 with a measured wall; the failed candidate keeps every verdict gate open'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:380', SENTENCES['V5-10:380']);
      assertRowIdentity('V5-10:380', rowIdentityTitle('V5-10:380'), 'row 380');
      const f = await failRun();
      must(f.error.captured === true && f.error.exitCode === 3, `the actual error status is captured (exit ${f.error.exitCode})`);
      must(/final native-exit verification failed: gate final-exit not accepted/.test(f.error.stderr), `the error is captured verbatim (${JSON.stringify(f.error.stderr)})`);
      must(f.error.waitMs >= 250 && isSaneMs(f.error.waitMs, 30_000), `the real wait is measured (${f.error.waitMs} ms)`);
      must(f.recovery.exitCode === 0 && isSaneMs(f.recovery.recoveryMs, 30_000), `the recovery status is captured with its measured wall (exit 0, ${f.recovery.recoveryMs} ms)`);
      must(f.gates.failedClaim.status === 'open' && !!f.gates.failedClaim.prerequisite, 'the failed candidate keeps the claim open with its prerequisite (never a minted verdict)');
      persistRowEvidence('V5-10:380', {
        command: f.commands.fail,
        error: f.error,
        recovery: f.recovery,
        failedCandidateClaim: f.gates.failedClaim,
      });
      const art = readArtifact('V5-10:380');
      must(art.error.exitCode === 3 && art.error.waitMs >= 250 && art.recovery.exitCode === 0, 'artifact records the actual error, wait and recovery');
    });

    // row 400 — source, package, registry and consumer proofs captured distinctly
    it(rowTitle('V5-10:400', SENTENCES['V5-10:400'], 'driven: the real prebuilds drive captures four distinct proofs each with its direct observed-operation reference — the implementation sha, the exact package identity from package.json, the prebuilds/manifest.json registry state (8 targets at protocol 1), and the installed consumer manifest under a real temp project'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:400', SENTENCES['V5-10:400']);
      assertRowIdentity('V5-10:400', rowIdentityTitle('V5-10:400'), 'row 400');
      const p = await prebuildRun();
      must(Object.keys(p.proofs).sort().join(',') === 'consumer,package,registry,source', 'all four proof classes are captured');
      for (const k of ['source', 'package', 'registry', 'consumer']) must(p.proofs[k].operationRef && p.proofs[k].ref, `the ${k} proof carries a direct reference to the actual observed operation (${p.proofs[k].operationRef})`);
      must(new Set(['source', 'package', 'registry', 'consumer'].map((k) => p.proofs[k].ref)).size === 4, 'the four proofs are distinct references');
      must(p.proofs.package.name === '@ngockhoale/ukit' && p.proofs.package.version, `the exact package identity is captured (${p.proofs.package.name}@${p.proofs.package.version})`);
      must(p.proofs.registry.protocol === 1 && p.proofs.registry.targets === 8 && /^[0-9a-f]{64}$/.test(p.proofs.registry.targetSha), 'the registry state is captured with its protocol, target count and artifact sha');
      must(p.proofs.consumer.sha256 === p.proofs.registry.targetSha, 'the consumer proof verifies against the registry bytes');
      must(/^[0-9a-f]{64}$/.test(p.proofs.source.sha256), 'the source proof is a real sha256 of the implementation file');
      persistRowEvidence('V5-10:400', {
        command: p.commands.install,
        proofs: p.proofs,
        distinctRefCount: 4,
      });
      const art = readArtifact('V5-10:400');
      must(art.distinctRefCount === 4 && art.proofs.registry.targets === 8, 'artifact records the four distinct proofs');
    });

    // row 420 — genuinely inapplicable cases recorded with their actual scope conditions
    it(rowTitle('V5-10:420', SENTENCES['V5-10:420'], 'driven: the real prebuilds drive records the genuinely inapplicable install (UKIT_NATIVE=0 -> skipped with reason) with its actual scope condition, plus the foreign registry target that cannot apply to this host, and the repeated-work gate records the uncounted-op case with its named prerequisite for the audit'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:420', SENTENCES['V5-10:420']);
      assertRowIdentity('V5-10:420', rowIdentityTitle('V5-10:420'), 'row 420');
      const p = await prebuildRun();
      const w = await workloadRun();
      must(p.inapplicable.disabled.status === 'skipped' && p.inapplicable.disabled.reason === 'disabled' && /UKIT_NATIVE=0/.test(p.inapplicable.disabled.scopeCondition), `the inapplicable install is recorded with its real scope condition (${p.inapplicable.disabled.reason})`);
      must(p.inapplicable.foreignTarget.inRegistry === true && p.inapplicable.foreignTarget.applicableToHost === false && /host is/.test(p.inapplicable.foreignTarget.scopeCondition), `the foreign target is recorded with its actual scope condition (${p.inapplicable.foreignTarget.scopeCondition})`);
      must(p.effects.reInstallStatus === 'unchanged', 'the idempotent case is recorded as unchanged (nothing genuinely new to apply)');
      must(w.gates.negatives.dupOpen.status === 'open' && /cacheHits/.test(w.gates.negatives.dupOpen.prerequisite), `the uncounted-op case is recorded with its named prerequisite (${w.gates.negatives.dupOpen.prerequisite})`);
      persistRowEvidence('V5-10:420', {
        command: p.commands.install,
        inapplicable: p.inapplicable,
        idempotent: p.effects.reInstallStatus,
        auditProbes: { uncountedOp: w.gates.negatives.dupOpen, unmeasuredResource: w.gates.negatives.resOpen },
      });
      const art = readArtifact('V5-10:420');
      must(art.inapplicable.disabled.reason === 'disabled' && art.inapplicable.foreignTarget.applicableToHost === false, 'artifact records the inapplicable cases with their scope conditions');
    });

    // row 440 — caller resolution + artifact version before installed-consumer evidence
    it(rowTitle('V5-10:440', SENTENCES['V5-10:440'], 'driven: the real prebuilds drive verifies the actual caller resolution (prebuildKeyFor finds the exact host target) and the artifact version (installed manifest version === registry version) before the installed-consumer evidence is treated as master-satisfied on the exact final candidate (sha-verified bytes)'), { timeout: 300_000 }, async () => {
      assertSentence('V5-10:440', SENTENCES['V5-10:440']);
      assertRowIdentity('V5-10:440', rowIdentityTitle('V5-10:440'), 'row 440');
      const p = await prebuildRun();
      must(p.identity.callerResolution === p.hostKey && p.identity.registryTargetMatchesCaller === true, `the actual caller resolution resolves the host target (${p.identity.callerResolution})`);
      must(p.identity.artifactVersion === p.identity.registryVersion && p.identity.artifactVersion, `the artifact version is verified against the registry (${p.identity.artifactVersion})`);
      must(p.identity.installedShaMatchesRegistry === true && p.identity.installedShaMatchesManifest === true, 'the installed-consumer evidence verifies on the exact final candidate bytes');
      must(/^[0-9a-f]{64}$/.test(p.identity.exactFinalCandidate) && p.identity.exactFinalCandidate === p.proofs.consumer.sha256, `the exact final candidate is pinned by sha256 (${p.identity.exactFinalCandidate.slice(0, 12)}…)`);
      must(p.effects.installedStatus === 'installed' && p.effects.installedFiles.length === 2, `the installed-consumer state is real (${p.effects.installedFiles.join(', ')})`);
      persistRowEvidence('V5-10:440', {
        command: p.commands.install,
        identity: p.identity,
        effects: p.effects,
        hostKey: p.hostKey,
      });
      const art = readArtifact('V5-10:440');
      must(art.identity.installedShaMatchesRegistry === true && art.identity.artifactVersion === art.identity.registryVersion, 'artifact records caller resolution + version verification');
    });
  });
}
