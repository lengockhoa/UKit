// Batch-42 lane 5, file B of 2 — V5-15 (single workstream): measured recommendation/scope/speed
// control drives, continued. Rows here: 208 earlier data/settings/generated-copy dependencies ·
// 216 credible selection for the measured bottleneck · 219 reuse of unchanged-evidence findings ·
// 220 requirement/scope references retained · 222 actual diff+resources vs authorized scope ·
// 224 proof parity + measured performance · 227 Vietnamese outcome report · 257 intended vs
// observed counts (project/master binding, duplication) · 260 binding time/resource vs equivalent
// workload · 287 time to verified result vs meaningful baseline.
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
  describe('b42 lane5 B — V5-15 measured speed control (dependencies, selection, reuse, scope, parity, VN report, binding counts, verified result)', () => {
    after(() => { teardownLane5Drives(); });

    it(title('208', SENTENCES['208'], 'driven: re-verify a consumed Safe Patch baseline, a corrupted rollback blob, a missing file and a shared-risk over-budget edit in a fresh process, plus the tight deltaMaxDiffCells setting flip, all through the real verifyPostEdit'), { timeout: 300_000 }, async () => {
      assertSentence('208', SENTENCES['208']);
      const rec = await lane5Record();
      assertRowIdentity('208', `[V5-15:208] "${SENTENCES['208']}"`, 'lane5-b/208');
      const p = rec.postEdit.probes;
      if (p.consumed.status !== 'skipped' || p.consumed.reason !== 'no-backup') throw new Error(`earlier data (the consumed baseline row) does not steer the current behavior (${JSON.stringify(p.consumed)})`);
      if (p.corruptedBlob.status !== 'skipped' || p.corruptedBlob.reason !== 'no-backup') throw new Error(`the generated rollback copy does not gate the current behavior via beforeHash (${JSON.stringify(p.corruptedBlob)})`);
      if (p.missingAfter.status !== 'skipped' || p.missingAfter.reason !== 'missing-after') throw new Error(`the missing-after case is not captured (${JSON.stringify(p.missingAfter)})`);
      if (p.blocked.status !== 'blocked' || p.blocked.delta.changedLines !== 130) throw new Error(`the shared-risk over-budget edit is not really blocked (${JSON.stringify(p.blocked)})`);
      const s = rec.postEdit.storedSettings;
      if (s.algorithmWithTightCells !== 'bounded-fallback' || !(s.cellCount > 60)) throw new Error(`the stored setting does not change the current behavior (${JSON.stringify(s)})`);
      const file = persistRowEvidence('208', { probes: p, storedSettings: s });
      if (readArtifact('208').probes.consumed.reason !== 'no-backup') throw new Error('the persisted 208 evidence does not carry the recorded dependency probes');
    });

    it(title('216', SENTENCES['216'], 'driven: run the shipped optimizationGate over the real >=2-sample post-edit warm baseline, the named ordinary task entry and the observed delta-diff bottleneck, refusing a single-sample baseline and an unobserved bottleneck'), { timeout: 300_000 }, async () => {
      assertSentence('216', SENTENCES['216']);
      const rec = await lane5Record();
      assertRowIdentity('216', `[V5-15:216] "${SENTENCES['216']}"`, 'lane5-b/216');
      const g = rec.gates;
      if (g.allowed.allowed !== true) throw new Error(`the gate did not allow the optimization on the real 2-sample baseline (${g.allowed.missing.join('; ')})`);
      if (g.noBaseline.allowed !== false || !g.noBaseline.missing.some((m) => m.includes('reproducible baseline'))) throw new Error('the gate did not refuse the single-sample baseline');
      if (g.noBottleneck.allowed !== false || !g.noBottleneck.missing.some((m) => m.includes('bottleneck'))) throw new Error('the gate did not refuse the unobserved bottleneck');
      if (rec.postEdit.warmSamples.length !== 2 || !rec.postEdit.warmSamples.every((v) => isSaneMs(v))) throw new Error(`the gate baseline is not a real 2-sample measurement (${JSON.stringify(rec.postEdit.warmSamples)})`);
      const file = persistRowEvidence('216', { gates: g, warmSamples: rec.postEdit.warmSamples, coldSamples: rec.postEdit.coldSamples });
      if (readArtifact('216').gates.allowed.allowed !== true) throw new Error('the persisted 216 evidence does not carry the recorded gate');
    });

    it(title('219', SENTENCES['219'], 'driven: reuse the recorded repo baseline as the meaningful reference for the fresh verified-result run through the shipped reproduce gate, keep --list read-only, and keep the consumed-baseline refusal standing'), { timeout: 300_000 }, async () => {
      assertSentence('219', SENTENCES['219']);
      const rec = await lane5Record();
      assertRowIdentity('219', `[V5-15:219] "${SENTENCES['219']}"`, 'lane5-b/219');
      const vr = rec.verifiedResult;
      if (!Number.isFinite(vr.reproduce.devPct) || typeof vr.reproduce.reproduced !== 'boolean') throw new Error(`the fresh run was not evaluated against the unchanged recorded evidence (${JSON.stringify(vr.reproduce)})`);
      if (!(vr.runMs > 0)) throw new Error(`the reused-finding comparison has no real fresh sample (${JSON.stringify(vr.runMs)})`);
      if (rec.feedback.list.readOnly !== true) throw new Error('--list was not confirmed read-only');
      if (rec.postEdit.probes.consumed.reason !== 'no-backup') throw new Error('the unchanged evidence did not keep its recorded finding (the consumed baseline was re-baselined)');
      const file = persistRowEvidence('219', { verifiedResult: vr, list: rec.feedback.list, consumedReason: rec.postEdit.probes.consumed.reason });
      if (readArtifact('219').verifiedResult.runMs !== vr.runMs) throw new Error('the persisted 219 evidence does not carry the recorded reuse');
    });

    it(title('220', SENTENCES['220'], 'driven: rebuild the baseline record after the measured change and require byte-identical output obligations, authorizations and release criteria while the operationRef and candidate fingerprint move, with partitionByWorkload excluding a different-scope run'), { timeout: 300_000 }, async () => {
      assertSentence('220', SENTENCES['220']);
      const rec = await lane5Record();
      assertRowIdentity('220', `[V5-15:220] "${SENTENCES['220']}"`, 'lane5-b/220');
      const s = rec.scopeRetention;
      if (s.outputObligationsRetained !== true) throw new Error('the explicit requirement references (output obligations) were not retained');
      if (s.authorizationsRetained !== true || s.releaseCriteriaRetained !== true) throw new Error('the scope references (authorizations / release criteria) were not retained');
      if (s.operationRefMoved !== true) throw new Error('the observed operation did not actually move forward — nothing was measured after the change');
      if (!Array.isArray(s.partitionExcluded) || s.partitionExcluded.length !== 1) throw new Error(`the different-scope run was not excluded (${JSON.stringify(s.partitionExcluded)})`);
      const file = persistRowEvidence('220', { scopeRetention: s });
      if (readArtifact('220').scopeRetention.outputObligationsRetained !== true) throw new Error('the persisted 220 evidence does not carry the retained references');
    });

    it(title('222', SENTENCES['222'], 'driven: reconcile the real LCS delta (1-line ok, 130-line blocked at the 120 budget) and the whole-project guard diff (only the backup manifest moves) with the authorized Safe Patch scope'), { timeout: 300_000 }, async () => {
      assertSentence('222', SENTENCES['222']);
      const rec = await lane5Record();
      assertRowIdentity('222', `[V5-15:222] "${SENTENCES['222']}"`, 'lane5-b/222');
      const pev = rec.postEdit;
      if (pev.cold.result.status !== 'ok' || pev.cold.result.delta.changedLines !== 1) throw new Error(`the in-scope delta was not reconciled exactly (${JSON.stringify(pev.cold.result.delta)})`);
      if (pev.probes.blocked.status !== 'blocked' || pev.probes.blocked.delta.changedLines !== 130 || !pev.probes.blocked.message.includes('changedLines=130/120')) throw new Error(`the over-budget diff was not reconciled against the authorized budget (${JSON.stringify(pev.probes.blocked)})`);
      if (pev.guardScopedToManifest.length !== 1 || !pev.guardScopedToManifest[0].includes('backups/2026-01-01/manifest.jsonl')) throw new Error(`the verify path moved outside its authorized scope (${JSON.stringify(pev.guardScopedToManifest)})`);
      if (rec.scopedEvidence.nothingOutsideUkitStorage !== true) throw new Error('resource use escaped the authorized scope on the feedback side too');
      if (!(pev.secondSample.warmMs > 0)) throw new Error(`the resource-cost reconciliation has no real second sample (${JSON.stringify(pev.secondSample)})`);
      const file = persistRowEvidence('222', { okDelta: pev.cold.result.delta, blocked: pev.probes.blocked, guardScopedToManifest: pev.guardScopedToManifest, warmMs2: pev.secondSample.warmMs });
      if (readArtifact('222').blocked.status !== 'blocked') throw new Error('the persisted 222 evidence does not carry the recorded reconciliation');
    });

    it(title('224', SENTENCES['224'], 'driven: run the shipped proofParity over the real requirement inventory (20 ledger rows) plus two different-candidate verifier runs, and require the lost-proof negative control to fire while the time gate stays measured'), { timeout: 300_000 }, async () => {
      assertSentence('224', SENTENCES['224']);
      const rec = await lane5Record();
      assertRowIdentity('224', `[V5-15:224] "${SENTENCES['224']}"`, 'lane5-b/224');
      const pp = rec.proofParity;
      if (pp.parity !== true) throw new Error(`proof parity does not hold on the real inventories (${pp.reasons.join('; ')})`);
      if (pp.lostProbeCaught !== true) throw new Error('the lost-proof negative control did not fire');
      if (rec.comparison.timeGate.status !== 'measured') throw new Error(`measured performance is missing (${JSON.stringify(rec.comparison.timeGate)})`);
      if (rec.comparison.record.complete !== true) throw new Error('the integrated record is not complete');
      const file = persistRowEvidence('224', { proofParity: pp, timeGateStatus: rec.comparison.timeGate.status, deltaPct: rec.comparison.timeGate.result.deltaPct });
      if (readArtifact('224').proofParity.parity !== true) throw new Error('the persisted 224 evidence does not carry the recorded parity');
    });

    it(title('227', SENTENCES['227'], 'driven: record the Vietnamese outcome report carrying the real measured medians and open items, and round-trip a Vietnamese wrong-route label byte-exact through the real feedback CLI'), { timeout: 300_000 }, async () => {
      assertSentence('227', SENTENCES['227']);
      const rec = await lane5Record();
      assertRowIdentity('227', `[V5-15:227] "${SENTENCES['227']}"`, 'lane5-b/227');
      const r = rec.reportVN;
      if (!/kết quả/i.test(r) || !/cải thiện/i.test(r) || !/còn mở/i.test(r)) throw new Error('the Vietnamese report does not name the outcome, measured improvements, and open items');
      if (!r.includes(String(rec.comparison.instMedianMs)) || !r.includes(String(rec.postEdit.warmSamples.length > 0 ? Math.round(rec.postEdit.warmSamples[0]) : -1))) throw new Error('the Vietnamese report does not carry the real measured numbers');
      const vn = rec.feedback.vietnamese;
      if (vn.byteExact !== true || vn.stored !== vn.input) throw new Error(`the Vietnamese label did not round-trip byte-exact through the real CLI (${JSON.stringify(vn)})`);
      if (rec.openItems.length < 1) throw new Error('no open items were recorded');
      const file = persistRowEvidence('227', { reportVN: r, vietnamese: vn, openItems: rec.openItems, instMedianMs: rec.comparison.instMedianMs });
      if (readArtifact('227').vietnamese.byteExact !== true) throw new Error('the persisted 227 evidence does not carry the recorded Vietnamese facts');
    });

    it(title('257', SENTENCES['257'], 'driven: compare the intended one-record-per-invocation against the observed manual-line and segment-record counts across project-config, master-HOME-config and merged bindings, requiring zero duplication'), { timeout: 300_000 }, async () => {
      assertSentence('257', SENTENCES['257']);
      const rec = await lane5Record();
      assertRowIdentity('257', `[V5-15:257] "${SENTENCES['257']}"`, 'lane5-b/257');
      const b = rec.bindingCounts;
      if (b.project.invocations !== 2 || b.project.manual !== 2 || b.project.outcomes !== 2) throw new Error(`project binding counts diverge from the intended one-record-per-invocation (${JSON.stringify(b.project)})`);
      if (b.home.invocations !== 1 || b.home.outcomes !== 1) throw new Error(`master (HOME) binding counts diverge (${JSON.stringify(b.home)})`);
      if (b.both.invocations !== 1 || b.both.manual !== 1 || b.both.outcomes !== 1) throw new Error(`the merged project+master binding duplicated records (${JSON.stringify(b.both)})`);
      if (b.noDuplication !== true) throw new Error('the duplication risk materialized');
      if (rec.feedback.stageOff.outcomeCount !== 0 || rec.feedback.stageOff.manualCount !== 2) throw new Error(`the stage-off control did not stay silent on outcomes (${JSON.stringify(rec.feedback.stageOff)})`);
      const file = persistRowEvidence('257', { bindingCounts: b, stageOff: rec.feedback.stageOff, stageOnProject: rec.feedback.stageOnProject });
      if (readArtifact('257').bindingCounts.noDuplication !== true) throw new Error('the persisted 257 evidence does not carry the recorded counts');
    });

    it(title('260', SENTENCES['260'], 'driven: compare the measured time and peak-RSS of the project-bound vs master-bound config sources at the identical effective stage setting and workload through the shipped fairComparison + resource gates'), { timeout: 300_000 }, async () => {
      assertSentence('260', SENTENCES['260']);
      const rec = await lane5Record();
      assertRowIdentity('260', `[V5-15:260] "${SENTENCES['260']}"`, 'lane5-b/260');
      const c = rec.comparison;
      if (c.fair.fair !== true) throw new Error(`the binding comparison is not at an equivalent representative workload (${c.fair.reasons.join('; ')})`);
      if (!isSaneMs(c.repoMedianMs) || !isSaneMs(c.instMedianMs)) throw new Error(`the binding time comparison has no real measured medians (${c.repoMedianMs}/${c.instMedianMs})`);
      const cr = c.childResources;
      for (const side of ['repo', 'installed']) {
        if (!(cr[side].peakRssBytes > 0)) throw new Error(`${side} binding run carries no real peak RSS (${JSON.stringify(cr[side])})`);
      }
      if (c.record.gates.elapsedTime.status !== 'measured' || c.record.gates.resourceUsage.status !== 'measured') throw new Error('the time/resource gates are not both measured on the binding pair');
      if (rec.bindingCounts.project.outcomes !== rec.bindingCounts.project.invocations || rec.bindingCounts.home.outcomes !== rec.bindingCounts.home.invocations) throw new Error(`the two binding sources did not produce the same effective stage behavior (one outcome per invocation on each side: project ${rec.bindingCounts.project.outcomes}/${rec.bindingCounts.project.invocations}, home ${rec.bindingCounts.home.outcomes}/${rec.bindingCounts.home.invocations})`);
      const file = persistRowEvidence('260', { fair: c.fair, repoMedianMs: c.repoMedianMs, instMedianMs: c.instMedianMs, childResources: cr, bindingCounts: rec.bindingCounts });
      if (readArtifact('260').fair.fair !== true) throw new Error('the persisted 260 evidence does not carry the recorded binding comparison');
    });

    it(title('287', SENTENCES['287'], 'driven: measure a fresh full feedback workflow run to its verified result (exit 0 + landed record) and compare it against the recorded baseline median through compareRuns + the shipped reproduce tolerance'), { timeout: 300_000 }, async () => {
      assertSentence('287', SENTENCES['287']);
      const rec = await lane5Record();
      assertRowIdentity('287', `[V5-15:287] "${SENTENCES['287']}"`, 'lane5-b/287');
      const vr = rec.verifiedResult;
      if (!isSaneMs(vr.runMs)) throw new Error(`time to verified result was not really measured (${JSON.stringify(vr.runMs)})`);
      if (!['faster', 'slower', 'equal'].includes(vr.verdict)) throw new Error(`the baseline comparison produced no verdict (${JSON.stringify(vr.compare)})`);
      if (!Number.isFinite(vr.deltaPct)) throw new Error(`no real delta against the meaningful baseline (${JSON.stringify(vr.deltaPct)})`);
      if (vr.compare.baselineMs !== rec.comparison.repoMedianMs) throw new Error(`the baseline is not the recorded meaningful median (${JSON.stringify(vr.compare.baselineMs)})`);
      const file = persistRowEvidence('287', { verifiedResult: vr });
      if (readArtifact('287').verifiedResult.verdict !== vr.verdict) throw new Error('the persisted 287 evidence does not carry the recorded comparison');
    });
  });
}
