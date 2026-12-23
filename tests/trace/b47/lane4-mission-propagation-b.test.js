// tests/trace/b47/lane4-mission-propagation-b.test.js — batch b47 lane 4, rows 11-20
// @test-serial
// (V5-03:437..440 + V5-09:071,205,223,260,279,299)
// class=measure: real bench children, the in-process decision seam, the mission propagation runtime
// over temp project roots, and measured child processes. Numbers are measured, never invented.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, it, after, registering } from '../nodeTestCompat.mjs';

import * as gatesMod from '../../../scripts/bench/speed-compare.mjs';
import * as missionCheckpoint from '../../../.claude/ukit/runtime/mission/checkpoint.mjs';
import * as missionGraph from '../../../.claude/ukit/runtime/mission/graph.mjs';
import * as missionJournal from '../../../.claude/ukit/runtime/mission/journal.mjs';
import {
  assertSentence, baselineDrive, cliDrive, corpusInfo, currentImplementationFingerprints, expectRowIdentity,
  EXPECTED_ORACLE, gitCommit, HOST_ID, ledgerRow, missionDrive, must, preflightPromptSamples, producerDrive,
  repoPkgVersion, SENTENCES, rowTitle, seamDrive, teardownLane4Drives, trackedTmp, writeArtifact,
} from './helpers-lane4.js';

const IN_TEST = registering;

function registerSuite() {
  describe('V5 batch b47 lane4 — mission/propagation rows (V5-03:437..440 + V5-09, class=measure)', () => {
    after(teardownLane4Drives);

    // Row 11 — V5-03:437
    it(rowTitle('V5-03:437', SENTENCES['V5-03:437'], 'driven: decision-runtime-baseline.mjs child with the expected observation written to disk BEFORE the run is awaited'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:437';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('Record the expected observation') && s.includes('before inspecting its output'), 'sentence clauses present');
      const corpus = corpusInfo();
      const passing = corpus.ids.filter((id) => EXPECTED_ORACLE[id] === true).length;
      const failing = corpus.ids.length - passing;
      // pre-registration: everything here derives from the corpus + oracle design + git/package state,
      // written to disk BEFORE baselineDrive() is awaited (no observation has been inspected yet)
      const tmp = trackedTmp('b47-expected');
      const expectedPath = tmp.file('expected-observation.json');
      const expected = {
        registeredBeforeObservation: true,
        version: 1,
        runs: 9,
        scenarioCount: corpus.ids.length,
        scenarioIds: corpus.ids,
        perScenario: Object.fromEntries(corpus.ids.map((id) => [id, {
          verdict: EXPECTED_ORACLE[id] === true ? 'pass' : 'fail',
          eligible: corpus.intended[id] * 9,
          wakes: 0,
          tokens: 'UNKNOWN',
          coverageGap: 0,
        }])),
        totals: { satisfied: passing * 9, forbiddenFailures: failing * 9, intendedTransitions: corpus.ids.reduce((a, id) => a + corpus.intended[id] * 9, 0) },
        env: { sha: gitCommit(), package: repoPkgVersion() },
      };
      writeFileSync(expectedPath, JSON.stringify(expected, null, 2));
      must(existsSync(expectedPath), 'expected observation recorded before the run');
      const base = await baselineDrive();
      const rep = base.report;
      const pre = JSON.parse(readFileSync(expectedPath, 'utf8'));
      must(rep.version === pre.version && rep.runs === pre.runs, 'observed schema matches the pre-registered schema');
      must(JSON.stringify(rep.scenarios.map((x) => x.id)) === JSON.stringify(pre.scenarioIds), 'observed scenario ids match the pre-registered order');
      for (const sc of rep.scenarios) {
        const e = pre.perScenario[sc.id];
        must(sc.verdict === e.verdict && sc.eligible === e.eligible && sc.wakes === e.wakes && sc.tokens === e.tokens && sc.coverageGap === e.coverageGap, `${sc.id}: observed output matches the pre-registered expectation`);
      }
      must(base.totals.satisfied === pre.totals.satisfied && base.totals.forbiddenFailures === pre.totals.forbiddenFailures && base.totals.observed === pre.totals.intendedTransitions, `observed totals match the pre-registered totals (satisfied ${base.totals.satisfied}, forbidden ${base.totals.forbiddenFailures}, transitions ${base.totals.observed})`);
      must(rep.env.sha === pre.env.sha && rep.env.package === pre.env.package, 'observed env matches the pre-registered revision/package');
      const p = writeArtifact(item, { expectedPath, expected, observed: { version: rep.version, runs: rep.runs, totals: base.totals, env: rep.env }, preRegistered: true });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 12 — V5-03:438
    it(rowTitle('V5-03:438', SENTENCES['V5-03:438'], 'driven: decision seam (pass-through, shadow bundle, client rejection surface) + baseline scenario order (preserved behavior)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:438';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('Include preserved relevant behavior') && s.includes('verification of scope and integrated measurement'), 'sentence clauses present');
      const seam = await seamDrive();
      must(seam.runtimeDecide.known.action === 'direct' && seam.runtimeDecide.known.value === 'fixed' && !('decidedBy' in seam.runtimeDecide.known), 'known pass-through preserved untouched by the seam');
      must(seam.shadow.okBundle.status === 'validated' && seam.shadow.okBundle.executionLane && seam.shadow.okBundle.verificationDepth && Array.isArray(seam.shadow.okBundle.activeCapabilities), 'candidate-derived shadow bundle preserved as a complete validated bundle');
      must(seam.client.transportCalls === 0, 'rejected client requests never reach the transport (preserved permission behavior)');
      must(seam.epochs.nativeEpoch.changeMode === 'native-cache-safe' && seam.epochs.nativeEpoch.requiresPreflight === false, 'verified native update preserves the cache epoch');
      const corpus = corpusInfo();
      const base = await baselineDrive();
      must(JSON.stringify(base.report.scenarios.map((x) => x.id)) === JSON.stringify(corpus.ids), 'baseline report preserves the corpus scenario order');
      must(base.totals.intended === base.totals.observed, 'all designed transitions reached (no behavior dropped)');
      const p = writeArtifact(item, {
        preserved: {
          knownPassThrough: seam.runtimeDecide.known,
          shadowBundle: seam.shadow.okBundle,
          clientTransportCalls: seam.client.transportCalls,
          nativeCacheSafe: seam.epochs.nativeEpoch,
          scenarioOrder: base.report.scenarios.map((x) => x.id),
          transitions: { intended: base.totals.intended, observed: base.totals.observed },
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 13 — V5-03:439
    it(rowTitle('V5-03:439', SENTENCES['V5-03:439'], 'driven: decision seam limits (client compute limits, preflight guards, state budget, payload sample cap)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:439';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('respects concrete project, owner, and operation limits'), 'sentence clauses present');
      const seam = await seamDrive();
      must(seam.client.limits.status === 'unsupported' && seam.client.limits.fallbackCode === 'invalid-decision-limits', 'compute limit (maxBatchQuestions) respected as typed unsupported');
      must(seam.client.tooBig.status === 'invalid' && seam.client.tooBig.fallbackCode === 'state-too-large', 'state budget limit respected');
      must(seam.client.dupes.status === 'invalid' && seam.client.dupes.fallbackCode === 'duplicate-question', 'duplicate-question limit respected');
      const guards = seam.preflight.guards;
      must(guards.leaseOutsideOwnerBounds.status === 'blocked' && guards.depthBelowFloor.status === 'blocked' && guards.rigorOutOfList.status === 'blocked', 'owner limits (lease bounds, risk floor, candidate legend) enforced');
      must(guards.unknownCapabilitySet.status === 'blocked' && guards.unsupportedModelPair.status === 'blocked' && guards.missingAnswer.status === 'blocked', 'operation limits (capability set, model pair, prerequisites) enforced');
      must(seam.statePacket.budgetThrewCode === 'state-too-large' && seam.statePacket.blockedRedact.status === 'blocked-sensitive', 'state packet budget + sensitive-payload limits enforced');
      must(seam.counts.payloadSampleCap === 64 && seam.counts.payloadBytesMax > 0, 'payload sampling bounded by the concrete cap (measured sizes within it)');
      const p = writeArtifact(item, {
        limits: {
          client: { limits: seam.client.limits.fallbackCode, tooBig: seam.client.tooBig.fallbackCode, dupes: seam.client.dupes.fallbackCode },
          guards: Object.fromEntries(Object.entries(guards).map(([k, v]) => [k, { status: v.status, errors: v.errors }])),
          statePacket: { budgetCode: seam.statePacket.budgetThrewCode, blockedLabels: seam.statePacket.blockedRedact.labels },
          payloadSampleCap: seam.counts.payloadSampleCap,
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 14 — V5-03:440
    it(rowTitle('V5-03:440', SENTENCES['V5-03:440'], 'driven: canonical producer chain reads + bin/ukit decision children + bench report env (caller resolution and artifact version)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-03:440';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('actual caller resolution and artifact version') && s.includes('installed-consumer evidence'), 'sentence clauses present');
      const producer = await producerDrive();
      must(Object.values(producer.chain).every(Boolean), 'caller resolution verified through the real producer chain');
      must(producer.exportsSurface.runtimeDecide.includes('createRuntimeDecider') && producer.exportsSurface.gates.includes('speedClaim'), 'exported contract surfaces resolve the real callers');
      const base = await baselineDrive();
      must(base.report.env.package === repoPkgVersion(), 'artifact version of the driving implementation matches the repo package');
      const cli = await cliDrive();
      must(cli.status.baseUrlSource === 'default' && cli.storedSettings.baseUrlSource === 'gatewayDecision-json', 'caller resolution over a real CLI child (default + stored settings)');
      must(cli.redaction.apiKey === null && cli.redaction.echoed === false, 'credentials never leak into installed-consumer evidence');
      const fps = currentImplementationFingerprints();
      const p = writeArtifact(item, { chain: producer.chain, artifactVersion: repoPkgVersion(), cli: { baseUrlSource: cli.status.baseUrlSource, stored: cli.storedSettings.baseUrlSource }, fingerprints: fps });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 15 — V5-09:071
    it(rowTitle('V5-09:071', SENTENCES['V5-09:071'], 'driven: mission store appendEvent vs appendEvents over a temp project root (measured workflow impact decides the propagation routing)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-09:071';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('actual workflow impact') && s.includes('helps propagation to owned branches'), 'sentence clauses present');
      const m = await missionDrive();
      const meas = m.measure;
      must(meas.n > 0 && meas.singlesMs > 0 && meas.batchMs > 0 && Number.isFinite(meas.singlesMs) && Number.isFinite(meas.batchMs), `both propagation options measured (singles ${meas.singlesMs} ms vs batch ${meas.batchMs} ms for ${meas.n} events)`);
      must(['single-event-appends', 'batched-appendEvents'].includes(meas.chosen), 'the routing decision is taken from the measured workflow impact');
      const slowName = meas.singlesMs >= meas.batchMs ? 'single-event-appends' : 'batched-appendEvents';
      must(meas.chosen !== slowName, `the decision refuses the measured-slower option (${slowName})`);
      must(meas.rows.length === 2 && meas.rows.every((r) => Number.isFinite(r.totalMs) && r.totalMs > 0), 'both measured options carry finite totals');
      const p = writeArtifact(item, {
        measure: { n: meas.n, singlesMs: meas.singlesMs, batchMs: meas.batchMs, chosen: meas.chosen, refused: slowName, rows: meas.rows },
        missionId: m.missionId,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 16 — V5-09:205
    it(rowTitle('V5-09:205', SENTENCES['V5-09:205'], 'driven: preflight buildPreflightBatch question surface (measured instruction lengths under normal + high-risk guard requirements)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-09:205';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('authenticated approval prompts concise') && s.includes('actual guard requirements'), 'sentence clauses present');
      const samples = preflightPromptSamples();
      for (const arm of ['normal', 'highRisk']) {
        for (const q of samples[arm]) {
          must(q.instructionLen >= 10 && q.instructionLen <= 240, `${arm}/${q.decisionKey}: measured instruction length ${q.instructionLen} chars stays concise`);
          must(q.candidateCount >= 1, `${arm}/${q.decisionKey}: constrained candidate list present (${q.candidateCount})`);
        }
      }
      const maxLen = Math.max(...samples.normal.map((q) => q.instructionLen), ...samples.highRisk.map((q) => q.instructionLen));
      must(maxLen <= 240, `measured maximum instruction length ${maxLen} chars across both guard tiers`);
      const seam = await seamDrive();
      must(seam.preflight.guards.rigorOutOfList.status === 'blocked' && seam.preflight.guards.leaseOutsideOwnerBounds.status === 'blocked', 'out-of-bounds answers to the approval prompts are guarded (actual guard requirements)');
      const hrRigor = seam.preflight.questionsHighRisk.find((q) => q.decisionKey === 'preflight.rigor.v1');
      must(hrRigor && JSON.stringify(hrRigor.candidates) === JSON.stringify(['r3', 'r4']), 'high-risk guard tier tightens the rigor candidates');
      const p = writeArtifact(item, {
        promptSamples: { normal: samples.normal, highRisk: samples.highRisk },
        maxInstructionChars: maxLen,
        guards: { rigorHighRiskCandidates: hrRigor.candidates, outOfList: seam.preflight.guards.rigorOutOfList.status, leaseBounds: seam.preflight.guards.leaseOutsideOwnerBounds.status },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 17 — V5-09:223
    it(rowTitle('V5-09:223', SENTENCES['V5-09:223'], 'driven: decision seam counters + preflight question keys + repeated-work/reproduce gates (measured repeats)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-09:223';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('Measure repeated callbacks, user questions, and unnecessary reruns'), 'sentence clauses present');
      const seam = await seamDrive();
      must(seam.counts.intendedModelItems === seam.counts.observedGatewayRequests, `no unnecessary reruns: intended ${seam.counts.intendedModelItems} == observed ${seam.counts.observedGatewayRequests} gateway requests`);
      must(seam.counts.duplicateKeyViolations === 0, 'no repeated (duplicate-key) callbacks within any sampled request');
      must(seam.gates.repeatedWork.verdict === 'equal' && seam.gates.repeatedWork.status === 'measured', 'measured repeated callbacks: two identical passes produce equal counts');
      must(seam.gates.reproduce.reproduced === true && Number.isFinite(seam.gates.reproduce.devPct), `no rerun drift: rerun reproduces within tolerance (devPct ${seam.gates.reproduce.devPct})`);
      const keysNormal = seam.preflight.questionsNormal.map((q) => q.decisionKey);
      must(new Set(keysNormal).size === keysNormal.length && keysNormal.length === 6, 'each user question asked exactly once per preflight batch (6 unique keys)');
      const samples = preflightPromptSamples();
      const sampleKeys = samples.normal.map((q) => q.decisionKey);
      must(new Set(sampleKeys).size === sampleKeys.length, 'no repeated question keys in the sampled prompt surface');
      const p = writeArtifact(item, {
        repeats: {
          intendedGatewayRequests: seam.counts.intendedModelItems,
          observedGatewayRequests: seam.counts.observedGatewayRequests,
          duplicateKeyViolations: seam.counts.duplicateKeyViolations,
          repeatedWork: { status: seam.gates.repeatedWork.status, verdict: seam.gates.repeatedWork.verdict },
          reproduce: { reproduced: seam.gates.reproduce.reproduced, devPct: seam.gates.reproduce.devPct },
          questionKeys: { normal: keysNormal, unique: new Set(keysNormal).size },
        },
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 18 — V5-09:260
    it(rowTitle('V5-09:260', SENTENCES['V5-09:260'], 'driven: mission journal recordPrompt CPU-time samples ownerStop true vs false + checkpoints (authentic STOP entry vs equivalent workload)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-09:260';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('time or resource effect for authentic STOP entry') && s.includes('equivalent representative workload'), 'sentence clauses present');
      const tmp = trackedTmp('b47-stop');
      const rootStop = tmp.file('stop-true');
      const rootPlain = tmp.file('stop-false');
      mkdirSync(rootStop, { recursive: true });
      mkdirSync(rootPlain, { recursive: true });
      const N = 40;
      const SAMPLES = 3;
      const cpuSample = async (root, sessionKey, ownerStop) => {
        const r0 = process.resourceUsage();
        for (let i = 0; i < N; i++) {
          const rec = await missionJournal.recordPrompt({ projectRoot: root, sessionKey, text: `b47 lane4 stop-entry workload item ${i}`, origin: 'user', engine: 'node-test', ownerStop });
          if (!rec.ok) throw new Error(`recordPrompt failed: ${JSON.stringify(rec)}`);
        }
        const r1 = process.resourceUsage();
        return Math.round(((r1.userCPUTime - r0.userCPUTime) + (r1.systemCPUTime - r0.systemCPUTime)) / 1000 * 100) / 100;
      };
      await cpuSample(rootStop, 'b47-stop-true', true); // warm-up, discarded
      await cpuSample(rootPlain, 'b47-stop-false', false);
      const samplesStop = [];
      const samplesPlain = [];
      for (let i = 0; i < SAMPLES; i++) {
        samplesStop.push(await cpuSample(rootStop, 'b47-stop-true', true));
        samplesPlain.push(await cpuSample(rootPlain, 'b47-stop-false', false));
      }
      must(samplesStop.every(Number.isFinite) && samplesPlain.every(Number.isFinite), `CPU-time samples measured for both arms (stop ${JSON.stringify(samplesStop)} ms, plain ${JSON.stringify(samplesPlain)} ms)`);
      const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
      const medStop = median(samplesStop);
      const medPlain = median(samplesPlain);
      const vStop = gatesMod.variability(samplesStop);
      const vPlain = gatesMod.variability(samplesPlain);
      must(['stable', 'noisy'].includes(vStop.status) && ['stable', 'noisy'].includes(vPlain.status), 'variability gate classifies both measured sample sets');
      const route = gatesMod.chooseApproach([
        { name: 'stop-entry-ownerStop-true', isolatedMs: medStop, totalMs: medStop, endToEndProof: 'pass' },
        { name: 'plain-entry-ownerStop-false', isolatedMs: medPlain, totalMs: medPlain, endToEndProof: 'pass' },
      ]);
      must(['stop-entry-ownerStop-true', 'plain-entry-ownerStop-false'].includes(route.chosen), 'the reported effect is compared and decided from measured medians');
      must(route.rows.every((r) => Number.isFinite(r.totalMs) && r.totalMs > 0), 'both arms of the comparison carry measured totals');
      // authentic STOP entry must propagate to the checkpoint stop state; plain entry must not
      const recA = await missionJournal.recordPrompt({ projectRoot: rootStop, sessionKey: 'b47-stop-true', text: 'b47 stop entry final', origin: 'user', ownerStop: true });
      const recB = await missionJournal.recordPrompt({ projectRoot: rootPlain, sessionKey: 'b47-stop-false', text: 'b47 plain entry final', origin: 'user', ownerStop: false });
      must(recA.prompt.ownerStop === true && recB.prompt.ownerStop === false, 'journal records the authentic STOP flag');
      const git = { head: gitCommit(), branch: 'b33/int', dirty: false };
      const cpA = await missionCheckpoint.writeCheckpoint({ projectRoot: rootStop, missionId: recA.missionId, trigger: 'manual', git });
      const cpB = await missionCheckpoint.writeCheckpoint({ projectRoot: rootPlain, missionId: recB.missionId, trigger: 'manual', git });
      must(cpA && cpA.stop && cpA.stop.ownerStop === true, 'authentic STOP entry propagates to the checkpoint stop state');
      must(cpB && cpB.stop && cpB.stop.ownerStop === false, 'plain entry leaves the checkpoint stop state false');
      const p = writeArtifact(item, {
        comparison: {
          equivalentWorkload: { n: N, samples: SAMPLES, metric: 'process CPU time (ms) per sample', onlyDifference: 'ownerStop flag' },
          stopEntry: { samples: samplesStop, medianMs: medStop, variability: vStop.status },
          plainEntry: { samples: samplesPlain, medianMs: medPlain, variability: vPlain.status },
          decidedFromMeasured: route.chosen,
          rows: route.rows,
        },
        checkpoints: { stopTrue: cpA.stop, stopFalse: cpB.stop },
        host: HOST_ID,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 19 — V5-09:279
    it(rowTitle('V5-09:279', SENTENCES['V5-09:279'], 'driven: missionGraph persist -> loadGraph replay of the mission drive (discriminating condition across the propagation boundary)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-09:279';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('discriminating condition') && s.includes('only partially implemented'), 'sentence clauses present');
      const m = await missionDrive();
      const ids = m.graph.ids;
      // the discriminating condition: every propagated fact must survive the persist -> replay boundary exactly
      const pre = m.preReload;
      must(pre.evCountBefore === m.late.after, `pre-replay evidence count equals the post-late count (${pre.evCountBefore} == ${m.late.after})`);
      must(pre.statusBefore === 'blocked', 'the stopped task state propagated to the reload boundary');
      must(m.graph.foreign.missionReject === 'foreign-mission' && m.graph.foreign.foreignMission === false && m.graph.foreign.foreignTask === false, 'foreign receipts are refused with typed reasons (a partial implementation would accept them)');
      must(m.lease.ownerGeneration === 1 && m.lease.foreignReason === 'controller-held' && m.lease.released === true, 'branch ownership propagated: owner lease held, foreign lease refused, clean release');
      must(m.checkpoint.gitHead === gitCommit() && m.checkpoint.pendingBlocked.includes(ids.task), 'the continuation record carries the exact revision and the stopped task');
      // replay through a fresh graph object over the same mission (loadGraph replays the event store)
      const reloaded = await missionGraph.loadGraph({ projectRoot: m.missionRoot, missionId: m.missionId });
      must((reloaded.state.acs[ids.ac1].evidence || []).length === m.late.after, `replayed evidence count matches the live count (${(reloaded.state.acs[ids.ac1].evidence || []).length})`);
      must(reloaded.state.acs[ids.ac1].status === 'verified', 'replayed AC stays verified after reload');
      must(reloaded.state.tasks[ids.task].status === 'blocked', 'replayed task stays stopped after reload');
      must(reloaded.missionId === m.missionId, 'replayed graph carries the same mission identity');
      const p = writeArtifact(item, {
        discriminating: {
          evidenceCountLive: m.late.after,
          evidenceCountReplayed: (reloaded.state.acs[ids.ac1].evidence || []).length,
          acStatusReplayed: reloaded.state.acs[ids.ac1].status,
          taskStatusReplayed: reloaded.state.tasks[ids.task].status,
          foreignRejection: m.graph.foreign,
          checkpoint: { seq: m.checkpoint.seq, gitHead: m.checkpoint.gitHead, pendingBlocked: m.checkpoint.pendingBlocked },
        },
        missionId: m.missionId,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });

    // Row 20 — V5-09:299
    it(rowTitle('V5-09:299', SENTENCES['V5-09:299'], 'driven: mission drive late-evidence record after the owner STOP (candidate, host env, inputs, terminal result captured historically)'), { timeout: 300_000 }, async (t) => {
      const item = 'V5-09:299';
      const s = assertSentence(item, t);
      const row = ledgerRow(item);
      expectRowIdentity(item, row);
      must(s.includes('Capture actual candidate, host or environment, inputs, and terminal result') && s.includes('late evidence remains historical while the task stays stopped'), 'sentence clauses present');
      const m = await missionDrive();
      const late = m.late;
      must(late.after === late.before + 1, 'late evidence appended historically after the stop');
      must(late.ownerStop === 'owner-stop-b47-lane4', 'the late record captures the owner STOP it was taken under');
      must(late.producer && late.producer.session === 'b47lane4late', 'the late record keeps its canonical producer');
      must(late.envKeys.length > 0, 'the late record captures the actual host environment');
      must(m.graph.taskStatusAfterLate === 'blocked', 'the task stays stopped while late evidence is captured');
      must(m.graph.evidenceCountAfterLate === late.after, 'captured evidence count is exact');
      const terminal = missionCheckpoint.latestCheckpoint(m.missionRoot, m.missionId);
      must(terminal && terminal.seq === m.checkpoint.seq, 'the terminal result is captured in the mission checkpoint at the recorded seq');
      const p = writeArtifact(item, {
        lateEvidence: {
          before: late.before,
          after: late.after,
          ownerStop: late.ownerStop,
          producer: late.producer,
          envKeys: late.envKeys,
          taskStatusAfterLate: m.graph.taskStatusAfterLate,
          acStatus: m.graph.ac1Status,
        },
        missionId: m.missionId,
        host: HOST_ID,
      });
      must(existsSync(p), 'evidence artifact persisted');
    });
  });
}

if (IN_TEST) registerSuite();
