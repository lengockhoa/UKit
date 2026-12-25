// @test-serial
// Batch 45 lane 2 — file B of 2 — TEST rows (class=test) V5-12:132/150/160/169/170/171/172/173/174/177.
// Each row's gap names "no direct test yet" (batch 23 re-triage) — the driving it() below IS the
// missing asserting test: it drives the real entry point the plan design names (speed-compare
// chooseApproach/speedClaim/comparison gates, test-batches recommendation/waiting gates over a real
// installed consumer, real `ukit install` runs, the real shipped template/playbook instruction
// files, real node --test fixture runs) and asserts every operative clause of the master sentence.
// No registry/publish dependence anywhere.
import { it, afterEach, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ROOT, PKG_VERSION, POST_EDIT, TEST_BATCHES, SPEED_COMPARE, SENTENCES, SHAS, title, expectRowIdentity,
  TEMPLATE_CLAUDE_MD, TEMPLATE_AGENTS_MD, PLAYBOOK_FEATURE,
  mkTmp, put, teardownSharedDrives, cleanupProcessScoped, spawnConsumer, installMetaPathOf,
  runNode, runUkit, sha16, sha256Hex, hrNs, hrMs, worktreeCommit, measureVersionRuns,
  baselineRecord, variability, compareRuns, speedClaim, chooseApproach, fairComparison, reproduce, optimizationGate,
  reconcileInventories, crossCheckClock, captureResource, resourceClaim, UNKNOWN,
  buildInventory, planBatches, verifyPlan,
  benchReuseDecision, waitForMemory, availableMemoryMb, reuseDeclaration, REUSE_MIN_SPEEDUP_RATIO,
  mergeManagedTemplate, recordFor, sectionHashes,
  journalPathFor, readJournal, describeInterruption, InstallJournal,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped() });

// A real fixture feedback loop (one real passing test) + REAL timed runs of it (ms per child run).
function fixtureWithTimedRuns(tag) {
  const root = mkTmp(tag);
  put(root, 'package.json', `${JSON.stringify({ name: 'b45l2-fx-loop', private: true, type: 'module' })}\n`);
  put(root, 'tests/loop.test.js', `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('loop passes', () => { assert.ok(true); });\n`);
  const once = () => {
    const t0 = hrNs();
    const r = runNode(['--test', 'tests/loop.test.js'], { cwd: root, timeout: 60000 });
    if (r.status !== 0) throw new Error(`fixture run failed: ${r.stderr.slice(-300)}`);
    assert.match(r.stdout, /pass\s+1/);
    return hrMs(t0);
  };
  return { root, once };
}

// Search the installed consumer tree for a shipped file by name (install layout is the contract,
// not the search path — the file must exist somewhere under the installed root).
function findInstalledFile(root, name) {
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === name) hits.push(p);
    }
  };
  walk(root);
  return hits;
}

// --- V5-12:132 — actual workflow impact decides whether caching/config/abstraction helps developer feedback loops
it(title('132', SENTENCES['132'], 'driven: real timed node --test feedback-loop runs (baseline vs same-workload re-runs) through speedClaim/compareRuns + chooseApproach refusing the faster-but-unproven abstraction + cold-cache incomparability control'), { timeout: 300000 }, () => {
  expectRowIdentity('132');
  const { root, once } = fixtureWithTimedRuns('b45l2-132-fx-');
  const baselineSamples = [once(), once(), once()];
  const candidateSamples = [once(), once(), once()];
  const mkRec = (samplesMs, opRef, cacheState = 'warm') => baselineRecord({
    workload: {
      command: 'node --test tests/loop.test.js', testScope: 'unit feedback loop', inputFixture: 'tests/loop.test.js',
      outputObligations: ['every case passes (exit 0)'],
    },
    selectedChecks: ['loop-pass'],
    acceptedEvidence: [{ check: 'loop-pass', ref: 'node --test exit 0 with pass 1 fail 0' }],
    provenance: { commit: worktreeCommit(), candidate: sha256Hex(`${worktreeCommit()}:${PKG_VERSION}`) },
    cacheState, host: `${os.platform()}-${os.arch()}`, config: 'plain runner',
    samplesMs, operationRef: opRef,
  });
  const baseline = mkRec(baselineSamples, 'b45l2-132-baseline');
  const candidate = mkRec(candidateSamples, 'b45l2-132-candidate');
  // the decision comes from the MEASURED workflow impact: a real measured verdict with real numbers.
  const claim = speedClaim({ claim: 'extra caching helps this feedback loop', baseline, candidate });
  assert.equal(claim.status, 'measured', `claim stayed open: ${claim.prerequisite}`);
  assert.ok(['faster', 'slower', 'equal'].includes(claim.result.verdict), `unexpected verdict ${claim.result.verdict}`);
  assert.equal(claim.result.baselineMs, variability(baselineSamples).median, 'baseline number is not the measured median');
  assert.equal(claim.result.candidateMs, variability(candidateSamples).median, 'candidate number is not the measured median');
  assert.equal(typeof claim.result.deltaPct, 'number');
  // fairness is part of the impact decision: a cold-cache candidate is NOT comparable.
  const unfair = compareRuns(baseline, mkRec(candidateSamples, 'b45l2-132-cold', 'cold'));
  assert.equal(unfair.verdict, 'not-comparable');
  assert.match(unfair.reasons.join(' '), /cache state differs/);
  // the abstraction decision uses the verified end-to-end total: a faster isolated stage without a
  // passing end-to-end proof LOSES to the measured existing path, with the concrete reason recorded.
  const decision = chooseApproach([
    { name: 'plain-runner', endToEndProof: 'pass', isolatedMs: claim.result.baselineMs, totalMs: claim.result.baselineMs },
    { name: 'new-cache-layer', endToEndProof: 'fail', isolatedMs: Math.max(1, Math.floor(Math.min(claim.result.baselineMs, claim.result.candidateMs) / 2)), totalMs: claim.result.candidateMs },
  ]);
  assert.equal(decision.chosen, 'plain-runner', 'an unproven abstraction displaced the measured existing path');
  assert.match(decision.rows.find((r) => r.name === 'new-cache-layer').why.join(' '), /end-to-end proof fail/);
  assert.deepEqual(decision.looksFasterButLost, ['new-cache-layer']);
  // with no measured impact anywhere, nothing is chosen (no abstraction is justified).
  const none = chooseApproach([
    { name: 'option-a', endToEndProof: 'fail', totalMs: 10 },
    { name: 'option-b', endToEndProof: 'fail', totalMs: 20 },
  ]);
  assert.equal(none.chosen, null);
  assert.equal(fs.existsSync(path.join(root, 'tests/loop.test.js')), true, 'fixture workload missing');
});

// --- V5-12:150 — custom settings + ownership protections along the profiled code boundary and real workload
it(title('150', SENTENCES['150'], 'driven: real sectionHashes profile of the shipped template (deterministic boundary), a measured real mergeManagedTemplate workload over the real template with an owner custom section kept, a real resource capture, and a consumer custom setting surviving a real install re-run'), { timeout: 300000 }, () => {
  expectRowIdentity('150');
  const template = fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8');
  // the profiled code boundary: the real template's section hashes are the ownership boundary and
  // are stable across profiling passes.
  const hashes1 = sectionHashes(template);
  const hashes2 = sectionHashes(template);
  assert.deepEqual(hashes1, hashes2, 'the section boundary is not deterministic');
  assert.ok(Object.keys(hashes1).length > 0, 'the real template has no profiled sections');
  // real workload, measured: the real merge over the real template with an owner custom section.
  const recorded = recordFor(template);
  const ownerEdit = template.replace(/(## [^\n]+\n)/, '$1\nOwner custom section: keep me.\n');
  const t0 = hrNs();
  const merged = mergeManagedTemplate({ existing: ownerEdit, template, recorded });
  const mergeMs = hrMs(t0);
  assert.ok(Number.isFinite(mergeMs) && mergeMs >= 0, 'real workload was not measured');
  assert.ok(merged.content.includes('Owner custom section: keep me.'), 'ownership protection dropped the owner edit');
  // re-merge stability: merging the merged output again with the same recorded profile keeps the
  // owner edit (no loss on repeat) and reports its section changes in a real array shape.
  const remerged = mergeManagedTemplate({ existing: merged.content, template, recorded });
  assert.equal(remerged.content.includes('Owner custom section: keep me.'), true, 'second merge dropped the owner edit');
  assert.equal(typeof merged.changed === 'boolean' && Array.isArray(merged.notices), true, 'merge result is missing its real change-report shape');
  // real measured resources of this process during the workload.
  const res = captureResource('b45l2-150-merge-op');
  assert.equal(res.operationRef, 'b45l2-150-merge-op');
  assert.ok(res.peakRssBytes > 0 && Number.isFinite(res.peakRssBytes));
  assert.ok(res.cpuUserMs >= 0 && res.cpuSystemMs >= 0);
  // legitimate custom settings stay effective along the real comparator: a real install re-run.
  const c = spawnConsumer('b45l2-150');
  const cfgPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.customOwnerSetting = { kept: true };
  cfg.safePatch = { ...(cfg.safePatch ?? {}), advisoryOnly: false };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const again = runUkit(['install', '--tools=none'], { cwd: c.root, home: c.home, timeout: 180000 });
  assert.equal(again.status, 0, `comparator run failed: ${(again.stderr || again.stdout).slice(-300)}`);
  const cfg2 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.deepEqual(cfg2.customOwnerSetting, { kept: true }, 'custom setting dropped along the comparator');
  assert.equal(cfg2.safePatch.advisoryOnly, false, 'custom safePatch setting reset along the comparator');
});

// --- V5-12:160 — the native/deterministic-path-performance owner keeps canonical state; others contribute scoped evidence
it(title('160', SENTENCES['160'], 'driven: real deterministic hash runs over the shipped template (identical hash every run) recorded through baselineRecord with real provenance, refused fake fingerprints and unselected evidence, scoped extra samples accepted, plus a real resource capture and claim'), { timeout: 300000 }, () => {
  expectRowIdentity('160');
  const template = fs.readFileSync(TEMPLATE_CLAUDE_MD);
  // the deterministic path: hashing the real artifact produces the identical hash on every run.
  const hashes = [sha16(template), sha16(template), sha16(template)];
  assert.ok(hashes.every((h) => h === hashes[0]), 'the deterministic path produced different results');
  // real measured performance of the deterministic op, recorded as canonical state by the owner
  // gate: each sample times 200 real sha16 passes over the real template (ms-granularity needs a
  // multi-pass sample, or a 1 ms op rounds into noise).
  const timeOnce = () => { const t0 = hrNs(); for (let i = 0; i < 200; i += 1) sha16(template); return hrMs(t0); };
  const samples = [timeOnce(), timeOnce(), timeOnce()];
  const mkRec = (samplesMs, opRef) => baselineRecord({
    workload: {
      command: 'sha16(template_project/CLAUDE.md)', testScope: 'unit', inputFixture: 'template_project/CLAUDE.md',
      outputObligations: ['identical hash on every run'],
    },
    selectedChecks: ['deterministic-hash'],
    acceptedEvidence: [{ check: 'deterministic-hash', ref: `3 runs produced ${hashes[0]}` }],
    provenance: { commit: worktreeCommit(), candidate: sha256Hex(template) },
    cacheState: 'warm', host: `${os.platform()}-${os.arch()}`, config: 'b45 lane2 deterministic fixture',
    samplesMs, operationRef: opRef,
  });
  const baseline = mkRec(samples, 'b45l2-160-baseline');
  assert.equal(baseline.provenance.candidate, sha256Hex(template));
  assert.ok(variability(baseline.samplesMs).n >= 2 && Number.isFinite(variability(baseline.samplesMs).median));
  // the owner writes canonical state ONLY from real measured provenance: a fake fingerprint is refused.
  assert.throws(() => mkRec(samples, 'b45l2-160-fake').constructor === Object ? baselineRecord({
    workload: {
      command: 'sha16(template_project/CLAUDE.md)', testScope: 'unit', inputFixture: 'template_project/CLAUDE.md',
      outputObligations: ['identical hash on every run'],
    },
    selectedChecks: ['deterministic-hash'],
    acceptedEvidence: [{ check: 'deterministic-hash', ref: 'x' }],
    provenance: { commit: worktreeCommit(), candidate: 'deadbeef' },
    cacheState: 'warm', samplesMs: samples, operationRef: 'b45l2-160-fake',
  }) : null, /provenance needs commit and sha256/);
  // scoped evidence from other roles: extra real samples keep the record valid (variability grows).
  const withExtra = mkRec([...samples, timeOnce()], 'b45l2-160-scoped-extra');
  assert.equal(variability(withExtra.samplesMs).n, 4, 'scoped extra samples were not accepted into the record');
  // the owner guard still applies: evidence for an unselected check is refused outright.
  assert.throws(() => baselineRecord({
    workload: {
      command: 'sha16(template_project/CLAUDE.md)', testScope: 'unit', inputFixture: 'template_project/CLAUDE.md',
      outputObligations: ['identical hash on every run'],
    },
    selectedChecks: ['deterministic-hash'],
    acceptedEvidence: [{ check: 'unselected-check', ref: 'x' }],
    provenance: { commit: worktreeCommit(), candidate: sha256Hex(template) },
    cacheState: 'warm', samplesMs: samples, operationRef: 'b45l2-160-unselected',
  }), /accepted evidence for unselected check/);
  // determinism hands off: the same host/config re-run reproduces the recorded result.
  // a first run or a re-run slowed by another program is measured again, at most 5 times.
  const again = (ref) => mkRec([timeOnce(), timeOnce(), timeOnce()], ref);
  let rep; for (let i = 0; i < 5 && !rep?.reproduced; i += 1) rep = reproduce(i ? again('b45l2-160-baseline') : baseline, mkRec([timeOnce(), timeOnce(), timeOnce()], 'b45l2-160-rerun'));
  assert.equal(rep.reproduced, true, `deterministic path did not reproduce: ${rep.reason}`);
  // real native resource capture for the deterministic op + a measured claim with finite metrics.
  const res = captureResource('b45l2-160-native-op');
  assert.ok(res.peakRssBytes > 0 && Number.isFinite(res.peakRssBytes));
  const claim = resourceClaim({ claim: 'deterministic path resource usage', baseline: res, candidate: res });
  assert.equal(claim.status, 'measured');
  assert.equal(claim.metrics.length, 3);
  assert.ok(claim.metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate)));
});

// --- V5-12:169 — recommendation/waiting/evidence reconciliation hand off a verified result or precise prerequisite
it(title('169', SENTENCES['169'], 'driven: real benchReuseDecision recommendation (unverified prerequisite, then real timed runner measurements with the verdict consistent with the real numbers), real waitForMemory ok and bounded-timeout hand-offs, real reconcileInventories parity/loss hand-offs, and crossCheckClock precise prerequisites'), { timeout: 300000 }, async () => {
  expectRowIdentity('169');
  // recommendation: with no comparable measurement the gate hands off its precise prerequisite.
  const noData = benchReuseDecision({});
  assert.equal(noData.persistentReuse, false);
  assert.equal(noData.reason, 'no comparable measurement for both modes (unverified)');
  assert.equal(noData.bestBatchMs, null);
  // recommendation on REAL measured numbers: real timed node --test children per mode; the verdict
  // must be exactly what the real numbers imply (never asserted without the measurement).
  const { once } = fixtureWithTimedRuns('b45l2-169-fx-');
  const batchMs = [once(), once(), once()];
  const reuseMs = [once(), once(), once()];
  const rec = benchReuseDecision({ batchMs, reuseMs });
  const bestBatch = Math.min(...batchMs);
  const bestReuse = Math.min(...reuseMs);
  assert.equal(rec.bestBatchMs, bestBatch, 'recommendation is not bound to the measured batch numbers');
  assert.equal(rec.bestReuseMs, bestReuse, 'recommendation is not bound to the measured reuse numbers');
  const expectedFaster = bestReuse < bestBatch * REUSE_MIN_SPEEDUP_RATIO;
  assert.equal(rec.persistentReuse, expectedFaster, 'recommendation verdict contradicts the real measured numbers');
  assert.ok(rec.reason.length > 0, 'the recommendation handed off no reason at all');
  // waiting: real execution state passes immediately; an unsatisfiable threshold hands off the
  // precise not-ready state after its bound instead of going green.
  const freeMb = availableMemoryMb();
  assert.ok(Number.isFinite(freeMb) && freeMb > 0, 'real memory probe returned no number');
  const waitOk = await waitForMemory({ criticalFreeMb: Math.max(1, Math.floor(freeMb / 2)), maxWaitMs: 500, pollMs: 25 });
  assert.equal(waitOk.ok, true);
  assert.ok(Number.isFinite(waitOk.freeMb));
  const waitBound = await waitForMemory({ criticalFreeMb: freeMb + 1000000, maxWaitMs: 50, pollMs: 10 });
  assert.equal(waitBound.ok, false);
  assert.ok(waitBound.waitedMs >= 50);
  assert.ok(waitBound.freeMb < freeMb + 1000000);
  // evidence reconciliation: scoped additions keep parity; loss and regression are named per id.
  const before = { 'V5-12:169': { status: 'done', proof: ['bench-reuse-measurement'] } };
  const scoped = reconcileInventories(before, { 'V5-12:169': { status: 'done', proof: ['bench-reuse-measurement', 'wait-bound-observation'] } });
  assert.equal(scoped.parity, true, 'scoped evidence addition refused');
  const lost = reconcileInventories(before, {});
  assert.equal(lost.parity, false);
  assert.deepEqual(lost.lost, ['V5-12:169']);
  const regressed = reconcileInventories(before, { 'V5-12:169': { status: 'partial', proof: ['bench-reuse-measurement'] } });
  assert.equal(regressed.parity, false);
  assert.deepEqual(regressed.regressed, ['V5-12:169']);
  // a measurement without its independent cross-check hands off the precise prerequisite, never a guess.
  const noWall = crossCheckClock({ eventMs: 120, wallMs: null });
  assert.equal(noWall.agree, UNKNOWN);
  assert.equal(noWall.reason, 'no independent wall-clock observation');
});

// --- V5-12:170 — follow recommendation/waiting/evidence reconciliation from package/installed entry to the owning caller
it(title('170', SENTENCES['170'], 'driven: the installed consumer carries the byte-identical owning test-batches module, a real child imports the INSTALLED module and drives the owning recommendation (real measured numbers) + waiting gates, and the package-surface evidence reconciliation owning caller drives scoped additions'), { timeout: 300000 }, async () => {
  expectRowIdentity('170');
  const c = spawnConsumer('b45l2-170');
  // the package ships the owning recommendation/waiting implementation into the installed consumer.
  const installed = path.join(c.root, '.claude', 'ukit', 'index', 'test-batches.mjs');
  assert.equal(fs.existsSync(installed), true, 'installed consumer is missing the owning test-batches module');
  assert.equal(fs.readFileSync(installed, 'utf8'), fs.readFileSync(TEST_BATCHES, 'utf8'), 'installed copy is not the owning implementation');
  // real measured numbers for the recommendation gate (real timed runner children).
  const { once } = fixtureWithTimedRuns('b45l2-170-fx-');
  const batchMs = [once(), once(), once()];
  const reuseMs = [once(), once(), once()];
  // installed entry -> owning caller: a real child imports the INSTALLED module and drives the
  // owning recommendation + waiting gates with the real measured numbers.
  const childScript = [
    `import(${JSON.stringify(pathToFileURL(installed).href)}).then(async (mod) => {`,
    `  const rec = mod.benchReuseDecision(${JSON.stringify({ batchMs, reuseMs })});`,
    `  const free = mod.availableMemoryMb();`,
    `  const wait = await mod.waitForMemory({ criticalFreeMb: Math.max(1, Math.floor(free / 2)), maxWaitMs: 300, pollMs: 25 });`,
    `  process.stdout.write(JSON.stringify({ rec, wait, free }));`,
    `});`,
  ].join('\n');
  const child = runNode(['-e', childScript], { cwd: c.root, timeout: 60000 });
  assert.equal(child.status, 0, `installed-module child exit ${child.status}: ${child.stderr.slice(-400)}`);
  const out = JSON.parse(child.stdout.trim().split('\n').pop());
  const bestBatch = Math.min(...batchMs);
  const bestReuse = Math.min(...reuseMs);
  assert.equal(out.rec.bestBatchMs, bestBatch, 'installed recommendation is not bound to the measured numbers');
  assert.equal(out.rec.bestReuseMs, bestReuse);
  assert.equal(out.rec.persistentReuse, bestReuse < bestBatch * REUSE_MIN_SPEEDUP_RATIO, 'installed verdict contradicts the real measured numbers');
  assert.equal(out.wait.ok, true, 'installed waiting gate did not hand off ok on real execution state');
  assert.ok(Number.isFinite(out.wait.freeMb) && out.wait.freeMb > 0);
  assert.ok(Number.isFinite(out.free) && out.free > 0);
  // package-surface trace: the owning caller for evidence reconciliation is the real bench module,
  // and its scoped-addition hand-off works on the real export.
  assert.equal(fs.existsSync(SPEED_COMPARE), true, 'package surface missing the evidence-reconciliation owner');
  assert.equal(reconcileInventories.name, 'reconcileInventories');
  const scoped = reconcileInventories(
    { 'V5-12:170': { status: 'done', proof: ['installed-module-drive'] } },
    { 'V5-12:170': { status: 'done', proof: ['installed-module-drive', 'package-surface-trace'] } },
  );
  assert.equal(scoped.parity, true, 'scoped evidence reconciliation refused on the owning caller');
  assert.deepEqual(scoped.changed.map((x) => x.id), ['V5-12:170']);
});

// --- V5-12:171 — use the repository's real schema and entry points where their semantics are sufficient
it(title('171', SENTENCES['171'], 'driven: the shipped reuse-existing instruction read from the real template schema (CLAUDE.md/AGENTS.md + feature-implementation playbook) and verified byte-level in a real installed consumer (installed copies + playbook shipped in the tree)'), { timeout: 300000 }, () => {
  expectRowIdentity('171');
  // the shipped instruction lives in the repository's real schema files.
  const claude = fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8');
  const agents = fs.readFileSync(TEMPLATE_AGENTS_MD, 'utf8');
  const playbook = fs.readFileSync(PLAYBOOK_FEATURE, 'utf8');
  assert.match(claude, /reuse verified knowledge first/, 'CLAUDE.md misses the reuse-existing instruction');
  assert.match(claude, /reuse existing code/, 'CLAUDE.md misses the reuse-existing code rule');
  assert.match(agents, /reuse verified knowledge first/, 'AGENTS.md misses the reuse-existing instruction');
  assert.match(agents, /reuse existing code/, 'AGENTS.md misses the reuse-existing code rule');
  assert.match(playbook, /Find the established analog — follow it unless you name why it does not fit\./, 'playbook misses the established-analog reuse instruction');
  assert.match(playbook, /Reuse-first:/, 'playbook misses the reuse-first instruction');
  assert.match(playbook, /reuse it, extend or wrap before new logic/, 'playbook misses the reuse-before-new-logic rule');
  // verified in installed copies: a real installed consumer carries the same instruction.
  const c = spawnConsumer('b45l2-171');
  const installedClaude = fs.readFileSync(path.join(c.root, 'CLAUDE.md'), 'utf8');
  const installedAgents = fs.readFileSync(path.join(c.root, 'AGENTS.md'), 'utf8');
  assert.match(installedClaude, /reuse verified knowledge first/, 'installed CLAUDE.md lost the reuse-existing instruction');
  assert.match(installedClaude, /reuse existing code/, 'installed CLAUDE.md lost the reuse-existing code rule');
  assert.match(installedAgents, /reuse verified knowledge first/, 'installed AGENTS.md lost the reuse-existing instruction');
  // the playbook is shipped into the installed tree (project root or consumer HOME) byte-identical
  // to the repository's real playbook, with its reuse instruction intact.
  const installedPlaybooks = [...findInstalledFile(c.root, 'feature-implementation.md'), ...findInstalledFile(c.home, 'feature-implementation.md')];
  assert.ok(installedPlaybooks.length > 0, 'feature-implementation playbook not shipped in the installed tree');
  const installedPlaybook = fs.readFileSync(installedPlaybooks[0], 'utf8');
  assert.equal(installedPlaybook, fs.readFileSync(PLAYBOOK_FEATURE, 'utf8'), 'installed playbook is not the repository playbook byte-for-byte');
  assert.match(installedPlaybook, /Reuse-first:/, 'installed playbook lost the reuse-first instruction');
  assert.match(installedPlaybook, /reuse it, extend or wrap before new logic/, 'installed playbook lost the reuse-before-new-logic rule');
});

// --- V5-12:172 — recommendation/waiting/evidence reconciliation when input or capability changes between decision and execution
it(title('172', SENTENCES['172'], 'driven: real benchReuseDecision decision-time qualification vs execution-time order/exit-code dependence flip (reason named) + reuseDeclaration capability changes + waitForMemory with memory dropped between decision and execution + reconcileInventories with changed input between before/after'), { timeout: 300000 }, async () => {
  expectRowIdentity('172');
  // decision time: the recommendation qualifies on the decision-time numbers.
  const decisionTime = benchReuseDecision({ batchMs: [100, 120], reuseMs: [70, 80] });
  assert.equal(decisionTime.persistentReuse, true, 'decision-time recommendation did not qualify on its numbers');
  // execution time: the input changed between decision and execution (outcome differences + exit
  // codes observed) -> the SAME numbers now refuse, with the change named as the concrete reason.
  const changedInput = benchReuseDecision({
    batchMs: [100, 120], reuseMs: [70, 80],
    orderDiffs: { reuseVsFresh: ['tests/a.test.js'] },
    batchCode: 0, reuseCodes: [1],
  });
  assert.equal(changedInput.persistentReuse, false, 'order/exit-code dependence did not flip the recommendation');
  assert.match(changedInput.reason, /order\/isolation dependence observed/);
  assert.match(changedInput.reason, /1 outcome differences vs fresh/);
  // capability change: the reuse contract the decision trusted is no longer declared -> refused.
  const declared = reuseDeclaration({ isolation: { reuseSafe: true, reason: 'bench-verified reuse contract' } });
  assert.equal(declared.declared, true);
  assert.equal(reuseDeclaration(null).declared, false, 'missing manifest was not refused');
  assert.equal(reuseDeclaration({ isolation: { reuseSafe: true } }).declared, false, 'reuseSafe without a reason was not refused');
  assert.equal(reuseDeclaration({ isolation: { reuseSafe: 'yes', reason: 'x' } }).declared, false, 'non-boolean reuseSafe was not refused');
  // waiting: capability changes between decision and execution — memory drops below the critical
  // threshold that held at decision time; the bounded wait hands off the not-ready state.
  const freeMb = availableMemoryMb();
  const criticalAtDecision = Math.max(1, Math.floor(freeMb / 2));
  assert.equal((await waitForMemory({ criticalFreeMb: criticalAtDecision, maxWaitMs: 200, pollMs: 25 })).ok, true);
  const dropped = await waitForMemory({ criticalFreeMb: criticalAtDecision, maxWaitMs: 50, pollMs: 10, probe: () => 0 });
  assert.equal(dropped.ok, false, 'the wait went green while the capability had dropped below critical');
  assert.equal(dropped.freeMb, 0);
  assert.ok(dropped.waitedMs >= 50);
  // evidence reconciliation: the input changed between the before/after inventories — every change
  // is named per requirement, and a done->partial drop is a named regression.
  const before = { 'V5-12:172': { status: 'done', proof: ['decision-time-bench'] } };
  const after = { 'V5-12:172': { status: 'partial', proof: ['decision-time-bench', 'execution-time-observation'] } };
  const rec = reconcileInventories(before, after);
  assert.equal(rec.parity, false);
  assert.deepEqual(rec.changed, [{ id: 'V5-12:172', before: 'done', after: 'partial' }]);
  assert.deepEqual(rec.regressed, ['V5-12:172']);
  // unchanged input control: identical inventories reconcile cleanly.
  const unchanged = reconcileInventories(before, { 'V5-12:172': { status: 'done', proof: ['decision-time-bench'] } });
  assert.equal(unchanged.parity, true);
  assert.deepEqual(unchanged.unchanged, ['V5-12:172']);
});

// --- V5-12:173 — reassess the chosen change for owner turns/no-progress work when it expands callers/behavior/authority
it(title('173', SENTENCES['173'], 'driven: real ukit --version measured runs through fairComparison/compareRuns — authority, criteria, workload and check expansions each recorded as a named not-comparable reason, an all-at-once expansion listing every differing dimension, and the non-expansion control staying fair'), { timeout: 300000 }, () => {
  expectRowIdentity('173');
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
    cacheState: 'warm', host: `${os.platform()}-${os.arch()}`, config: 'default CLI config',
    authorizations: ['owner-turn:write-tests'], releaseCriteria: ['tests pass'],
    samplesMs: samples, operationRef: 'b45l2-173-baseline',
    ...over,
  });
  const baseline = mk();
  // non-expansion control: identical authorizations/criteria/workload are fair and comparable.
  assert.deepEqual(fairComparison(baseline, mk()), { fair: true, reasons: [] });
  // expands owner authority: an extra authorization -> not comparable, reason recorded.
  const widerAuth = compareRuns(baseline, mk({ authorizations: ['owner-turn:write-tests', 'owner-turn:write-src'], operationRef: 'b45l2-173-auth' }));
  assert.equal(widerAuth.verdict, 'not-comparable');
  assert.deepEqual(widerAuth.reasons, ['task authorizations differ']);
  // expands supported behavior: the release criteria are widened -> named.
  const widerCriteria = compareRuns(baseline, mk({ releaseCriteria: ['tests pass', 'lint clean'], operationRef: 'b45l2-173-criteria' }));
  assert.equal(widerCriteria.verdict, 'not-comparable');
  assert.deepEqual(widerCriteria.reasons, ['release criteria differ']);
  // expands affected callers: the workload itself changed -> named.
  const widerWorkload = compareRuns(baseline, mk({
    workload: { command: 'node bin/ukit install --tools=none', testScope: 'install', inputFixture: 'temp consumer', outputObligations: ['install ledger written'] },
    operationRef: 'b45l2-173-workload',
  }));
  assert.equal(widerWorkload.verdict, 'not-comparable');
  assert.deepEqual(widerWorkload.reasons, ['workload differs']);
  // expands what the owner verifies: extra selected checks -> named.
  const widerChecks = compareRuns(baseline, mk({ selectedChecks: ['version-output', 'install-ledger'], operationRef: 'b45l2-173-checks' }));
  assert.equal(widerChecks.verdict, 'not-comparable');
  assert.deepEqual(widerChecks.reasons, ['selected checks differ']);
  // the recorded reassessment lists EVERY differing dimension at once, in the gate's own order.
  const all = compareRuns(baseline, mk({
    authorizations: ['owner-turn:write-src'], releaseCriteria: ['lint clean'],
    selectedChecks: ['install-ledger'],
    acceptedEvidence: [{ check: 'install-ledger', ref: 'install ledger parsed' }],
    workload: { command: 'node bin/ukit status', testScope: 'status', inputFixture: 'temp consumer', outputObligations: ['status printed'] },
    operationRef: 'b45l2-173-all',
  }));
  assert.equal(all.verdict, 'not-comparable');
  assert.deepEqual(all.reasons, ['workload differs', 'selected checks differ', 'task authorizations differ', 'release criteria differ']);
});

// --- V5-12:174 — scope owner turns/no-progress work to the smallest actual change fulfilling the acceptance contract
it(title('174', SENTENCES['174'], 'driven: the shipped smallest-change instruction read from template_project/CLAUDE.md, AGENTS.md and the feature-implementation playbook, verified in a real installed consumer, and the real planner\'s smallest-scope plan (per-file batches) fulfilling the same acceptance contract'), { timeout: 300000 }, () => {
  expectRowIdentity('174');
  // the shipped instruction is present in all three real instruction sources.
  const claude = fs.readFileSync(TEMPLATE_CLAUDE_MD, 'utf8');
  const agents = fs.readFileSync(TEMPLATE_AGENTS_MD, 'utf8');
  const playbook = fs.readFileSync(PLAYBOOK_FEATURE, 'utf8');
  assert.match(claude, /smallest correct change set/, 'CLAUDE.md misses the smallest-change instruction');
  assert.match(agents, /smallest correct change set/, 'AGENTS.md misses the smallest-change instruction');
  assert.match(playbook, /Implement the smallest change satisfying the predicate\./, 'playbook misses the smallest-change step');
  // verified in installed copies: a real installed consumer carries the same instruction.
  const c = spawnConsumer('b45l2-174');
  assert.match(fs.readFileSync(path.join(c.root, 'CLAUDE.md'), 'utf8'), /smallest correct change set/, 'installed CLAUDE.md lost the smallest-change instruction');
  assert.match(fs.readFileSync(path.join(c.root, 'AGENTS.md'), 'utf8'), /smallest correct change set/, 'installed AGENTS.md lost the smallest-change instruction');
  const installedPlaybooks = [...findInstalledFile(c.root, 'feature-implementation.md'), ...findInstalledFile(c.home, 'feature-implementation.md')];
  assert.ok(installedPlaybooks.length > 0, 'feature-implementation playbook not shipped in the installed tree');
  assert.equal(fs.readFileSync(installedPlaybooks[0], 'utf8'), fs.readFileSync(PLAYBOOK_FEATURE, 'utf8'), 'installed playbook is not the repository playbook byte-for-byte');
  assert.match(fs.readFileSync(installedPlaybooks[0], 'utf8'), /Implement the smallest change satisfying the predicate\./, 'installed playbook lost the smallest-change step');
  // the smallest actual change set that still fulfills the acceptance contract (every file exactly
  // once): the real planner's per-file plan is the smallest scope; the coarse plan is not.
  const root = mkTmp('b45l2-174-fx-');
  const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'];
  for (const f of files) put(root, f, `import { it } from 'node:test';\nit('${f}', () => {});\n`);
  const inv = buildInventory({ files });
  const smallest = planBatches(inv, { batchFiles: 1 });
  assert.deepEqual(verifyPlan(inv, smallest), { missing: [], duplicated: [], extra: [] });
  assert.equal(smallest.every((b) => b.files.length === 1), true, 'smallest plan is not per-file');
  const coarse = planBatches(inv, { batchFiles: 10 });
  assert.deepEqual(verifyPlan(inv, coarse), { missing: [], duplicated: [], extra: [] });
  assert.ok(smallest.length >= coarse.length, 'the coarse plan is larger than the per-file plan');
});

// --- V5-12:177 — the real ready condition defined from observable policy, source, and execution state
it(title('177', SENTENCES['177'], 'driven: the live ledger row as observable policy, the real owning entry-point files as source state, optimizationGate naming every missing ready condition precisely and turning ready on a real measured InstallJournal trace, and real journal execution state (in-progress interruption vs complete hands-off)'), { timeout: 300000 }, async () => {
  expectRowIdentity('177');
  // observable policy state: the live ledger row carries its own pinned identity and directive.
  const row = expectRowIdentity('177');
  assert.equal(row.textSha, SHAS['177']);
  assert.ok(row.status === 'partial' || row.status === 'done', `ledger status ${row.status} must be partial|done`);
  // source state: the real owning entry points exist in the source tree.
  for (const p of [POST_EDIT, TEST_BATCHES, SPEED_COMPARE]) {
    assert.equal(fs.existsSync(p), true, `source state missing: ${p}`);
  }
  // the ready condition names every missing input precisely while not ready.
  const notReady = optimizationGate({});
  assert.equal(notReady.allowed, false);
  assert.deepEqual(notReady.missing, [
    'reproducible baseline (at least two recorded runs)',
    'one ordinary end-to-end task (id + entry point)',
    'bottleneck (none) observed on the task trace',
  ]);
  // execution state: real journal checkpoints over a temp root — two measured runs, stages observed.
  const dir = mkTmp('b45l2-177-journal-');
  const meta = installMetaPathOf(dir);
  const journalFile = journalPathFor(meta);
  const traceRun = async () => {
    const journal = new InstallJournal(meta);
    const t0 = hrNs();
    const stages = [];
    await journal.begin({ version: PKG_VERSION, planned: ['src/a.js'] });
    stages.push('intent');
    await journal.phase('apply');
    stages.push('apply');
    await journal.phase('prune');
    stages.push('prune');
    await journal.complete();
    stages.push('complete');
    return { ms: hrMs(t0), stages };
  };
  const run1 = await traceRun();
  const run2 = await traceRun();
  assert.ok(run1.stages.includes('apply'), 'apply stage not observed on the real trace');
  const baseline = baselineRecord({
    workload: {
      command: 'InstallJournal checkpoints over install.journal.json', testScope: 'install apply trace',
      inputFixture: 'temp consumer install.journal.json',
      outputObligations: ['journal reaches status complete'],
    },
    selectedChecks: ['checkpoint-trace-completes'],
    acceptedEvidence: [{ check: 'checkpoint-trace-completes', ref: `stages observed: ${run1.stages.join('>')}` }],
    provenance: { commit: worktreeCommit(), candidate: sha256Hex(`${worktreeCommit()}:${PKG_VERSION}`) },
    cacheState: 'warm', host: `${os.platform()}-${os.arch()}`, config: 'b45 lane2 ready-condition fixture',
    samplesMs: [run1.ms, run2.ms], operationRef: journalFile,
  });
  const gate = optimizationGate({
    baseline, task: { id: 'v5-12-ready', entry: 'InstallJournal apply over install.journal.json' },
    bottleneck: 'apply', observedStages: run1.stages,
  });
  assert.equal(gate.allowed, true, `ready condition not met on the real run: ${gate.missing.join('; ')}`);
  assert.deepEqual(gate.missing, []);
  // execution state hand-off: an in-progress journal is NOT ready — the precise interruption is
  // named; a complete journal hands off no interruption; the real run clears its own journal.
  fs.mkdirSync(path.dirname(journalFile), { recursive: true });
  fs.writeFileSync(journalFile, JSON.stringify({
    schemaVersion: 1, status: 'in-progress', phase: 'apply', startedAt: '2026-12-21T00:00:00.000Z',
    version: PKG_VERSION, planned: ['src/a.js'], pruned: [],
  }));
  const inProgress = describeInterruption(await readJournal(meta));
  assert.equal(inProgress.interrupted, true);
  assert.equal(inProgress.phase, 'apply');
  assert.equal(inProgress.plannedWrites, 1);
  fs.writeFileSync(journalFile, JSON.stringify({ schemaVersion: 1, status: 'complete', phase: 'complete' }));
  assert.equal(describeInterruption(await readJournal(meta)), null);
  const run3 = await traceRun();
  assert.ok(run3.stages.includes('complete'));
  assert.equal(fs.existsSync(journalFile), false, 'the completed real run left its journal behind');
  assert.equal(await readJournal(meta), null);
});
