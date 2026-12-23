// @test-serial
// b46 lane 3 — file A: ledger rows V5-04:051,052,068,071,099,101,112,113,121,129 (class=test).
// Every row drives the REAL surfaces through helpers-lane3.js memoized drives (mission graph/store/drift/closure/evidence,
// worktree-binding, omp dispatch guard, test-batches planner). No registry, publish or network dependence.
import { after, it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  SENTENCES, title, must, PROVENANCE, HELPER_REF, CHECK, SURFACES,
  writeRowArtifact, teardownLane3Drives,
  dispatchDrive, graphDrive, worktreeDrive, batchesDrive,
} from './helpers-lane3.js';

after(() => { teardownLane3Drives(); });

// 051 — effective concurrency, reassessed by widening: real planner widening + real dispatch-fingerprint widening.
it(title('051', SENTENCES['051'], 'driven: planBatches serial-vs-parallel widening + omp dispatch fingerprint widening + real removeFields, numbers in artifact'), { timeout: 300_000 }, async () => {
  const b = batchesDrive();
  must(b.workers.parallelWidened === true, 'workers=4 widened the plan beyond the serial per-worker cap');
  must(b.workers.serialRespectsCap === true && b.workers.serialNoWorkersField === true, 'serial plan respects the per-worker cap and omits the workers field');
  must(b.workers.parallelCap === true, 'parallel cap = batchFiles × workers, real planning arithmetic');
  must(b.workers.parallelRecordsWorkers === true, 'every multi-file parallel batch records its real worker count');
  must(b.workers.serialShape.every((n) => n <= 2) && b.workers.parallelShape.every((o) => o.files > 2 && o.workers >= 2), 'serial stays at the cap while parallel batches really widened with recorded worker counts');
  const d = await dispatchDrive();
  must(d.v.fpProseStable === true, 'dispatch fingerprint is stable across reworded prose/read/status');
  must(d.v.fpValueSensitive === true && d.v.fpBranchSensitive === true && d.v.fpIsolationSensitive === true, 'fingerprint widens with field values, tools and isolation');
  must(d.b1.action === 'block' && d.b1.removeFields.includes('task.sourceSession'), 'the widened reassessment lands as real removeFields guidance');
  const file = writeRowArtifact('051', {
    check: CHECK, helper: HELPER_REF, provenance: PROVENANCE(),
    concurrency: {
      serialPlanFilesPerBatch: b.workers.serialShape,
      parallelPlanFilesPerBatch: b.workers.parallelShape,
      parallelCapRule: 'min(workers, files.length) workers; cap = batchFiles × workers',
      serialWorkersField: 'omitted for workers=1',
    },
    fingerprint: {
      proseStable: d.v.fpProseStable, valueSensitive: d.v.fpValueSensitive,
      toolsSensitive: d.v.fpBranchSensitive, isolationSensitive: d.v.fpIsolationSensitive,
    },
    guard: { action: d.b1.action, attempts: d.b1.attempts, removeFields: d.b1.removeFields },
  });
  must(fs.existsSync(file), 'row artifact written: ' + file);
});

// 052 — smallest scope: shipped clause anchors + guard violations bounded to exactly the forbidden fields.
it(title('052', SENTENCES['052'], 'driven: shipped smallest-scope clause anchors + violations bounded to the forbidden field + serial cap + compile-cache non-override'), { timeout: 300_000 }, async () => {
  const clause = 'Keep scope tight; smallest correct change set';
  must(fs.readFileSync(SURFACES.shippedClaude, 'utf8').includes(clause), 'shipped template_project/CLAUDE.md carries the smallest-scope clause');
  must(fs.readFileSync(SURFACES.shippedAgents, 'utf8').includes(clause), 'shipped AGENTS.md carries the smallest-scope clause');
  const small = fs.readFileSync(path.join(SURFACES.playbookDir, 'small-feature.md'), 'utf8');
  must(small.includes('Build the smallest usable slice'), 'shipped small-feature playbook carries its smallest-slice anchor');
  const b = batchesDrive();
  must(b.workers.serialRespectsCap === true, 'planner respects the smallest effective cap');
  const d = await dispatchDrive();
  must(d.v.valid.valid === true && d.v.valid.violations.length === 0, 'a clean packet validates with zero violations');
  must(d.v.emptySession.valid === false && d.v.emptySession.violations.length === 1 && d.v.emptySession.violations[0].field === 'sourceSession', 'scope of rejection is bounded to exactly the one forbidden field');
  must(d.v.nullModel.valid === false && d.v.nullModel.violations[0].field === 'model', 'model rejection is likewise bounded, nothing wider');
  must(b.compileCache.auto && Boolean(b.compileCache.auto.NODE_COMPILE_CACHE), 'compile cache goes to .ukit storage only');
  must(b.compileCache.userOverrideEmpty === true, 'user-set NODE_COMPILE_CACHE is never overridden — no scope creep into user env');
});

// 068 — owner authority: canonical writes, replay-safe slots, optimistic concurrency, scoped contributor evidence.
it(title('068', SENTENCES['068'], 'driven: mission graph owner write + replay convergence/idempotence + stale-writer conflict + scoped contributor evidence'), { timeout: 300_000 }, async () => {
  const g = await graphDrive();
  must(g.replay.converged === true && g.replay.dupIdempotent === true && g.replay.slotsMonotonic === true, 'owner canonical state reloads convergently with monotonic event slots and idempotent duplicate replay');
  must(g.replay.eventCount >= 3, 'real events persisted, not an in-memory fiction');
  must(g.conflict.p1ok === true && g.conflict.p2conflict === true, 'a stale writer hits the real optimistic-concurrency conflict');
  must(g.conflict.ownerIntact === true && g.conflict.resolvedOk === true, 'owner writes survive the conflict and a resolved writer lands after reload');
  must(g.contrib.ok === true && g.contrib.ac.status === 'verified', 'contributor evidence really recorded on the acceptance criterion');
  must(g.contrib.ac.evidence.length === 1 && Boolean(g.contrib.ac.evidence[0].hashes) && g.contrib.ac.evidence[0].taskRevision === 1, 'contributor evidence carries real hashes + taskRevision stamps');
  must(g.contrib.reqTextBefore === g.contrib.reqTextAfter && g.contrib.acBeforeFrozen.length > 0, 'the contributor never rewrote owner canonical fields (requirement text unchanged, prior AC state frozen)');
});

// 071 — caching/reuse claims are measured, never assumed: bench decision + compile cache.
it(title('071', SENTENCES['071'], 'driven: benchReuseDecision unmeasured/measured/slower/order-dependent + real compile-cache routing, numbers in artifact'), { timeout: 300_000 }, async () => {
  const b = batchesDrive();
  must(b.bench.unmeasured.persistentReuse === false && b.bench.unmeasured.bestBatchMs === null && typeof b.bench.unmeasured.reason === 'string' && b.bench.unmeasured.reason.length > 0, 'without measurements the bench refuses persistent reuse and says why');
  must(b.bench.measured.persistentReuse === true && b.bench.measured.bestBatchMs === 12 && b.bench.measured.bestReuseMs === 9 && b.bench.measured.speedupVsBatch === 1.33, 'measured reuse (9 ms vs 12 ms batch) is accepted with real numbers');
  must(b.bench.slower.persistentReuse === false && b.bench.slower.speedupVsBatch === 0.83, 'slower reuse is refused even when measured');
  must(b.bench.orderDep.persistentReuse === false, 'order/isolation dependence blocks persistent reuse despite speed');
  must(b.bench.slower.bestBatchMs === 10 && b.bench.orderDep.bestReuseMs === 5, 'best-of samples come from the real observations');
  must(b.compileCache.auto && String(b.compileCache.auto.NODE_COMPILE_CACHE).includes('.ukit/storage/cache/node-compile'), 'auto compile cache routes under .ukit storage for real');
  must(b.compileCache.offEmpty === true && b.compileCache.cargoEmpty === true, 'the off-switch and non-JS adapters never receive a compile cache');
  const file = writeRowArtifact('071', {
    check: CHECK, helper: HELPER_REF, provenance: PROVENANCE(),
    bench: {
      unmeasured: b.bench.unmeasured,
      measured: { batchMs: [12, 14], reuseMs: [9, 10], bestBatchMs: b.bench.measured.bestBatchMs, bestReuseMs: b.bench.measured.bestReuseMs, speedupVsBatch: b.bench.measured.speedupVsBatch, persistentReuse: b.bench.measured.persistentReuse, reason: b.bench.measured.reason },
      slower: b.bench.slower, orderDep: b.bench.orderDep,
    },
    compileCache: { auto: b.compileCache.auto, userOverrideEmpty: b.compileCache.userOverrideEmpty, offEmpty: b.compileCache.offEmpty, cargoEmpty: b.compileCache.cargoEmpty },
  });
  must(fs.existsSync(file), 'row artifact written: ' + file);
});

// 099 — readiness is owned by the graph: gating both ways, refused edge types, drift, closure verdict.
it(title('099', SENTENCES['099'], 'driven: real readySet gating (DEPENDS_ON/BLOCKS), invalid edge refused, drift findings, closure not-closable'), { timeout: 300_000 }, async () => {
  const g = await graphDrive();
  must(g.gate.readyA.includes(g.gate.tA) && !g.gate.readyA.includes(g.gate.tB), 'ready set contains the upstream task and keeps its DEPENDS_ON dependent gated');
  must(!g.gate.readyAfterA.includes(g.gate.tB) && !g.gate.readyAfterA.includes(g.gate.tA), 'completing the upstream task does not leak its dependent into ready');
  must(g.gate.readyC.includes(g.gate.tC) && !g.gate.readyC.includes(g.gate.tB), 'a BLOCKS edge gates the blocked task while the blocker itself is ready');
  must(g.gate.badEdge === null, 'an unknown edge type is refused (null), never silently accepted');
  must(g.gate.edgeTypes.includes('DEPENDS_ON') && g.gate.edgeTypes.includes('BLOCKS') && g.gate.edgeTypes.includes('IMPLEMENTS'), 'the real shared-contract edge types are exposed');
  must(g.gate.completeMissing.length === 0, 'isComplete on the verified requirement reports nothing missing');
  must(g.drift.orphanFinding === true && g.drift.cleared === true && g.drift.staleFinding === true, 'drift detectors fire for orphan and stale-done-unverified and clear when resolved');
  must(g.closure.total >= 1 && g.closure.verdict === 'not-closable' && g.closure.status === 'unverified', 'closure refuses to close an unverified requirement for real');
});

// 101 — the omp dispatch guard end to end: allow, seance exemption, unscoped refusal, bounded retries with STOP guidance.
it(title('101', SENTENCES['101'], 'driven: full preflight flow — allow keeps args, seance exempt, unscoped refused+unrecorded, attempts bounded at 2 with STOP guidance'), { timeout: 300_000 }, async () => {
  const d = await dispatchDrive();
  must(d.allow.action === 'allow' && d.allow.argsIsSame === true && d.allow.stateUnchanged === true, 'a clean packet is allowed with untouched args and no state write');
  must(d.seanceAllow.action === 'allow', 'the seance agent stays exempt from ordinary-field forbiddance');
  must(d.unscoped.action === 'block' && d.unscoped.reason === 'unscoped' && d.unscoped.notRecorded === true, 'unscoped dispatch is refused as unscoped and never recorded to state');
  must(d.b1.action === 'block' && d.b1.attempts === 1 && d.b1.exhausted === false, 'first violation blocks with attempts=1, not exhausted');
  must(d.b2.attempts === 2 && d.b2.exhausted === true && d.b2.stopGuidance === true, 'at the real bound the guard marks exhaustion and its guidance says STOP retrying');
  must(d.branch.independent === true && d.branch.attempts === 1, 'a different forbidden field value starts an independent attempt chain');
  must(d.b3.proseNeverResets === true, 'reworded prose on the same packet does not reset the attempt counter');
  must(d.maxRetries === 2, 'the real OMP_DISPATCH_MAX_RETRIES bound is 2');
});

// 112 — widening the reassessment: fingerprint branches, prose no-reset, nested/batch packet violations.
it(title('112', SENTENCES['112'], 'driven: fingerprint sensitive to values/tools/isolation, prose never resets attempts, batch-root and nested-task violations caught'), { timeout: 300_000 }, async () => {
  const d = await dispatchDrive();
  must(d.v.fpValueSensitive === true, 'a changed field value changes the fingerprint');
  must(d.v.fpBranchSensitive === true, 'changed tools change the fingerprint');
  must(d.v.fpIsolationSensitive === true, 'changed isolation changes the fingerprint');
  must(d.b3.proseNeverResets === true && d.b3.attempts === 3, 'the same packet reworded counts as a third attempt');
  must(d.v.batchRoot.valid === false && d.v.batchRoot.violations[0].code === 'batch-root-field-present' && d.v.batchRoot.violations[0].field === 'model', 'a forbidden field on the batch root is caught');
  must(d.v.batchTask.valid === false && d.v.batchTask.violations[0].path === 'tasks[0].sourceSession' && d.v.batchTask.violations[0].field === 'sourceSession', 'a forbidden field nested in tasks[0] is caught with its real path');
});

// 113 — smallest change: shipped playbook anchor + seance exemption + single-task packets under ordinary rules.
it(title('113', SENTENCES['113'], 'driven: shipped feature-implementation anchor + padded seance agent trims to exemption + single-task packet under ordinary rules'), { timeout: 300_000 }, async () => {
  const clause = 'Keep scope tight; smallest correct change set';
  must(fs.readFileSync(SURFACES.shippedClaude, 'utf8').includes(clause) && fs.readFileSync(SURFACES.shippedAgents, 'utf8').includes(clause), 'both shipped instruction files carry the smallest-scope clause');
  const feat = fs.readFileSync(path.join(SURFACES.playbookDir, 'feature-implementation.md'), 'utf8');
  must(feat.includes('Implement the smallest change satisfying the predicate.'), 'shipped feature-implementation playbook carries its smallest-change anchor');
  const d = await dispatchDrive();
  must(d.v.seance.valid === true && d.v.seance.violations.length === 0, 'a padded "  seance  " agent trims and stays exempt from the ordinary fields');
  must(d.v.singleNotBatchRoot.valid === false && d.v.singleNotBatchRoot.violations[0].field === 'model', 'single-task args validate under ordinary rules (model forbidden), not batch-root rules');
  must(d.v.emptySession.violations.length === 1, 'the ordinary violation set stays minimal — one finding per real problem');
});

// 121 — real worktree isolation: claim, binding verify, owner map, path ownership, isolated writer.
it(title('121', SENTENCES['121'], 'driven: git worktree claim via worktree-binding, owner binding verify, claimOwners, path ownership, real isolated writer'), { timeout: 300_000 }, async () => {
  const w = worktreeDrive();
  must(w.claim.claimed === true && w.claim.base === true, 'the linked worktree claim records the real session base');
  must(w.verifyOwner.bound === true && w.verifyOwner.reason === 'claimed-by-session' && w.verifyOwner.missionId === 'M-iso', 'binding verify returns the owner binding with its mission id');
  must(w.owners.exactlyOwner === true, 'claimOwners maps exactly the claiming session');
  must(w.pathOwnership.contains === true && w.pathOwnership.mainNull === true && w.pathOwnership.foreignNull === true, 'path ownership resolves the linked tree only for its owner (main tree and foreign sessions get null)');
  must(w.writerIsolated === true, 'a writer inside the worktree never lands in the main tree');
  must(typeof w.wtLinked === 'string' && w.wtLinked.length > 0, 'the worktree path is a real resolved path');
});

// 129 — ownership refusals are precise and preserve the real owner.
it(title('129', SENTENCES['129'], 'driven: foreign-session/no-session-base/not-listed-by-git refusals with the real owner preserved and a real 40-hex session base'), { timeout: 300_000 }, async () => {
  const w = worktreeDrive();
  must(/^[0-9a-f]{40}$/.test(w.base), 'the session base is the real 40-hex HEAD commit');
  must(w.claim.base === true, 'the claim carried that real base');
  must(w.foreign.refused === true && w.foreign.reason === 'foreign-session' && w.foreign.owner === 'wt-owner', 'a foreign session is refused and the real owner is preserved');
  must(w.nobase.refused === true && w.nobase.reason === 'no-session-base', 'a session without a recorded base is refused');
  must(w.unlisted.refused === true && w.unlisted.reason === 'not-listed-by-git', 'a path not listed by git worktree is refused');
  must(w.verifyForeign.unbound === true && w.verifyForeign.reason === 'foreign-session', 'verify returns unbound for the foreign session');
  must(w.owners.exactlyOwner === true, 'the owner map never grants a second owner');
});
