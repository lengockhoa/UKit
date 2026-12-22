// Batch-42 lane 5, file A of 2 — V5-15 (single workstream): measured recommendation/scope/speed
// control drives over the real feedback CLI (repo + npm-pack installed copy), the real
// post-edit-verify cold/warm Safe Patch fixtures and the shipped speed-compare gates.
// Rows here: 066 time through review/integration/checks · 094 credible selection (defects/entry/
// owner) · 125 host resources + measured concurrency · 129 canonical owner vs scoped evidence ·
// 132 actual workflow impact (caching/config/abstraction) · 135 resource comparison for existing
// callers · 155 credible selection for precise source read/edit · 201 implementation-plan baseline ·
// 202 baseline+candidate in identical authorized scope · 205 impact on developer feedback + wall.
// Numbers come from helpers-lane5.js (real child processes, real scripts, no invented metrics).
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  EVIDENCE_DIR,
  ROOT,
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane5Record,
  persistRowEvidence,
  teardownLane5Drives,
  title,
} from './helpers-lane5.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (id) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch42-lane5-V5-15-${id}.json`)), 'utf8'));

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b42 lane5 A — V5-15 measured speed control (review/integration, selection, host resources, ownership, impact, plan, scope)', () => {
    after(() => { teardownLane5Drives(); });

    it(title('066', SENTENCES['066'], 'driven: measure the review pass (real verifyPostEdit cold/warm over Safe Patch fixtures), the integration pass (real feedback CLI children) and the required checks (shipped verifier-run parity gate) on real elapsed times'), { timeout: 300_000 }, async () => {
      assertSentence('066', SENTENCES['066']);
      const rec = await lane5Record();
      assertRowIdentity('066', `[V5-15:066] "${SENTENCES['066']}"`, 'lane5-a/066');
      const review = rec.postEdit;
      if (!isSaneMs(review.cold.elapsedMs) || !isSaneMs(review.warm.elapsedMs)) throw new Error(`the review pass carries no real measured time (${review.cold.elapsedMs}/${review.warm.elapsedMs})`);
      if (review.cold.result.status !== 'ok' || review.warm.result.status !== 'ok') throw new Error('the review pass did not reach a verified ok state on fresh baselines');
      const integration = rec.comparison;
      if (!isSaneMs(integration.repoMedianMs) || !isSaneMs(integration.instMedianMs)) throw new Error(`the integration pass carries no real measured time (${integration.repoMedianMs}/${integration.instMedianMs})`);
      const checks = rec.proofParity;
      if (checks.parity !== true) throw new Error(`the required-checks gate did not pass on the real verifier runs (${JSON.stringify(checks.reasons)})`);
      if (integration.record.complete !== true) throw new Error('the measured comparison record is not complete');
      const file = persistRowEvidence('066', {
        reviewMs: { cold: review.cold.elapsedMs, warm: review.warm.elapsedMs, algorithm: review.cold.result.delta.algorithm },
        integrationMs: { repoMedianMs: integration.repoMedianMs, installedMedianMs: integration.instMedianMs },
        requiredChecks: { verifierParity: checks.parity, recordComplete: integration.record.complete },
      });
      const art = readArtifact('066');
      if (art.sentence !== SENTENCES['066'] || art.reviewMs.cold !== review.cold.elapsedMs) throw new Error('the persisted 066 evidence does not carry the recorded prerequisites');
    });

    it(title('094', SENTENCES['094'], 'driven: run the shipped chooseApproach over the real measured repo-copy vs installed-copy totals plus an unmeasured rewrite, require the measured winner, the dual refusal reasons and a real canonical owner entry'), { timeout: 300_000 }, async () => {
      assertSentence('094', SENTENCES['094']);
      const rec = await lane5Record();
      assertRowIdentity('094', `[V5-15:094] "${SENTENCES['094']}"`, 'lane5-a/094');
      const choice = rec.choice;
      if (!['repo-copy', 'installed-copy'].includes(choice.chosen)) throw new Error(`the selection did not follow the measured totals (${choice.chosen})`);
      const broad = choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
      if (broad.eligible !== false || !broad.why.includes('end-to-end proof missing') || !broad.why.includes('total elapsed time not measured')) throw new Error(`the unmeasured rewrite was not refused with both named reasons (${broad.why.join('; ')})`);
      if (choice.looksFasterButLost[0] !== 'broad-unmeasured-rewrite') throw new Error('the faster-LOOKING loser was not recorded');
      const owner = rec.canonicalOwners[choice.chosen];
      if (!owner || !fs.existsSync(owner)) throw new Error(`the chosen primitive names no existing canonical owner entry (${JSON.stringify(owner)})`);
      if (rec.installed.versionMatches !== true) throw new Error(`the installed candidate is not version-bound to the repo (${rec.installed.version} vs ${rec.installed.repoVersion})`);
      const file = persistRowEvidence('094', { chosen: choice.chosen, repoMedianMs: rec.comparison.repoMedianMs, installedMedianMs: rec.comparison.instMedianMs, canonicalOwner: owner, refusal: broad.why });
      if (readArtifact('094').chosen !== choice.chosen) throw new Error('the persisted 094 evidence does not carry the recorded selection');
    });

    it(title('125', SENTENCES['125'], 'driven: probe real allowed host memory (vm_stat via availableMemoryMb), wait on the shipped memory gate, and record the measured concurrency plan the children actually ran under'), { timeout: 300_000 }, async () => {
      assertSentence('125', SENTENCES['125']);
      const rec = await lane5Record();
      assertRowIdentity('125', `[V5-15:125] "${SENTENCES['125']}"`, 'lane5-a/125');
      const hr = rec.hostResources;
      if (!Number.isFinite(hr.freeMb) || hr.freeMb < 0) throw new Error(`allowed host resources were not really probed (${JSON.stringify(hr.freeMb)})`);
      if (hr.memWait.ok !== true) throw new Error(`the shipped memory gate did not admit the measured children (${JSON.stringify(hr.memWait)})`);
      const c = hr.concurrency;
      if (c.plannedConcurrency !== 1 || c.measuredChildren !== 11) throw new Error(`the concurrency plan does not match the real sequential child runs (${JSON.stringify(c)})`);
      if (c.budgets.unit.file !== 40 || c.batchFiles !== 10) throw new Error(`the recorded plan does not match the shipped budgets (${JSON.stringify(c.budgets)})`);
      if (c.persistentWorkers !== false) throw new Error('persistentWorkers must default off for the measured runs');
      const file = persistRowEvidence('125', { freeMb: hr.freeMb, memWait: hr.memWait, concurrency: c });
      if (readArtifact('125').freeMb !== hr.freeMb) throw new Error('the persisted 125 evidence does not carry the real probe');
    });

    it(title('129', SENTENCES['129'], 'driven: snapshot the whole temp project with the real createGuard, run one stage-on feedback CLI drive, and require the CLI write path to own the manual file alone while the emit role adds only scoped segment evidence'), { timeout: 300_000 }, async () => {
      assertSentence('129', SENTENCES['129']);
      const rec = await lane5Record();
      assertRowIdentity('129', `[V5-15:129] "${SENTENCES['129']}"`, 'lane5-a/129');
      const se = rec.scopedEvidence;
      if (se.changedUnderCache !== 1) throw new Error(`the canonical manual file was not owned by exactly the CLI write path (${se.changedUnderCache} cache changes)`);
      if (se.changedUnderSegments < 1) throw new Error('the other role contributed no scoped evidence under observability/segments');
      if (se.nothingOutsideUkitStorage !== true) throw new Error('changes escaped the authorized .ukit/storage scope');
      if (rec.bindingCounts.noDuplication !== true) throw new Error(`the roles duplicated records (${JSON.stringify(rec.bindingCounts)})`);
      const file = persistRowEvidence('129', { scopedEvidence: se, bindingCounts: rec.bindingCounts });
      if (readArtifact('129').scopedEvidence.changedUnderCache !== 1) throw new Error('the persisted 129 evidence does not carry the recorded scope facts');
    });

    it(title('132', SENTENCES['132'], 'driven: evaluate the real workflow impact of caching via the shipped V5-15 benchReuseDecision on the measured post-edit cold (fresh-process) vs warm (same-process) samples, with unprofitable and unmeasured negative controls'), { timeout: 300_000 }, async () => {
      assertSentence('132', SENTENCES['132']);
      const rec = await lane5Record();
      assertRowIdentity('132', `[V5-15:132] "${SENTENCES['132']}"`, 'lane5-a/132');
      const r = rec.reuse;
      if (!(r.bestBatchMs > 0) || !(r.bestReuseMs > 0)) throw new Error(`the reuse decision consumed no real measured numbers (${JSON.stringify(r)})`);
      if (r.persistentReuse !== (r.bestReuseMs < r.bestBatchMs * 0.8)) throw new Error(`persistentReuse does not follow the measured workflow impact (${r.bestReuseMs} vs ${r.bestBatchMs})`);
      if (rec.postEdit.cold.elapsedMs <= rec.postEdit.warm.elapsedMs) throw new Error(`the measured numbers do not support the caching evaluation (${rec.postEdit.cold.elapsedMs} cold vs ${rec.postEdit.warm.elapsedMs} warm)`);
      const file = persistRowEvidence('132', { reuse: r, coldSamples: rec.postEdit.coldSamples, warmSamples: rec.postEdit.warmSamples });
      if (readArtifact('132').reuse.bestBatchMs !== r.bestBatchMs) throw new Error('the persisted 132 evidence does not carry the recorded decision');
    });

    it(title('135', SENTENCES['135'], 'driven: compare measured peak RSS + CPU time of the two CLI callers the existing workflow depends on (repo vs installed copy) through the shipped resourceClaim gate at the identical workload'), { timeout: 300_000 }, async () => {
      assertSentence('135', SENTENCES['135']);
      const rec = await lane5Record();
      assertRowIdentity('135', `[V5-15:135] "${SENTENCES['135']}"`, 'lane5-a/135');
      const rg = rec.comparison.resourceGate;
      if (rg.status !== 'measured') throw new Error(`the resource gate is not measured (${JSON.stringify(rg)})`);
      const cr = rec.comparison.childResources;
      for (const side of ['repo', 'installed']) {
        if (!(cr[side].peakRssBytes > 0) || !(cr[side].cpuUserMs >= 0)) throw new Error(`${side} caller resource record incomplete: ${JSON.stringify(cr[side])}`);
      }
      if (rec.comparison.fair.fair !== true) throw new Error('the compared callers are not on the equivalent representative workload');
      if (rec.comparison.record.gates.resourceUsage.status !== 'measured') throw new Error('the integrated record lost the resource gate');
      const file = persistRowEvidence('135', { resourceGate: rg, childResources: cr, fair: rec.comparison.fair });
      if (readArtifact('135').resourceGate.status !== 'measured') throw new Error('the persisted 135 evidence does not carry the recorded resource comparison');
    });

    it(title('155', SENTENCES['155'], 'driven: select the precise source read/edit primitive via chooseApproach on the real measured LCS-delta vs bounded-fallback totals, both proven end to end on real Safe Patch fixtures'), { timeout: 300_000 }, async () => {
      assertSentence('155', SENTENCES['155']);
      const rec = await lane5Record();
      assertRowIdentity('155', `[V5-15:155] "${SENTENCES['155']}"`, 'lane5-a/155');
      const d = rec.postEdit.diffChoice;
      if (!['lcs-delta', 'bounded-fallback'].includes(d.chosen)) throw new Error(`the diff primitive selection did not follow the measured totals (${d.chosen})`);
      if (d.chosen === 'lcs-delta' && !(d.lcsMedianMs <= d.boundedMs)) throw new Error(`the selection contradicts the measured totals (${d.lcsMedianMs} vs ${d.boundedMs})`);
      if (d.chosen === 'bounded-fallback' && !(d.boundedMs < d.lcsMedianMs)) throw new Error(`the selection contradicts the measured totals (${d.boundedMs} vs ${d.lcsMedianMs})`);
      if (rec.postEdit.cold.result.delta.algorithm !== 'lcs') throw new Error('the LCS primitive was not really exercised end to end');
      if (rec.postEdit.storedSettings.algorithmWithTightCells !== 'bounded-fallback') throw new Error('the fallback primitive was not really exercised end to end');
      if (!isSaneMs(d.lcsMedianMs) || !isSaneMs(d.boundedMs)) throw new Error('the selection totals are not real bounded measurements');
      const file = persistRowEvidence('155', { diffChoice: d, lcsDelta: rec.postEdit.cold.result.delta, boundedDelta: rec.postEdit.storedSettings });
      if (readArtifact('155').diffChoice.chosen !== d.chosen) throw new Error('the persisted 155 evidence does not carry the recorded selection');
    });

    it(title('201', SENTENCES['201'], 'driven: record the current implementation (feedback seam + Safe Patch delta + shipped gates) and the expected effect as plan/candidate fields on the measured record, captured before the candidate verdict'), { timeout: 300_000 }, async () => {
      assertSentence('201', SENTENCES['201']);
      const rec = await lane5Record();
      assertRowIdentity('201', `[V5-15:201] "${SENTENCES['201']}"`, 'lane5-a/201');
      const plan = rec.plan;
      if (plan.planCapturedBeforeCandidateVerdict !== true) throw new Error('the implementation-plan baseline was not captured before the candidate verdict');
      for (const key of ['feedbackSeam', 'postEdit', 'gates', 'entryPoints']) {
        if (!plan.currentImplementation[key]) throw new Error(`the plan baseline is missing the current-implementation field ${key}`);
      }
      if (!fs.existsSync(plan.currentImplementation.entryPoints.repo) || !fs.existsSync(plan.currentImplementation.entryPoints.installed)) throw new Error('the plan entry points do not exist on disk');
      if (!plan.expectedEffect.claim || !Array.isArray(plan.expectedEffect.boundedBy) || plan.expectedEffect.boundedBy.length < 2) throw new Error(`the expected effect is not recorded with its bounds (${JSON.stringify(plan.expectedEffect)})`);
      if (plan.candidate.fingerprint !== rec.candidateFp) throw new Error('the plan candidate fields do not bind the real candidate fingerprint');
      const file = persistRowEvidence('201', { plan });
      if (readArtifact('201').plan.candidate.fingerprint !== rec.candidateFp) throw new Error('the persisted 201 evidence does not carry the plan baseline');
    });

    it(title('202', SENTENCES['202'], 'driven: measure the repo-copy baseline and installed-copy candidate through the shipped fairComparison gate at the identical authorized workload, with a materially different run excluded by partitionByWorkload'), { timeout: 300_000 }, async () => {
      assertSentence('202', SENTENCES['202']);
      const rec = await lane5Record();
      assertRowIdentity('202', `[V5-15:202] "${SENTENCES['202']}"`, 'lane5-a/202');
      const c = rec.comparison;
      if (c.fair.fair !== true) throw new Error(`the baseline/candidate pair is not within identical authorized workload scope (${c.fair.reasons.join('; ')})`);
      for (const side of ['repo', 'installed']) {
        const s = side === 'repo' ? c.repoSamples : c.instSamples;
        if (!Array.isArray(s) || s.length !== 2 || !s.every((v) => isSaneMs(v))) throw new Error(`${side} side has no real sample set (${JSON.stringify(s)})`);
      }
      if (c.timeGate.status !== 'measured') throw new Error(`the elapsed-time gate is not measured (${JSON.stringify(c.timeGate)})`);
      const part = rec.scopeRetention.partitionExcluded;
      if (!Array.isArray(part) || part.length !== 1 || !part[0].rationale.includes('materially different workload')) throw new Error(`a materially different workload was not excluded (${JSON.stringify(part)})`);
      const file = persistRowEvidence('202', { fair: c.fair, repoSamples: c.repoSamples, instSamples: c.instSamples, timeGate: c.timeGate, partitionExcluded: part });
      if (readArtifact('202').fair.fair !== true) throw new Error('the persisted 202 evidence does not carry the recorded fairness');
    });

    it(title('205', SENTENCES['205'], 'driven: track the outcome-emit seam impact on the developer feedback line and final wall time from real stage-off vs stage-on CLI runs, with the shipped capacityChanges naming the config-state change'), { timeout: 300_000 }, async () => {
      assertSentence('205', SENTENCES['205']);
      const rec = await lane5Record();
      assertRowIdentity('205', `[V5-15:205] "${SENTENCES['205']}"`, 'lane5-a/205');
      const im = rec.impact;
      if (!isSaneMs(im.stageOffMedianMs) || !isSaneMs(im.stageOnMedianMs)) throw new Error(`the tracked wall times are not real measurements (${im.stageOffMedianMs}/${im.stageOnMedianMs})`);
      if (!Number.isFinite(im.deltaPct)) throw new Error(`the measured impact has no real delta (${JSON.stringify(im.deltaPct)})`);
      if (im.uxLineAlwaysPrinted !== true) throw new Error('the developer-facing confirmation line was not preserved on every run');
      if (im.capacityChangeFlagged !== true || !im.changes.some((c) => c.what === 'cache-state')) throw new Error(`the config-state change between the two modes was not named (${JSON.stringify(im.changes)})`);
      const file = persistRowEvidence('205', { impact: im });
      if (readArtifact('205').impact.deltaPct !== im.deltaPct) throw new Error('the persisted 205 evidence does not carry the tracked impact');
    });
  });
}
