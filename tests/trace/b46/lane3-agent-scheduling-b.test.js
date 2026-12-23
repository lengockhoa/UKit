// @test-serial
// b46 lane 3 — file B: ledger rows V5-04:132,137,139,141,160,173,174,190,193,281 (class=test).
// Every row drives the REAL surfaces through helpers-lane3.js memoized drives (mission graph/store/drift/closure/evidence,
// worktree-binding, omp dispatch guard, test-batches planner + the real CLI with vitest). No registry/publish/network.
import { after, it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  SENTENCES, title, must, PROVENANCE, HELPER_REF, CHECK, SURFACES,
  writeRowArtifact, teardownLane3Drives,
  dispatchDrive, graphDrive, evidenceDrive, worktreeDrive, batchesDrive, delayDriveAsync, overlapDrive,
} from './helpers-lane3.js';

after(() => { teardownLane3Drives(); });

// 132 — a session base is recorded once and never moves; isolation policy follows the real decision table.
it(title('132', SENTENCES['132'], 'driven: recordSessionBase cached across later prompts + real isolationPolicy decision table + compile-cache env rules + data guard, numbers in artifact'), { timeout: 300_000 }, async () => {
  const w = worktreeDrive();
  must(w.baseNeverMoves === true, 'recordSessionBase records once — a later commit does not move the session base');
  must(w.claim.claimed === true, 'the base was real when recorded');
  const b = batchesDrive();
  must(b.policy.declaredReuse === false, 'the real vitest manifest declares reuseSafe=false');
  must(b.policy.polDefault.mode === 'fresh-process-batch', 'default vitest policy is fresh-process-batch');
  must(b.policy.polCargo.mode === 'fresh-process-batch' && String(b.policy.polCargo.reasons.join(' ')).includes('reuseSafe=false'), 'cargo refuses persistent reuse for a real stated reason');
  must(b.policy.polUnknown === 'fresh-process-batch', 'an unknown framework falls back to fresh-process-batch');
  must(b.policy.polReuse.mode === 'persistent-reuse', 'measured evidence with the persistent flag selects persistent-reuse');
  must(b.compileCache.auto && Boolean(b.compileCache.auto.NODE_COMPILE_CACHE), 'compile cache env is set for real');
  must(b.compileCache.userOverrideEmpty === true && b.compileCache.offEmpty === true && b.compileCache.cargoEmpty === true, 'user-set env, the off-switch and non-JS adapters are left untouched');
  must(b.guard.clean === true && b.guard.flagged === true, 'the data guard passes a clean tree and flags a real change');
  const file = writeRowArtifact('132', {
    check: CHECK, helper: HELPER_REF, provenance: PROVENANCE(),
    sessionBase: { recordedOnce: w.baseNeverMoves, baseHex40: /^[0-9a-f]{40}$/.test(w.base) },
    isolationPolicy: { vitestDefault: b.policy.polDefault, cargo: b.policy.polCargo, unknown: b.policy.polUnknown, reuseWithEvidence: b.policy.polReuse, manifest: { declaredReuse: b.policy.declaredReuse } },
    compileCache: { auto: b.compileCache.auto, userOverrideEmpty: b.compileCache.userOverrideEmpty, offEmpty: b.compileCache.offEmpty, cargoEmpty: b.compileCache.cargoEmpty },
    guard: b.guard,
  });
  must(fs.existsSync(file), 'row artifact written: ' + file);
});

// 137 — what could invalidate independent changes: file bytes, environment, candidate, and steering revision.
it(title('137', SENTENCES['137'], 'driven: real evidenceStale over file/environment/candidate changes, closure stale entries, invalidateByPaths, steering revision stale + recovery'), { timeout: 300_000 }, async () => {
  const e = await evidenceDrive();
  must(e.ev.hashesBound === true && e.ev.taskRevision === 1 && e.ev.hasCandidate === true, 'recorded evidence binds real file hashes, taskRevision and a candidate');
  must(e.ev.env && typeof e.ev.env === 'object', 'the evidence carries a real environment stamp');
  must(e.fresh === true, 'fresh evidence passes the staleness check (null)');
  must(e.fileChange.staleFilesMatch === true && e.fileChange.evidenceStaleFiles.includes('src/a.js'), 'changing the exact verified bytes reports the changed file');
  must(e.closureAfterChange.staleEntry === true && e.closureAfterChange.verdict === 'not-closable', 'closureCheck marks the stale requirement and refuses to close');
  must(e.restored === true && e.closureAfterRestore.staleClean === true, 'restoring the exact verified bytes re-establishes the proof');
  must(e.envStale === true, 'an evidence stamp from another platform is stale as environment-changed');
  must(e.candStale === true, 'hash-less evidence falls back to the candidate and is stale as candidate-changed');
  must(e.steering.revision === 2 && e.steering.revisedBy !== undefined, 'steering really bumped the task revision to 2');
  must(e.steering.revisionStaleEntry === true && e.steering.recovery === true, 'closureCheck reports the revision-changed stale entry with a real recovery row (current 2 vs proven 1)');
  must(e.replayAfterSteer.bare === false && e.replayAfterSteer.rejection === 'replayed-stale-evidence', 'a bare replay after steering is refused as replayed-stale-evidence');
  must(e.replayAfterSteer.freshRun === true && e.replayAfterSteer.evidenceCount >= 2, 'a fresh executed run after steering is accepted for real');
  const g = await graphDrive();
  must(g.invalidation.taskStatus === 'invalidated' && g.invalidation.acStatus === 'stale' && Boolean(g.invalidation.hit), 'invalidateByPaths sets the task invalidated and its acceptance criterion stale');
});

// 139 — handoff refusals are precise: named fields to remove, STOP guidance, unscoped reason, real conflicts.
it(title('139', SENTENCES['139'], 'driven: preflight block names exact removeFields, exhaustion carries STOP guidance, unscoped refusal unrecorded, optimistic conflict refuses stale writers'), { timeout: 300_000 }, async () => {
  const d = await dispatchDrive();
  must(d.allow.action === 'allow' && d.allow.argsIsSame === true, 'an allowed packet keeps its args identical');
  must(d.allow.stateUnchanged === true, 'an allow writes no guard state');
  must(d.b1.action === 'block' && d.b1.removeFields.length === 1 && d.b1.removeFields[0] === 'task.sourceSession', 'the block names exactly the fields to remove');
  must(d.b2.stopGuidance === true && d.b2.exhausted === true && d.b2.attempts === 2, 'exhausted guidance tells the caller to STOP retrying at the real bound');
  must(d.unscoped.action === 'block' && d.unscoped.reason === 'unscoped' && d.unscoped.notRecorded === true, 'an unscoped refusal carries its own reason and stays unrecorded');
  must(d.b3.proseNeverResets === true, 'reworded prose does not dodge the counter');
  const g = await graphDrive();
  must(g.conflict.p1ok === true && g.conflict.p2conflict === true, 'the graph refuses a stale writer with a real conflict');
  must(g.conflict.ownerIntact === true && g.conflict.resolvedOk === true, 'the owner state stays intact and recovery is possible');
});

// 141 — workstream edges and readiness: real edge types, unknown type refused, gating honored, work continues after conflict.
it(title('141', SENTENCES['141'], 'driven: real EDGE_TYPES, unknown edge refused as null, DEPENDS_ON/BLOCKS gating both ways, resolved writer lands after conflict'), { timeout: 300_000 }, async () => {
  const g = await graphDrive();
  must(g.gate.edgeTypes.includes('DEPENDS_ON') && g.gate.edgeTypes.includes('BLOCKS') && g.gate.edgeTypes.includes('IMPLEMENTS'), 'the shared-contract edge types are the real set');
  must(g.gate.badEdge === null, 'an unknown edge type returns null — never invented');
  must(g.gate.readyA.includes(g.gate.tA) && !g.gate.readyA.includes(g.gate.tB), 'the upstream task is ready while its dependent stays gated');
  must(g.gate.readyC.includes(g.gate.tC) && !g.gate.readyC.includes(g.gate.tB), 'the BLOCKS edge keeps the blocked task out of ready');
  must(!g.gate.readyAfterA.includes(g.gate.tA), 'a completed task leaves the ready set');
  must(g.conflict.resolvedOk === true && g.conflict.ownerIntact === true, 'work continues after the optimistic conflict');
  must(g.replay.converged === true && g.replay.dupIdempotent === true, 'the graph still replays cleanly after gating writes');
});

// 160 — plan verification owns the file set: clean plan, missing removal caught, extra ghost caught, data guard.
it(title('160', SENTENCES['160'], 'driven: verifyPlan clean pass + missing-file removal caught + extra ghost file caught + createGuard flags a real change'), { timeout: 300_000 }, async () => {
  const b = batchesDrive();
  must(b.planClean === true, 'a real plan built from the lane files verifies clean');
  must(b.removalMissing === true, 'dropping a real file from the plan is caught as missing');
  must(b.extraCaught === true, 'injecting a ghost file into the plan is caught as extra');
  must(b.categories && Object.keys(b.categories).length === 2, 'the real classifier categorized the lane files');
  must(b.guard.clean === true, 'a clean tree passes the data guard');
  must(b.guard.flagged === true, 'a genuinely changed file is flagged for real');
  must(b.aggregates.pass.verdict === 'PASS' && b.aggregates.pass.exit === 0, 'the real aggregate exit code is 0 on PASS');
});

// 173 — heavy jobs are honest about attribution; waits are measured, never estimated.
it(title('173', SENTENCES['173'], 'driven: aggregate heavy attribution isolated-vs-batch + delay summarize UNKNOWN for open intervals and finite ms when closed, numbers in artifact'), { timeout: 300_000 }, async () => {
  const b = batchesDrive();
  must(b.aggregates.heavy.honestAttribution === true, 'heavy attribution is honest: isolated stays isolated, batch wording names the batch');
  must(b.aggregates.heavy.isolated && b.aggregates.heavy.isolated.attribution === 'isolated', 'a heavy file alone reports attribution isolated');
  must(b.aggregates.heavy.batch && String(b.aggregates.heavy.batch.attribution).startsWith('batch'), 'a heavy file inside a batch reports batch attribution');
  const d = await delayDriveAsync();
  must(d.openUnknown === true, 'an open interval reports ms null and total UNKNOWN — never a guess');
  must(d.closed.msNumber === true && d.closed.totalNumber === true && d.closed.openZero === true, 'a closed interval reports real finite ms and no open intervals');
  must(d.diagnosis.unknownTotal === true && d.diagnosis.unresolvedBefore === true && d.diagnosis.resolvedAfter === true, 'diagnosis waits stay UNKNOWN until the cause resolves, then become finite');
  must(b.workers.serialRespectsCap === true && b.workers.parallelCap === true, 'worker planning stays within the real caps');
  const file = writeRowArtifact('173', {
    check: CHECK, helper: HELPER_REF, provenance: PROVENANCE(),
    heavy: { isolated: b.aggregates.heavy.isolated, batch: b.aggregates.heavy.batch, honestAttribution: b.aggregates.heavy.honestAttribution },
    delay: { openUnknown: d.openUnknown, closedByReason: d.closed.byReason, diagnosis: d.diagnosis, reasonContract: d.reasons.contract, bogusCoerced: d.reasons.bogusCoerced },
    workers: { serial: b.workers.serialShape, parallel: b.workers.parallelShape },
  });
  must(fs.existsSync(file), 'row artifact written: ' + file);
});

// 174 — the smallest change: shipped performance anchor + budgets + reason coercion + slower reuse refused.
it(title('174', SENTENCES['174'], 'driven: shipped performance smallest-change anchor + real BUDGETS flag a fat file + bogus delay reason coerces to other + slower reuse refused'), { timeout: 300_000 }, async () => {
  const clause = 'Keep scope tight; smallest correct change set';
  must(fs.readFileSync(SURFACES.shippedClaude, 'utf8').includes(clause), 'shipped template_project/CLAUDE.md carries the smallest-scope clause');
  const perf = fs.readFileSync(path.join(SURFACES.playbookDir, 'performance.md'), 'utf8');
  must(perf.includes('make the smallest change aimed at that hot path'), 'shipped performance playbook carries its smallest-change anchor');
  const b = batchesDrive();
  must(b.budgets.unitFile === 40 && b.budgets.unitBatch === 100 && b.budgets.timeUnitMs === 2000, 'the real budget table: 40 cases/file, 100/batch, 2000 ms unit');
  must(b.budgets.fatCases === 45 && b.budgets.fatOverBudget === true, 'a 45-case file is measured over the 40-case unit budget');
  must(b.budgets.laneCases.length === 2 && b.budgets.laneCases.every((n) => n >= 10 && n <= 40), 'the lane files sit inside the unit budget under the real estimator');
  const d = await delayDriveAsync();
  must(['quota', 'approval', 'preference', 'confirmation', 'provider', 'worktree', 'other'].every((r) => d.reasons.contract.includes(r)) && d.reasons.bogusCoerced === true, 'the delay reason contract keeps its first seven reasons and a bogus reason coerces to other, never a new category');
  must(b.bench.slower.persistentReuse === false && b.bench.slower.speedupVsBatch === 0.83, 'reuse slower than the batch is refused with real numbers');
});

// 190 — the owner sees real aggregates: real CLI runs plus the aggregate verdict table.
it(title('190', SENTENCES['190'], 'driven: real test-batches CLI serial+parallel runs PASS with all four real cases + aggregate verdict table PASS/INCOMPLETE/FAIL/UNSAFE/dedup'), { timeout: 300_000 }, async () => {
  const o = await overlapDrive();
  must(o.serialVerdict === 'PASS' && o.parallelVerdict === 'PASS' && o.tests === 4, 'both real CLI runs passed with all four real cases');
  const b = batchesDrive();
  must(b.aggregates.pass.verdict === 'PASS' && b.aggregates.pass.passed === 2 && b.aggregates.pass.exit === 0, 'PASS carries real counts and exit 0');
  must(b.aggregates.notRun.incomplete === true && b.aggregates.notRun.notRun.length >= 1, 'unrun batches make the verdict INCOMPLETE');
  must(b.aggregates.fail.verdict === 'FAIL' && b.aggregates.fail.failedIds.length >= 1, 'failures propagate with real ids');
  must(b.aggregates.unsafe.verdict === 'UNSAFE', 'an isolation change is reported UNSAFE');
  must(b.aggregates.double.verdict === 'FAIL' && b.aggregates.double.failedCount === 1 && b.aggregates.double.failedIds === 1, 'a double-reported id counts once — worse severity wins, no double count');
});

// 193 — persistent reuse is decided by measurement: real bench decision, policy, compile cache, numbers in artifact.
it(title('193', SENTENCES['193'], 'driven: benchReuseDecision measured acceptance with real numbers + policy honors evidence + compile cache routing rules, numbers in artifact'), { timeout: 300_000 }, async () => {
  const b = batchesDrive();
  must(b.bench.measured.persistentReuse === true && b.bench.measured.bestBatchMs === 12 && b.bench.measured.bestReuseMs === 9, 'measured reuse wins: best reuse 9 ms vs best batch 12 ms');
  must(b.bench.unmeasured.persistentReuse === false && typeof b.bench.unmeasured.reason === 'string' && b.bench.unmeasured.reason.length > 0, 'unmeasured never claims persistence and states the reason');
  must(b.bench.orderDep.persistentReuse === false, 'order/isolation dependence blocks reuse despite speed');
  must(b.policy.polReuse.mode === 'persistent-reuse' && b.policy.polDefault.mode === 'fresh-process-batch', 'the policy honors measured evidence, not assumption');
  must(b.policy.declaredReuse === false, 'the vitest manifest itself declares reuseSafe=false');
  must(b.compileCache.auto && String(b.compileCache.auto.NODE_COMPILE_CACHE).includes('.ukit/storage/cache/node-compile'), 'compile cache routes under .ukit storage');
  must(b.compileCache.userOverrideEmpty === true && b.compileCache.offEmpty === true, 'user-set NODE_COMPILE_CACHE and the off-switch win over the auto cache');
  const file = writeRowArtifact('193', {
    check: CHECK, helper: HELPER_REF, provenance: PROVENANCE(),
    bench: { unmeasured: b.bench.unmeasured, measured: b.bench.measured, slower: b.bench.slower, orderDep: b.bench.orderDep },
    policy: { vitestDefault: b.policy.polDefault.mode, reuseWithEvidence: b.policy.polReuse.mode, declaredReuse: b.policy.declaredReuse },
    compileCache: { auto: b.compileCache.auto, userOverrideEmpty: b.compileCache.userOverrideEmpty, offEmpty: b.compileCache.offEmpty, cargoEmpty: b.compileCache.cargoEmpty },
  });
  must(fs.existsSync(file), 'row artifact written: ' + file);
});

// 281 — useful overlap really reduces time to the integrated result, measured through the real CLI.
it(title('281', SENTENCES['281'], 'driven: real test-batches CLI workers=1 vs workers=4 over four real vitest files — measured wall time reduction, numbers in artifact'), { timeout: 300_000 }, async () => {
  const o = await overlapDrive();
  must(o.serialMs > o.parallelMs, 'measured overlap reduced the integrated wall time: serial ' + o.serialMs + ' ms vs parallel ' + o.parallelMs + ' ms');
  must(o.speedup > 1, 'measured speedup ' + o.speedup + 'x over serial');
  must(o.serialWorkers === 1 && o.parallelWorkers === 4, 'the aggregates record the real workers settings');
  must(o.serialVerdict === 'PASS' && o.parallelVerdict === 'PASS' && o.tests === 4, 'both real runs passed all four cases');
  must(o.serialBatches && o.parallelBatches && o.parallelBatches.completed === o.parallelBatches.planned, 'every parallel batch completed as planned');
  must(typeof o.frameworkVersion === 'string' && o.frameworkVersion.length > 0, 'the real framework version is recorded: ' + o.frameworkVersion);
  const file = writeRowArtifact('281', {
    check: CHECK, helper: HELPER_REF, provenance: PROVENANCE(),
    overlap: {
      serialMs: o.serialMs, parallelMs: o.parallelMs, speedup: o.speedup,
      serialWorkers: o.serialWorkers, parallelWorkers: o.parallelWorkers,
      serialVerdict: o.serialVerdict, parallelVerdict: o.parallelVerdict,
      tests: o.tests, frameworkVersion: o.frameworkVersion,
      serialBatches: o.serialBatches, parallelBatches: o.parallelBatches,
    },
  });
  must(fs.existsSync(file), 'row artifact written: ' + file);
});
