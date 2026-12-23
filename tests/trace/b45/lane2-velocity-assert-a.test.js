// @test-serial
// Batch 45 lane 2 — file A of 2 — TEST rows (class=test) V5-12:051/059/068/099/108/109/111/112/117/129.
// Each row's gap names "no direct test yet" (batch 23 re-triage) — the driving it() below IS the
// missing asserting test: it drives the real entry point the plan design names (speed-compare
// baselineRecord/proofParity/speedClaim gates, test-batches workers/recommendation gates,
// post-edit-verify over a real installed consumer, real `ukit install` runs, real InstallJournal
// checkpoints, real node --test fixture runs) and asserts every operative clause of the master
// sentence. No registry/publish dependence anywhere.
import { it, afterEach, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ROOT, PKG_VERSION, POST_EDIT, SENTENCES, title, expectRowIdentity,
  mkTmp, put, teardownSharedDrives, cleanupProcessScoped, spawnConsumer, installMetaPathOf,
  snapshotTree, treeDiff, runNode, runUkit, sha256Hex, hrNs, hrMs, worktreeCommit, measureVersionRuns,
  armPreEditBackup,
  baselineRecord, variability, fairComparison, compareRuns, reproduce, proofParity, compareVerifierRuns,
  reconcileInventories, speedClaim, optimizationGate, captureResource, resourceClaim, UNKNOWN,
  buildInventory, planBatches, verifyPlan, buildAffinity, priorityTiers, failFirstSummary,
  oversizedFiles, availableMemoryMb, waitForMemory, BUDGETS,
  mergeManagedTemplate, recordFor, verifyPostEdit,
  InstallJournal, journalPathFor, readJournal, describeInterruption,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

const relsOf = (ledger) => ledger.files.map((f) => (typeof f === 'string' ? f : f.p)).sort();
const ukitOwned = (rel, ledgerRels) => ledgerRels.has(rel) || rel.startsWith('.ukit/') || rel.startsWith('.claude/ukit/') || rel.startsWith('.cache/');

// --- V5-12:051 — reassess the chosen change for baseline identity when the change expands callers/behavior/authority
it(title('051', SENTENCES['051'], 'driven: real ukit --version measured runs -> baselineRecord identity, fairComparison non-expansion control, and gate-refused widenings (extra unaccepted check, unselected evidence, cache drift, non-hex provenance) + proofParity candidate-identity guard'), { timeout: 300000 }, () => {
  expectRowIdentity('051');
  const samples = measureVersionRuns(3);
  const candidate = sha256Hex(`${worktreeCommit()}:${PKG_VERSION}`);
  const mk = (over = {}) => baselineRecord({
    workload: {
      command: 'node bin/ukit --version', testScope: 'CLI startup', inputFixture: 'package.json version field',
      outputObligations: ['stdout equals the package version'],
    },
    selectedChecks: ['version-output'],
    acceptedEvidence: [{ check: 'version-output', ref: `stdout === ${PKG_VERSION}` }],
    provenance: { commit: worktreeCommit(), candidate },
    cacheState: 'warm', host: `${os.platform()}-${os.arch()}`, config: 'b45 lane2 lean-pass fixture',
    samplesMs: samples, operationRef: 'b45l2-051-baseline',
    ...over,
  });
  const baseline = mk();
  // baseline identity: the recorded identity carries the real measured provenance and >= 2 real samples.
  assert.equal(baseline.provenance.commit, worktreeCommit());
  assert.equal(baseline.provenance.candidate, candidate);
  assert.ok(variability(baseline.samplesMs).n >= 2 && Number.isFinite(variability(baseline.samplesMs).median), 'baseline must carry >= 2 measured samples');
  // non-expansion control: identical identity is comparable.
  assert.deepEqual(fairComparison(baseline, mk()), { fair: true, reasons: [] });
  // expanded affected callers: the selected-check scope itself widens -> not comparable, named.
  const widened = compareRuns(baseline, mk({ selectedChecks: ['version-output', 'extra-check'] }));
  assert.equal(widened.verdict, 'not-comparable');
  assert.match(widened.reasons.join(' '), /selected checks differ/);
  // expanded owner authority at the same scope: a selected check carries NO accepted evidence on the
  // candidate -> refused as not-accepted with the check named (fairness passed, acceptance failed).
  const thin = (over = {}) => mk({
    selectedChecks: ['version-output', 'extra-check'],
    acceptedEvidence: [{ check: 'version-output', ref: `stdout === ${PKG_VERSION}` }],
    ...over,
  });
  const notAccepted = compareRuns(thin({ operationRef: 'b45l2-051-thin-a' }), thin({ operationRef: 'b45l2-051-thin-b' }));
  assert.equal(notAccepted.verdict, 'not-accepted');
  assert.deepEqual(notAccepted.reasons, ['check extra-check has no accepted evidence on the candidate']);
  // evidence claimed for a check the owner never selected -> thrown at the record gate.
  assert.throws(() => mk({ acceptedEvidence: [{ check: 'unselected-check', ref: 'x' }] }), /accepted evidence for unselected check/);
  // expanded supported behavior (cache-state drift) -> not comparable, reason recorded.
  const drifted = compareRuns(baseline, mk({ cacheState: 'cold', operationRef: 'b45l2-051-cold' }));
  assert.equal(drifted.verdict, 'not-comparable');
  assert.match(drifted.reasons.join(' '), /cache state differs/);
  // candidate identity is mandatory: a provenance without a sha256 fingerprint is refused.
  assert.throws(() => mk({ provenance: { commit: worktreeCommit(), candidate: 'not-a-hash' } }), /provenance needs commit and sha256/);
  // proof parity: verifier runs must be candidate-bound; the same candidate on both sides is refused.
  const ver = (c) => ({ verifier: 'node --test', candidate: c, checks: { unit: 'pass' }, verdict: 'pass' });
  assert.equal(proofParity({ inventories: { before: {}, after: {} }, verifierRuns: { before: ver(sha256Hex('cand-a')), after: ver(sha256Hex('cand-b')) } }).parity, true);
  const sameCand = proofParity({ inventories: { before: {}, after: {} }, verifierRuns: { before: ver(sha256Hex('cand-a')), after: ver(sha256Hex('cand-a')) } });
  assert.equal(sameCand.parity, false);
  assert.match(sameCand.reasons.join(' '), /both runs are on the same candidate/);
});

// --- V5-12:059 — custom settings + ownership protections stay effective along comparator, real caller, exact workloads
it(title('059', SENTENCES['059'], 'driven: real installed consumer with a custom config setting + owner-owned file, the real post-edit gate honoring the custom setting on exact workloads, then a real install re-run that keeps both effective'), { timeout: 300000 }, async () => {
  expectRowIdentity('059');
  const c = spawnConsumer('b45l2-059');
  // legitimate custom setting + owner-owned custom file (not ukit-managed).
  const cfgPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.customOwnerSetting = { kept: true };
  cfg.safePatch = { ...(cfg.safePatch ?? {}), advisoryOnly: false };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  put(c.root, 'docs/owner/notes.md', 'owner custom note — must survive every ukit run\n');
  const ledgerBefore = JSON.parse(fs.readFileSync(installMetaPathOf(c.root), 'utf8'));
  // exact workload 1 (strict custom setting): an oversized shared-risk delta is classified blocked.
  const rel = '.claude/hooks/custom-gate-target.sh';
  const blob = '#!/bin/bash\necho decision-time\n';
  armPreEditBackup(c.root, rel, blob, { ts: '2026-12-21T00:00:01.000Z' });
  put(c.root, rel, `${blob}${Array.from({ length: 150 }, (_, i) => `changed line ${i}`).join('\n')}\n`);
  const strict = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, rel) } } });
  assert.equal(strict.status, 'blocked', `custom advisoryOnly=false was not honored: ${strict.status}`);
  assert.ok(strict.delta.changedLines > 120, 'the gate measured the real workload delta');
  // exact workload 2: a small real edit against its own decision-time blob passes (ok).
  const okRel = 'src/cli/commands/custom-small.js';
  const okBlob = 'export const small = 1;\n';
  armPreEditBackup(c.root, okRel, okBlob, { ts: '2026-12-21T00:00:02.000Z' });
  put(c.root, okRel, `${okBlob}export const grown = 2;\n`);
  const ok = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, okRel) } } });
  assert.equal(ok.status, 'ok');
  assert.ok(ok.delta.changedLines > 0 && ok.delta.changedLines <= 120);
  // released comparator: a real install re-run must keep the custom setting effective (never reset).
  const again = runUkit(['install', '--tools=none'], { cwd: c.root, home: c.home, timeout: 180000 });
  assert.equal(again.status, 0, `install re-run failed: ${(again.stderr || again.stdout).slice(-300)}`);
  const cfg2 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.deepEqual(cfg2.customOwnerSetting, { kept: true }, 'install re-run dropped the legitimate custom setting');
  assert.equal(cfg2.safePatch.advisoryOnly, false, 'install re-run reset the custom safePatch setting');
  // ownership protections: the owner-owned file survives untouched and is NOT claimed by the canonical ledger.
  assert.equal(fs.readFileSync(path.join(c.root, 'docs/owner/notes.md'), 'utf8').includes('owner custom note'), true);
  const ledgerAfter = JSON.parse(fs.readFileSync(installMetaPathOf(c.root), 'utf8'));
  assert.equal(JSON.stringify(relsOf(ledgerBefore)), JSON.stringify(relsOf(ledgerAfter)), 'canonical ledger set changed on the re-run');
  assert.equal(relsOf(ledgerAfter).includes('docs/owner/notes.md'), false, 'ledger claims an owner-owned path');
});

// --- V5-12:068 — the representative-workflow/critical-path owner keeps canonical state; other roles contribute scoped evidence
it(title('068', SENTENCES['068'], 'driven: real install re-run over a live installed consumer (owner rewrites only ukit-owned canonical state, ledger critical path named) with another role\'s scoped evidence surviving + real proofParity scoped-addition/lost-proof gates'), { timeout: 300000 }, () => {
  expectRowIdentity('068');
  const c = spawnConsumer('b45l2-068');
  // another role contributes scoped evidence BEFORE the owner run.
  put(c.root, 'docs/evidence/lane2-068.md', 'scoped evidence contributed by another role\n');
  const before = snapshotTree(c.root, ['.ukit/storage/backups']);
  const ledgerBefore = relsOf(JSON.parse(fs.readFileSync(installMetaPathOf(c.root), 'utf8')));
  // the owner (real install) re-asserts canonical state over the representative workflow.
  const again = runUkit(['install', '--tools=none'], { cwd: c.root, home: c.home, timeout: 180000 });
  assert.equal(again.status, 0, `owner run failed: ${(again.stderr || again.stdout).slice(-300)}`);
  const after = snapshotTree(c.root, ['.ukit/storage/backups']);
  const diff = treeDiff(before, after);
  // canonical ownership boundary: every added/changed path is ukit-owned (ledger-managed or runtime state).
  const ledgerRels = new Set(ledgerBefore);
  const ownerTouched = [...diff.added, ...diff.changed];
  assert.equal(ownerTouched.every((r) => ukitOwned(r, ledgerRels)), true, `owner touched non-managed paths: ${ownerTouched.filter((r) => !ukitOwned(r, ledgerRels)).join(', ')}`);
  assert.equal(diff.removed.length, 0, 'owner removed previously written files');
  // the critical path is named by the canonical ledger itself.
  assert.equal(ledgerBefore.some((r) => r.startsWith('.claude/ukit/')), true, 'ledger does not cover the .claude/ukit critical path');
  assert.equal(ledgerBefore.length > 0, true, 'canonical ledger lists the managed set');
  // the other role's scoped evidence survives untouched.
  assert.equal(fs.readFileSync(path.join(c.root, 'docs/evidence/lane2-068.md'), 'utf8'), 'scoped evidence contributed by another role\n');
  // gate-side: a scoped CONTRIBUTION keeps parity; losing canonical proof refuses parity.
  const fp = (s) => sha256Hex(s);
  const inv0 = { 'V5-12:068': { status: 'done', proof: ['install-ledger'] } };
  const invScoped = { 'V5-12:068': { status: 'done', proof: ['install-ledger', 'scoped-evidence-file'] } };
  const scoped = reconcileInventories(inv0, invScoped);
  assert.equal(scoped.parity, true, 'scoped evidence addition refused');
  assert.deepEqual(scoped.changed.map((x) => x.id), ['V5-12:068']);
  const verA = { verifier: 'node --test', candidate: fp('a'), checks: { unit: 'pass' }, verdict: 'pass' };
  const verB = { verifier: 'node --test', candidate: fp('b'), checks: { unit: 'pass' }, verdict: 'pass' };
  const scopedParity = proofParity({ inventories: { before: inv0, after: invScoped }, verifierRuns: { before: verA, after: verB } });
  assert.equal(scopedParity.parity, true, `scoped contribution refused: ${scopedParity.reasons.join('; ')}`);
  const lost = proofParity({ inventories: { before: inv0, after: {} }, verifierRuns: { before: verA, after: verB } });
  assert.equal(lost.parity, false);
  assert.match(lost.reasons.join(' '), /proof lost: V5-12:068/);
  const verBad = { verifier: 'node --test', candidate: fp('c'), checks: { unit: 'fail' }, verdict: 'fail' };
  const verFail = compareVerifierRuns(verA, verBad);
  assert.equal(verFail.parity, false);
  assert.match(verFail.reasons.join(' '), /newly failing on candidate: unit/);
});

// --- V5-12:099 — the concurrency-1/4/8 owner keeps canonical state; other roles contribute scoped evidence
it(title('099', SENTENCES['099'], 'driven: real planBatches canonical plan identical at workers 1/4/8 (per-batch concurrency owned by the requested workers, verifyPlan exact) + real node --test children at each concurrency level with identical results + a scoped new-file contribution'), { timeout: 300000 }, () => {
  expectRowIdentity('099');
  const root = mkTmp('b45l2-099-fx-');
  put(root, 'package.json', `${JSON.stringify({ name: 'b45l2-099-fx', private: true, type: 'module' })}\n`);
  const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js'];
  for (const f of files) {
    put(root, f, `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('${f} passes', () => { assert.ok(true); });\n`);
  }
  const inv = buildInventory({ files });
  // the canonical plan is OWNED and identical at workers 1, 4, and 8.
  const history = { files: Object.fromEntries(files.map((f) => [f, { isolatedPeakMb: 100 }])) }; // memory known: the level alone decides
  const plans = [1, 4, 8].map((w) => planBatches(inv, { workers: w, batchFiles: 2, history }));
  // never measured: the memory budget (1536 MB at 512 MB a file) holds the batch to three at a time, whatever the level
  for (const w of [4, 8]) assert.equal(planBatches(inv, { workers: w, batchFiles: 2 }).every((b) => b.workers === Math.min(w, b.files.length, 3)), true, `workers=${w} plan ignored the memory budget`);
  const flat = (batches) => batches.flatMap((b) => b.files).sort();
  assert.deepEqual(flat(plans[1]), flat(plans[0]), 'workers=4 changed the canonical plan');
  assert.deepEqual(flat(plans[2]), flat(plans[0]), 'workers=8 changed the canonical plan');
  for (const batches of plans) assert.deepEqual(verifyPlan(inv, batches), { missing: [], duplicated: [], extra: [] });
  // in-batch concurrency is owned by the requested workers level: workers=1 stays serial (no
  // per-batch workers), workers>1 bounds every batch to min(workers, files in the batch).
  assert.equal(plans[0].every((b) => b.workers == null), true, 'workers=1 plan must stay serial');
  assert.equal(plans[1].every((b) => b.workers === Math.min(4, b.files.length)), true, 'workers=4 plan broke the per-batch concurrency rule');
  assert.equal(plans[2].every((b) => b.workers === Math.min(8, b.files.length)), true, 'workers=8 plan broke the per-batch concurrency rule');
  // real concurrent execution at each level: identical results from the real runner.
  for (const w of [1, 4, 8]) {
    const run = runNode(['--test', `--test-concurrency=${w}`, ...files], { cwd: root, timeout: 120000 });
    assert.equal(run.status, 0, `real runner failed at concurrency ${w}: ${run.stderr.slice(-300)}`);
    assert.match(run.stdout, /pass\s+4/);
    assert.match(run.stdout, /fail\s+0/);
  }
  // scoped evidence from another role: a new file contributes at its own tier; every original file
  // still appears exactly once in the reassessed plan (scoped addition never drops or duplicates).
  put(root, 'tests/e-new.test.js', `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('scoped evidence passes', () => { assert.ok(true); });\n`);
  const all = [...files, 'tests/e-new.test.js'];
  const tiers = priorityTiers(all, { newFiles: new Set(['tests/e-new.test.js']) });
  assert.equal(tiers.get('tests/e-new.test.js'), 1, 'scoped evidence did not join at the new-file tier');
  const inv2 = buildInventory({ files: all });
  for (const w of [1, 4, 8]) {
    const batches = planBatches(inv2, { workers: w, batchFiles: 2 });
    assert.deepEqual(verifyPlan(inv2, batches), { missing: [], duplicated: [], extra: [] });
    assert.deepEqual(flat(batches).filter((f) => files.includes(f)).sort(), [...files].sort(), `scoped addition displaced the canonical set at workers=${w}`);
  }
});

// --- V5-12:108 — heavy runner/fixtures/measured resources hand off a verified result or precise prerequisite
it(title('108', SENTENCES['108'], 'driven: real measured ukit --version runs handed to the next caller via baselineRecord/reproduce, every open gate handing off its precise prerequisite (unobserved/single-sample variability, baseline-less claim, unmeasured compare, optimizationGate missing list), a real fixture file, and a real resource capture'), { timeout: 300000 }, () => {
  expectRowIdentity('108');
  // verified result handed off: real measured runs -> record -> the next caller reproduces it.
  const samples = measureVersionRuns(3);
  const mk = (over = {}) => baselineRecord({
    workload: {
      command: 'node bin/ukit --version', testScope: 'CLI startup', inputFixture: 'package.json version field',
      outputObligations: ['stdout equals the package version'],
    },
    selectedChecks: ['version-output'],
    acceptedEvidence: [{ check: 'version-output', ref: `stdout === ${PKG_VERSION}` }],
    provenance: { commit: worktreeCommit(), candidate: sha256Hex(`${worktreeCommit()}:${PKG_VERSION}`) },
    cacheState: 'warm', host: `${os.platform()}-${os.arch()}`, config: 'b45 lane2 hand-off fixture',
    samplesMs: samples, operationRef: 'b45l2-108-baseline',
    ...over,
  });
  const recorded = mk();
  const rerun = mk({ operationRef: 'b45l2-108-rerun' });
  const rep = reproduce(recorded, rerun);
  assert.equal(rep.reproduced, true, `verified result did not hand off: ${rep.reason}`);
  assert.ok(Number.isFinite(rep.devPct), 'reproduction deviation not measured');
  // precise prerequisite hand-offs — every open gate names the exact missing input, never a vague failure.
  assert.deepEqual(variability([]), { n: 0, median: UNKNOWN, spreadPct: UNKNOWN, status: 'unobserved', prerequisite: 'record at least two runs' });
  const single = variability([samples[0]]);
  assert.equal(single.status, 'single-sample');
  assert.equal(single.prerequisite, 'repeat the run to observe variability');
  const claim = speedClaim({ claim: 'unbacked speed claim', baseline: null, candidate: null });
  assert.equal(claim.status, 'open');
  assert.equal(claim.prerequisite, 'capture a comparable baseline for the same workload');
  const unmeasured = compareRuns(recorded, mk({ samplesMs: [], operationRef: 'b45l2-108-no-samples' }));
  assert.equal(unmeasured.verdict, 'unmeasured');
  assert.deepEqual(unmeasured.reasons, ['missing timing samples']);
  const gate = optimizationGate({});
  assert.equal(gate.allowed, false);
  assert.deepEqual(gate.missing, [
    'reproducible baseline (at least two recorded runs)',
    'one ordinary end-to-end task (id + entry point)',
    'bottleneck (none) observed on the task trace',
  ]);
  // a real fixture is handed off as a real file the next caller can read.
  const fixtureRoot = mkTmp('b45l2-108-fx-');
  put(fixtureRoot, 'fixtures/input.json', JSON.stringify({ cases: 3, scope: 'unit' }));
  const fixture = JSON.parse(fs.readFileSync(path.join(fixtureRoot, 'fixtures/input.json'), 'utf8'));
  assert.equal(fixture.cases, 3);
  // measured resources hand off with their observed operation attached; a one-sided resource claim
  // hands off its precise prerequisite instead of a number.
  const res = captureResource('b45l2-108-real-op');
  assert.equal(res.operationRef, 'b45l2-108-real-op');
  assert.ok(res.peakRssBytes > 0 && Number.isFinite(res.peakRssBytes));
  const openRes = resourceClaim({ claim: 'one-sided resource claim', baseline: res, candidate: null });
  assert.equal(openRes.status, 'open');
  assert.match(openRes.prerequisite, /capture resource usage .* for BOTH sides/);
});

// --- V5-12:109 — follow heavy runner/fixtures/measured resources from package/installed entry point to the owning caller
it(title('109', SENTENCES['109'], 'driven: real installed consumer carrying the byte-identical owning post-edit gate, a package-entry ukit --version child, and a real child drive of the INSTALLED gate (--json blocked verdict reaching the owning caller)'), { timeout: 300000 }, () => {
  expectRowIdentity('109');
  const c = spawnConsumer('b45l2-109');
  // the package ships the owning implementation into the installed consumer (trace integrity).
  const installedGate = path.join(c.root, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
  assert.equal(fs.existsSync(installedGate), true, 'installed consumer is missing the owning post-edit gate');
  assert.equal(fs.readFileSync(installedGate, 'utf8'), fs.readFileSync(POST_EDIT, 'utf8'), 'installed copy is not the owning implementation');
  // package entry -> owning caller: the real CLI child answers from the package entry point.
  const pkg = runUkit(['--version'], { cwd: c.root, home: c.home });
  assert.equal(pkg.status, 0, `package entry failed: ${pkg.stderr.slice(-200)}`);
  assert.equal(String(pkg.stdout).trim(), `ukit ${PKG_VERSION}`);
  // installed entry -> owning caller: the INSTALLED gate child classifies a real oversized delta on
  // a shared-risk fixture and hands the verdict back from the caller that owns the operation.
  const rel = '.claude/hooks/installed-trace-target.sh';
  const blob = '#!/bin/bash\necho decision-time\n';
  armPreEditBackup(c.root, rel, blob, { ts: '2026-12-21T00:00:03.000Z' });
  put(c.root, rel, `${blob}${Array.from({ length: 150 }, (_, i) => `installed-trace change ${i}`).join('\n')}\n`);
  const child = runNode([installedGate, '--json'], {
    cwd: c.root, env: { CLAUDE_PROJECT_DIR: c.root }, timeout: 60000,
    input: JSON.stringify({ tool_input: { file_path: path.join(c.root, rel) } }),
  });
  assert.equal(child.status, 0, `installed gate child exit ${child.status}: ${child.stderr.slice(-200)}`);
  const verdict = JSON.parse(child.stdout.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop());
  assert.equal(verdict.status, 'blocked', 'the installed entry did not reach the owning classifier');
  assert.match(verdict.message, /BLOCKED: '/);
  assert.match(child.stderr, /\[ukit-safe-patch\] ADVISORY: '/, 'advisory announcement missing from the installed trace');
  // the verdict carries the real measured delta from the real files (fixtures flowed through the trace).
  assert.ok(verdict.delta.changedLines > 120, `verdict lost the measured delta: ${JSON.stringify(verdict.delta ?? null)}`);
  assert.equal(verdict.file, rel);
});

// --- V5-12:111 — heavy runner/fixtures/measured resources when input or capability changes between decision and execution
it(title('111', SENTENCES['111'], 'driven: real verifyPostEdit gate over a consumer with decision-time backups whose live inputs change before execution (delta re-inspected from real files, consumed baseline skipped honestly) + real hook children proving the advisory->strict capability flip (exit 0 vs exit 2)'), { timeout: 300000 }, async () => {
  expectRowIdentity('111');
  const c = spawnConsumer('b45l2-111');
  // decision: decision-time backups recorded for two fixtures; execution: the live inputs change.
  const changedRel = '.claude/hooks/input-change-target.sh';
  const changedBlob = '#!/bin/bash\necho decision-time\n';
  armPreEditBackup(c.root, changedRel, changedBlob, { ts: '2026-12-21T00:00:04.000Z' });
  put(c.root, changedRel, `${changedBlob}${Array.from({ length: 150 }, (_, i) => `post-decision change ${i}`).join('\n')}\n`);
  const okRel = 'src/cli/commands/input-change-ok.js';
  const okBlob = 'export const decided = 1;\n';
  armPreEditBackup(c.root, okRel, okBlob, { ts: '2026-12-21T00:00:05.000Z' });
  put(c.root, okRel, `${okBlob}export const executed = 2;\n`);
  // the gate re-inspects the REAL current input (not the decision): shared-risk blocked, other ok.
  const blocked = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, changedRel) } } });
  assert.equal(blocked.status, 'blocked');
  assert.ok(blocked.delta.changedLines > 120, 'gate did not re-inspect the changed input');
  const ok = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, okRel) } } });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.delta.changedLines, 1);
  // capability change: the baseline is consumed between decision and execution -> skipped honestly,
  // never a fabricated delta.
  const consumedRel = 'src/cli/commands/input-change-consumed.js';
  const consumedBlob = 'export const consumed = 1;\n';
  armPreEditBackup(c.root, consumedRel, consumedBlob, { ts: '2026-12-21T00:00:06.000Z' });
  put(c.root, consumedRel, `${consumedBlob}export const later = 2;\n`);
  const first = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, consumedRel) } } });
  assert.equal(first.status, 'ok');
  const skipped = await verifyPostEdit({ projectRoot: c.root, payload: { tool_input: { file_path: path.join(c.root, consumedRel) } } });
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.reason, 'no-backup');
  // capability flip through real hook children: the SAME oversized delta is advisory (exit 0) under
  // the installed default and hard-stops (exit 2) once the custom setting turns strict.
  const armChild = (rel2, ts) => {
    const blob2 = '#!/bin/bash\necho decision-time\n';
    armPreEditBackup(c.root, rel2, blob2, { ts });
    put(c.root, rel2, `${blob2}${Array.from({ length: 150 }, (_, i) => `capability change ${i}`).join('\n')}\n`);
  };
  const runChild = (rel2) => runNode([POST_EDIT, '--json'], {
    cwd: c.root, env: { CLAUDE_PROJECT_DIR: c.root }, timeout: 60000,
    input: JSON.stringify({ tool_input: { file_path: path.join(c.root, rel2) } }),
  });
  const parseVerdict = (child2) => JSON.parse(child2.stdout.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop());
  armChild('.claude/hooks/capability-advisory.sh', '2026-12-21T00:00:07.000Z');
  const advisoryChild = runChild('.claude/hooks/capability-advisory.sh');
  assert.equal(advisoryChild.status, 0, `advisory child exit ${advisoryChild.status}: ${advisoryChild.stdout.slice(-200)}`);
  assert.equal(parseVerdict(advisoryChild).status, 'blocked');
  assert.match(advisoryChild.stderr, /\[ukit-safe-patch\] ADVISORY: '/);
  const cfgPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.safePatch = { ...(cfg.safePatch ?? {}), advisoryOnly: false };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  armChild('.claude/hooks/capability-strict.sh', '2026-12-21T00:00:08.000Z');
  const strictChild = runChild('.claude/hooks/capability-strict.sh');
  assert.equal(strictChild.status, 2, `strict child exit ${strictChild.status}: ${strictChild.stdout.slice(-200)}`);
  assert.equal(parseVerdict(strictChild).status, 'blocked');
  assert.match(strictChild.stderr, /\[ukit-safe-patch\] BLOCKED: '/);
});

// --- V5-12:112 — reassess the chosen change for test-suite and memory feedback on expansion
it(title('112', SENTENCES['112'], 'driven: real test-batches inventory with real collected case counts through oversizedFiles (default budget flags, widened budget reassessed) + priorityTiers caller expansion with fail-first summary + real memory probes (availableMemoryMb, waitForMemory bounded timeout)'), { timeout: 300000 }, async () => {
  expectRowIdentity('112');
  const root = mkTmp('b45l2-112-fx-');
  // test-suite feedback on real collected case counts: a 120-case unit file and a 2-case file.
  const bigCases = Array.from({ length: 120 }, (_, i) => `it('case ${i}', () => {});`).join('\n');
  put(root, 'tests/big.test.js', `import { it } from 'node:test';\n${bigCases}\n`);
  put(root, 'tests/small.test.js', `import { it } from 'node:test';\nit('small 1', () => {});\nit('small 2', () => {});\n`);
  const files = ['tests/big.test.js', 'tests/small.test.js'];
  const inv = buildInventory({
    files,
    tests: [
      ...Array.from({ length: 120 }, (_, i) => ({ file: 'tests/big.test.js', id: `tests/big.test.js::case-${i}` })),
      { file: 'tests/small.test.js', id: 'tests/small.test.js::small-1' },
      { file: 'tests/small.test.js', id: 'tests/small.test.js::small-2' },
    ],
  });
  assert.equal(inv.caseCounts.get('tests/big.test.js'), 120);
  assert.equal(inv.caseCounts.get('tests/small.test.js'), 2);
  // feedback 1 (default budgets): the oversized report names the real counts and the real budget.
  const flagged = oversizedFiles(inv, BUDGETS);
  const big = flagged.find((f) => f.file === 'tests/big.test.js');
  assert.ok(big, 'default budgets did not flag the oversized suite');
  assert.equal(big.category, 'unit');
  assert.equal(big.cases, 120);
  assert.ok(big.cases > big.budget, 'flagged file is not over its recorded budget');
  assert.equal(flagged.some((f) => f.file === 'tests/small.test.js'), false, 'within-budget file wrongly flagged');
  // reassessment on expansion: widening the budget (supported behavior) shrinks the oversized list.
  const widened = oversizedFiles(inv, { unit: { file: big.cases + 1 } });
  assert.equal(widened.length, 0, 'widened budgets were not reassessed');
  // feedback 2 (affected callers): a second caller of the changed source joins the reassessed inventory.
  put(root, 'tests/cart.test.js', `import { it } from 'node:test';\nit('cart', () => {});\n`);
  put(root, 'tests/mate.test.js', `import { it } from 'node:test';\nit('mate', () => {});\n`);
  const cartFiles = ['tests/cart.test.js', 'tests/mate.test.js'];
  const changed = new Set(['src/cart.js']);
  const tiers = priorityTiers(cartFiles, { devChanged: changed });
  assert.equal(tiers.get('tests/cart.test.js'), 3, 'owning test caller not reassessed into the hot front');
  assert.equal(tiers.get('tests/mate.test.js'), 4, 'module-mate caller not reassessed');
  const invCart = buildInventory({ files: cartFiles });
  const batches = planBatches(invCart, { batchFiles: 1, devChanged: changed });
  assert.deepEqual(verifyPlan(invCart, batches), { missing: [], duplicated: [], extra: [] });
  assert.equal(batches[0].files[0], 'tests/cart.test.js', 'fail-first order not applied');
  assert.match(failFirstSummary(batches, tiers), /fail-first: 2 file\(s\) in 1 area\(s\) moved to the front/);
  // feedback 3 (memory): real execution-state probes; a bounded wait hands off the precise not-ready state.
  const freeMb = availableMemoryMb();
  assert.ok(Number.isFinite(freeMb) && freeMb > 0, 'real memory probe returned no number');
  const waitOk = await waitForMemory({ criticalFreeMb: Math.max(1, Math.floor(freeMb / 2)), maxWaitMs: 1000, pollMs: 25 });
  assert.equal(waitOk.ok, true);
  assert.ok(Number.isFinite(waitOk.freeMb));
  const waitBound = await waitForMemory({ criticalFreeMb: freeMb + 1000000, maxWaitMs: 60, pollMs: 10 });
  assert.equal(waitBound.ok, false, 'bounded wait never handed off the not-ready state');
  assert.ok(waitBound.waitedMs >= 60, 'bounded wait did not respect its bound');
});

// --- V5-12:117 — earlier data/stored settings/generated copies vs the current behavior
it(title('117', SENTENCES['117'], 'driven: real consumer with legacy/unknown stored settings surviving an install re-run, generated-copy compatibility through the real managed merge over the installed CLAUDE.md, and stored journal state (corrupt/complete) read by the current code + a real checkpoint run completing and clearing the journal'), { timeout: 300000 }, async () => {
  expectRowIdentity('117');
  const c = spawnConsumer('b45l2-117');
  // stored settings from an earlier state: unknown legacy keys + custom safePatch values.
  const cfgPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.legacyUnknownKey = { keptKey: 'legacy-value' };
  cfg.safePatch = { ...(cfg.safePatch ?? {}), deltaMaxDiffCells: 12345 };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  // changed behavior arrives (a real install re-run): earlier stored settings must stay compatible.
  const again = runUkit(['install', '--tools=none'], { cwd: c.root, home: c.home, timeout: 180000 });
  assert.equal(again.status, 0, `changed-behavior install failed: ${(again.stderr || again.stdout).slice(-300)}`);
  const cfg2 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.deepEqual(cfg2.legacyUnknownKey, { keptKey: 'legacy-value' }, 'unknown legacy setting dropped by the current behavior');
  assert.equal(cfg2.safePatch.deltaMaxDiffCells, 12345, 'custom safePatch setting dropped');
  // generated copies: the installed CLAUDE.md is a generated copy; the current merge behavior keeps
  // it compatible (idempotent with its own record, owner edits preserved).
  const installedClaude = fs.readFileSync(path.join(c.root, 'CLAUDE.md'), 'utf8');
  const recorded = recordFor(installedClaude);
  const idem = mergeManagedTemplate({ existing: installedClaude, template: installedClaude, recorded });
  assert.equal(idem.changed, false, 'generated copy is not idempotent under the current merge');
  const ownerEdit = installedClaude.replace(/(## [^\n]+\n)/, '$1\nOwner note: keep this line.\n');
  const merged = mergeManagedTemplate({ existing: ownerEdit, template: installedClaude, recorded });
  assert.ok(merged.content.includes('Owner note: keep this line.'), 'owner edit in the generated copy did not survive the current merge');
  // earlier journal data: a corrupt stored journal is read by the current code as interrupted-with-no-details.
  const meta = installMetaPathOf(c.root);
  const journalFile = journalPathFor(meta);
  fs.mkdirSync(path.dirname(journalFile), { recursive: true });
  fs.writeFileSync(journalFile, 'not json at all');
  const corrupt = await readJournal(meta);
  assert.equal(corrupt.corrupt, true);
  assert.equal(corrupt.status, 'in-progress');
  const d1 = describeInterruption(corrupt);
  assert.equal(d1.interrupted, true);
  assert.equal(d1.phase, 'unknown');
  // a completed earlier run hands off NO interruption.
  assert.equal(describeInterruption(null), null);
  assert.equal(describeInterruption({ status: 'complete' }), null);
  // the current behavior's own real run: a fresh checkpoint trace reaches complete and clears the
  // stored journal, and the canonical ledger still parses as the real schema.
  const journal = new InstallJournal(meta);
  await journal.begin({ version: PKG_VERSION, planned: ['src/a.js'] });
  await journal.phase('apply');
  await journal.phase('prune');
  await journal.complete();
  assert.equal(fs.existsSync(journalFile), false, 'completed run left its journal behind');
  assert.equal(await readJournal(meta), null);
  const ledger = JSON.parse(fs.readFileSync(meta, 'utf8'));
  assert.ok(Array.isArray(ledger.files) && ledger.files.length > 0, 'generated ledger no longer parses');
});

// --- V5-12:129 — the developer-feedback-loop owner keeps canonical state; other roles contribute scoped evidence
it(title('129', SENTENCES['129'], 'driven: real fixture feedback loop (source change pulls the owning test fail-first through priorityTiers/planBatches, real node --test child closes the loop) with buildAffinity ownership keys and another role\'s scoped helper-sharing test in its own batch'), { timeout: 300000 }, () => {
  expectRowIdentity('129');
  const root = mkTmp('b45l2-129-fx-');
  put(root, 'package.json', `${JSON.stringify({ name: 'b45l2-129-fx', private: true, type: 'module' })}\n`);
  put(root, 'src/loop.js', 'export const step = (n) => n + 1;\n');
  put(root, 'tests/loop.test.js', `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('loop step', () => { assert.ok(true); });\n`);
  put(root, 'tests/mate.test.js', `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('mate', () => { assert.ok(true); });\n`);
  put(root, 'tests/unrelated.test.js', `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('unrelated', () => { assert.ok(true); });\n`);
  put(root, 'tests/e2e/far.test.js', `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('far', () => { assert.ok(true); });\n`);
  const files = ['tests/loop.test.js', 'tests/mate.test.js', 'tests/e2e/far.test.js'];
  // the loop owner: a change to src/loop.js pulls the owning test and its same-directory
  // module-mate to the canonical hot front; a file in another area stays out of the hot front.
  const changed = new Set(['src/loop.js']);
  const tiers = priorityTiers(files, { devChanged: changed });
  assert.equal(tiers.get('tests/loop.test.js'), 3, 'owning test not at the dev-changed tier');
  assert.equal(tiers.get('tests/mate.test.js'), 4, 'module-mate not pulled into the hot front');
  assert.equal(tiers.get('tests/e2e/far.test.js'), 5, 'unrelated area wrongly prioritized');
  const inv = buildInventory({ files });
  const batches = planBatches(inv, { devChanged: changed, batchFiles: 1 });
  assert.deepEqual(verifyPlan(inv, batches), { missing: [], duplicated: [], extra: [] });
  assert.equal(batches[0].files[0], 'tests/loop.test.js', 'fail-first front missing the hot file');
  assert.match(failFirstSummary(batches, tiers), /fail-first: 2 file\(s\) in 1 area\(s\) moved to the front/);
  // the real loop closes: the real runner over the fixture runs the owning test and passes.
  const run = runNode(['--test', 'tests/loop.test.js'], { cwd: root, timeout: 60000 });
  assert.equal(run.status, 0, `feedback loop failed: ${run.stderr.slice(-300)}`);
  assert.match(run.stdout, /pass\s+1/);
  assert.match(run.stdout, /fail\s+0/);
  // other roles contribute scoped evidence: a helper-sharing test records its own fixture in its
  // affinity key and is isolated in its own batch; helper-less files share the bare scope key.
  put(root, 'tests/helpers/loop-fixtures.js', 'export const fixture = 1;\n');
  put(root, 'tests/extra.test.js', `import { fixture } from './helpers/loop-fixtures.js';\nimport { it } from 'node:test';\nit('scoped evidence', () => { assert.equal(fixture, 1); });\n`);
  const affFiles = ['tests/loop.test.js', 'tests/extra.test.js', 'tests/unrelated.test.js'];
  const aff = buildAffinity(root, affFiles);
  assert.equal(aff.get('tests/extra.test.js').key, '.|tests/helpers/loop-fixtures.js', 'scoped sharer key does not record its helper fixture');
  assert.deepEqual(aff.get('tests/extra.test.js').helpers, ['tests/helpers/loop-fixtures.js']);
  assert.equal(aff.get('tests/loop.test.js').key, '.|', 'helper-less owner key is not the bare scope key');
  assert.equal(aff.get('tests/unrelated.test.js').key, aff.get('tests/loop.test.js').key, 'helper-less files do not share the scope key');
  const inv2 = buildInventory({ files: affFiles });
  const batches2 = planBatches(inv2, { affinity: aff, batchFiles: 10 });
  assert.deepEqual(verifyPlan(inv2, batches2), { missing: [], duplicated: [], extra: [] });
  const sharerBatch = batches2.find((b) => b.files.includes('tests/extra.test.js'));
  assert.deepEqual(sharerBatch.files, ['tests/extra.test.js'], 'scoped helper-sharing role not isolated in its own batch');
  assert.equal(sharerBatch.affinityKey, '.|tests/helpers/loop-fixtures.js', 'batch did not carry the sharer affinity key');
  const bareBatch = batches2.find((b) => b.files.includes('tests/loop.test.js'));
  assert.deepEqual(bareBatch.files.sort(), ['tests/loop.test.js', 'tests/unrelated.test.js'], 'bare-scope files did not share the scope batch');
});
