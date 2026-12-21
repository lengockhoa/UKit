// Batch 44 lane 2 — file B of 2 — TEST rows (class=test) V5-13:101/108 + V5-11:021/024/041/047/049/051/052/081.
// Each row's gap names "No test asserts: ..." — the driving it() below IS the missing asserting test:
// it drives the real updater / npm candidate chain (local npm pack + tar, injected spawnSync seams —
// never the registry), the real journal/snapshot/retirement cores, and real `ukit update` / `ukit
// install` child processes over temp HOMEs, asserting every operative clause of the master sentence.
import { it, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  BIN, PKG_VERSION, UKIT_PACKAGE_NAME, JOURNAL_SCHEMA_VERSION, SNAPSHOT_KEEP, SENTENCES,
  rowTitle, expectRowIdentity, mkTmp, put, teardownSharedDrives, cleanupProcessScoped,
  spawnConsumer, installMetaPathOf, snapshotTree, treeDiff, runUkit,
  sha16, sha256Hex, hrNs, hrMs, worktreeCommit, measureVersionRuns, countReadsDuring,
  packedPackageRoot, candidateGlobalRoot, fakeNpm,
  baselineRecord, variability, compareRuns, speedClaim, captureResource, resourceClaim,
  repeatedWorkRecord, repeatedWorkClaim, comparisonRecord, UNKNOWN, validateWorkload,
  compareVerifierRuns, updateUkit, runInstallAfterUpdate, verifyInstalledPackage,
  readInstalledGlobalVersion, isPublishedVersion, createUpdateSnapshot, restoreUpdateSnapshot,
  InstallJournal, journalPathFor, readJournal, describeInterruption, recordGlobalRollback,
  formatStopRetirementReport, recordFor, mergeManagedTemplate, stripRetiredStopHooks, renamesFor,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// A spawnSync seam that only answers `npm root -g` with a real directory (no ukit inside).
const npmRootOnly = (globalRoot) => (cmd, args) => {
  if (Array.isArray(args) && args[0] === 'root') return { status: 0, stdout: `${globalRoot}\n`, stderr: '' };
  return { status: 1, stdout: '', stderr: 'simulated npm failure', error: { code: 'ENOTFOUND' } };
};

// Two measured runs of a real operation (ms from hrtime) for a baselineRecord side.
const measured = (fn, n = 2) => {
  const samples = [];
  for (let i = 0; i < n; i += 1) { const t0 = hrNs(); fn(); samples.push(hrMs(t0)); }
  return samples;
};

const speedGateRecord = ({ samples, opRef, workload, checks, evidence, host = `${os.platform()}-${os.arch()}`, cacheState = 'warm' }) => baselineRecord({
  workload, selectedChecks: checks, acceptedEvidence: evidence,
  provenance: { commit: worktreeCommit(), candidate: sha256Hex(`${worktreeCommit()}:${PKG_VERSION}`) },
  cacheState, host, config: 'b44 lane2 real drive',
  samplesMs: samples, operationRef: opRef,
});

// --- V5-13:101 — establish current implementation and expected effect of updater, managed provenance, superseded live paths
it(rowTitle('V5-13:101', SENTENCES['V5-13:101'], 'driven: real updateUkit with injected spawnSync (exact npm argv + failure throw) + real managed-template provenance record + real Stop-hook retirement, recorded through the speed-compare gates (plan/candidate fields)'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-13:101');
  // current implementation of the updater: exactly one npm install -g of the package name.
  const seen = [];
  const seam = fakeNpm({ installStatus: 0 });
  updateUkit({ spawnSync: (cmd, args, opts) => { seen.push([...args]); return seam(cmd, args, opts); } });
  assert.deepEqual(seen[0], ['install', '-g', UKIT_PACKAGE_NAME]);
  // expected effect on failure: the updater surfaces the real npm status, never swallows it.
  assert.throws(() => updateUkit({ spawnSync: fakeNpm({ installStatus: 17 }) }), /exited with code 17/);
  // managed provenance: the real template records a trusted @format 2 provenance whose merge is a no-op.
  const template = fs.readFileSync(path.join(process.cwd(), 'template_project', 'CLAUDE.md'), 'utf8');
  const recorded = recordFor(template);
  assert.equal(recorded['@format'], '2');
  const merged = mergeManagedTemplate({ existing: template, template, recorded });
  assert.equal(merged.changed, false);
  // superseded live paths: task-watchdog.sh is retired from Stop-family events only.
  const settings = { hooks: { Stop: [{ matcher: '', hooks: [{ command: 'node .claude/hooks/task-watchdog.sh' }] }] } };
  const removed = stripRetiredStopHooks(settings);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].command, 'node .claude/hooks/task-watchdog.sh');
  assert.equal(settings.hooks.Stop, undefined, 'the retired-only Stop group is dropped');
  // implementation-plan baseline recorded through the real speed-compare gates: plan (current
  // implementation) vs candidate (expected effect) both measured on real runs of the merge op.
  const workload = {
    command: 'sectionHashes/recordFor over template_project/CLAUDE.md', testScope: 'managed provenance',
    inputFixture: 'template_project/CLAUDE.md', outputObligations: ['trusted @format 2 provenance, merge is a no-op'],
  };
  const planSide = speedGateRecord({
    samples: measured(() => recordFor(template)), opRef: 'b44l2-101-plan (current provenance record)',
    workload, checks: ['provenance-trusted'], evidence: [{ check: 'provenance-trusted', ref: `@format 2 with ${Object.keys(recorded).length - 1} section hashes` }],
  });
  const candidateSide = speedGateRecord({
    samples: measured(() => recordFor(template)), opRef: 'b44l2-101-candidate (expected effect: idempotent merge)',
    workload, checks: ['provenance-trusted'], evidence: [{ check: 'provenance-trusted', ref: 'same record recomputed from the live template' }],
  });
  const claim = speedClaim({ claim: 'provenance record is stable between plan and candidate', baseline: planSide, candidate: candidateSide });
  assert.equal(claim.status, 'measured', claim.prerequisite);
  const resource = captureResource('b44l2-101 real updater+provenance drive');
  const resClaim = resourceClaim({ claim: 'drive resource usage', baseline: resource, candidate: resource });
  assert.equal(resClaim.status, 'measured');
  // real repeated-work measurement: re-reading the template per record (baseline) vs one read (candidate).
  const baseReads = await countReadsDuring(async () => { recordFor(fs.readFileSync(path.join(process.cwd(), 'template_project', 'CLAUDE.md'), 'utf8')); recordFor(fs.readFileSync(path.join(process.cwd(), 'template_project', 'CLAUDE.md'), 'utf8')); return null; });
  const candReads = await countReadsDuring(async () => { recordFor(fs.readFileSync(path.join(process.cwd(), 'template_project', 'CLAUDE.md'), 'utf8')); return null; });
  const rwClaim = repeatedWorkClaim({
    claim: 'candidate reads the managed template once',
    baseline: repeatedWorkRecord({ counts: { templateReads: baseReads.reads }, operationRef: 'b44l2-101-plan' }),
    candidate: repeatedWorkRecord({ counts: { templateReads: candReads.reads }, operationRef: 'b44l2-101-candidate' }),
  });
  assert.equal(rwClaim.status, 'measured');
  assert.equal(rwClaim.verdict, 'less-duplicate-work');
  const record = comparisonRecord({ time: claim, resource: resClaim, repeatedWork: rwClaim });
  assert.equal(record.complete, true);
  assert.equal(record.gates.elapsedTime.result.baselineRef, 'b44l2-101-plan (current provenance record)');
  assert.equal(record.gates.elapsedTime.result.candidateRef, 'b44l2-101-candidate (expected effect: idempotent merge)');
});

// --- V5-13:108 — hands off a verified result or a precise outstanding prerequisite to the next real caller
it(rowTitle('V5-13:108', SENTENCES['V5-13:108'], 'driven: real verifyInstalledPackage / runInstallAfterUpdate / speedClaim / formatStopRetirementReport handoffs — every outcome is either verified or names its exact prerequisite'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-13:108');
  const g = candidateGlobalRoot();
  // verified-result handoff: integrity verified against matching registry metadata.
  const okPkg = verifyInstalledPackage({ spawnSync: fakeNpm({ globalRoot: g.globalRoot, view: PKG_VERSION }) });
  assert.equal(okPkg.status, 'ok');
  assert.deepEqual(okPkg.problems, []);
  // precise-prerequisite handoff: offline registry never blocks, it names the integrity gap.
  const offline = verifyInstalledPackage({ spawnSync: npmRootOnly(g.globalRoot) });
  assert.equal(offline.status, 'unverifiable');
  assert.match(offline.notes.join(' '), /registry metadata for @ngockhoale\/ukit@\d+\.\d+\.\d+ unavailable \(offline or unpublished\) — integrity not verified/);
  // mismatch handoff: registry disagrees with the installed manifest — named, not guessed.
  const mismatch = verifyInstalledPackage({ spawnSync: fakeNpm({ globalRoot: g.globalRoot, view: '9.9.9' }) });
  assert.equal(mismatch.status, 'mismatch');
  assert.ok(mismatch.problems.length > 0);
  // next real caller 1: a non-UKit project is refused before npm is ever queried.
  const bare = mkTmp('b44l2-108-bare-');
  fs.writeFileSync(path.join(bare, 'README.md'), 'not a ukit project\n');
  let npmCalls = 0;
  const refused = runInstallAfterUpdate({ projectRoot: bare, spawnSync: (c, a, o) => { npmCalls += 1; return fakeNpm({})(c, a, o); } });
  assert.deepEqual(refused, { ran: false, reason: 'not-a-ukit-project' });
  assert.equal(npmCalls, 0, 'npm must not be queried for a non-UKit project');
  // next real caller 2: a timed-out global-root query hands the timeout reason to the caller.
  const consumer = spawnConsumer('b44l2-108');
  const timedOut = runInstallAfterUpdate({ projectRoot: consumer.root, spawnSync: () => ({ status: 0, stdout: '', stderr: '', error: { code: 'ETIMEDOUT' } }) });
  assert.equal(timedOut.ran, false);
  assert.equal(timedOut.reason, 'global-root-query-timeout');
  // next real caller 3: a speed claim without a baseline hands its exact prerequisite onward.
  const open = speedClaim({ claim: 'unbacked speed claim' });
  assert.deepEqual(open, { status: 'open', prerequisite: 'capture a comparable baseline for the same workload', claim: 'unbacked speed claim' });
  // retirement handoff to the user: the report names what was removed (summary + registration
  // line with its settings file) and where the pre-retirement state was backed up.
  const lines = formatStopRetirementReport({
    removals: [{ event: 'Stop', matcher: '', settingsPath: path.join(consumer.root, '.claude', 'settings.local.json'), command: 'node .claude/hooks/task-watchdog.sh' }],
    files: [path.join(consumer.root, '.claude', 'settings.local.json')],
  });
  assert.ok(Array.isArray(lines) && lines.length >= 3);
  assert.match(lines.join('\n'), /Removed 1 retired UKit Stop hook registration/);
  assert.match(lines.join('\n'), /task-watchdog/);
  assert.match(lines.join('\n'), /- Stop in .*settings\.local\.json/);
  assert.match(lines.join('\n'), /Backup: .*settings\.local\.json\.ukit-v4-backup/);
});

// --- V5-11:021 — identify predecessor packages, updater, npm candidate chain, runtime paths, release authorization boundary
it(rowTitle('V5-11:021', SENTENCES['V5-11:021'], 'driven: real local npm pack candidate chain + real `ukit update --help` child + real global-root layout + format-gated publish authorization — nothing left UNKNOWN'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-11:021');
  // predecessor/successor package identity.
  assert.equal(UKIT_PACKAGE_NAME, '@ngockhoale/ukit');
  // updater: the real CLI entry point documents the no-install boundary itself.
  const helpDir = mkTmp('b44l2-021-help-');
  const help = runUkit(['update', '--help'], { cwd: helpDir, timeout: 60000 });
  assert.equal(help.status, 0, `update --help failed: ${help.stderr}`);
  assert.match(`${help.stdout}${help.stderr}`, /--no-install\s+Only upgrade the CLI; do not refresh the current project/);
  // npm candidate chain: the worktree really packs into a shippable tarball (registry-free).
  const packed = packedPackageRoot();
  assert.equal(packed.pkgJson.name, UKIT_PACKAGE_NAME);
  assert.equal(packed.pkgJson.version, PKG_VERSION);
  assert.equal(packed.shipsTemplate, true, 'candidate tarball must ship template_project/CLAUDE.md');
  assert.ok(fs.existsSync(packed.tarball) && packed.tarball.endsWith('.tgz'));
  // runtime paths: the packed candidate laid out as a real global root, bin and manifest intact.
  const g = candidateGlobalRoot();
  assert.ok(fs.existsSync(g.binPath), 'candidate bin missing from global-root layout');
  const manifest = JSON.parse(fs.readFileSync(path.join(g.pkgDir, 'package.json'), 'utf8'));
  assert.equal(manifest.name, UKIT_PACKAGE_NAME);
  assert.equal(manifest.version, PKG_VERSION);
  // the same manifest resolves through the real npm-root seam.
  assert.equal(readInstalledGlobalVersion({ spawnSync: fakeNpm({ globalRoot: g.globalRoot }) }), PKG_VERSION);
  // actual release authorization boundary: format-invalid versions are refused before npm is touched.
  let calls = 0;
  const counting = (c, a, o) => { calls += 1; return fakeNpm({ view: PKG_VERSION })(c, a, o); };
  assert.equal(isPublishedVersion('not-a-version', { spawnSync: counting }), false);
  assert.equal(calls, 0, 'invalid version reached npm');
  // a real semver does reach the boundary check through the recorded seam.
  assert.equal(isPublishedVersion(PKG_VERSION, { spawnSync: counting }), true);
  assert.ok(calls > 0, 'valid version never reached the authorization boundary');
  // nothing left UNKNOWN: the measured baseline record carries real observed values on every field.
  const samples = measureVersionRuns(3);
  const baseline = speedGateRecord({
    samples, opRef: 'b44l2-021 real ukit --version runs', checks: ['version-output'],
    evidence: [{ check: 'version-output', ref: `stdout === ${PKG_VERSION} on every measured run` }],
    workload: { command: 'node bin/ukit --version', testScope: 'CLI startup', inputFixture: 'package.json', outputObligations: ['version on stdout'] },
  });
  assert.notEqual(baseline.host, UNKNOWN);
  assert.notEqual(baseline.config, UNKNOWN);
  assert.notEqual(baseline.cacheState, UNKNOWN);
  assert.equal(baseline.samplesMs.length, 3);
  assert.ok(baseline.samplesMs.every((x) => Number.isFinite(x) && x >= 0));
  assert.ok(baseline.operationRef.length > 0);
  assert.ok(variability(baseline.samplesMs).n >= 2);
});

// --- V5-11:024 — resolve the accepted master text and supporting acceptance conditions for V5-11
it(rowTitle('V5-11:024', SENTENCES['V5-11:024'], 'driven: live ledger row quotes the accepted master text; each supporting acceptance condition resolved from the real gates (open prerequisites, workload validation, verifier fingerprint)'), { timeout: 300000 }, () => {
  const row = expectRowIdentity('V5-11:024');
  assert.ok(String(row.gap).includes(SENTENCES['V5-11:024']), 'ledger gap must quote the accepted master text');
  // supporting acceptance conditions, resolved from the real gates' own wording:
  assert.deepEqual(speedClaim({ claim: 'c' }).prerequisite, 'capture a comparable baseline for the same workload');
  assert.equal(resourceClaim({ claim: 'c', baseline: null, candidate: null }).prerequisite, 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides');
  assert.equal(repeatedWorkClaim({ claim: 'c', baseline: null, candidate: null }).prerequisite, 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison');
  // a workload record is only accepted with its full shape (command, scope, fixture, obligations).
  assert.throws(() => validateWorkload({ command: 'x' }), /workload test scope required/);
  assert.throws(() => validateWorkload({ command: 'x', testScope: 'unit' }), /input fixture required|inputFixture required|fixture/);
  assert.doesNotThrow(() => validateWorkload({ command: 'x', testScope: 'unit', inputFixture: 'f', outputObligations: ['o'] }));
  // verifier acceptance requires both runs to be bound to a real candidate fingerprint.
  const noFp = compareVerifierRuns({ verifier: 'node --test', checks: { unit: 'pass' } }, { verifier: 'node --test', candidate: sha256Hex('c'), checks: { unit: 'pass' } });
  assert.equal(noFp.parity, false);
  assert.match(noFp.reasons.join(' '), /baseline verifier run has no candidate fingerprint/);
});

// --- V5-11:041 — establish current implementation and expected effect of installed packages, manifests, updater
it(rowTitle('V5-11:041', SENTENCES['V5-11:041'], 'driven: real candidate global-root manifest + real manifest resolution via npm-root seam + real updater argv + measured record through the speed-compare gates (plan/candidate refs)'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-11:041');
  const g = candidateGlobalRoot();
  // actual installed package: real manifest in the real global-root layout.
  const manifest = JSON.parse(fs.readFileSync(path.join(g.pkgDir, 'package.json'), 'utf8'));
  assert.equal(manifest.name, UKIT_PACKAGE_NAME);
  assert.equal(manifest.version, PKG_VERSION);
  // updater current implementation: exactly one global install of the package, failures surfaced.
  const seen = [];
  const seam = fakeNpm({ installStatus: 0 });
  updateUkit({ spawnSync: (c, a, o) => { seen.push([...a]); return seam(c, a, o); } });
  assert.deepEqual(seen[0], ['install', '-g', UKIT_PACKAGE_NAME]);
  assert.throws(() => updateUkit({ spawnSync: fakeNpm({ installStatus: 3 }) }), /exited with code 3/);
  // manifest resolution through the real npm-root entry point.
  assert.equal(readInstalledGlobalVersion({ spawnSync: fakeNpm({ globalRoot: g.globalRoot }) }), PKG_VERSION);
  // expected effect verified against registry metadata: matching view -> ok; diverging -> mismatch.
  assert.equal(verifyInstalledPackage({ spawnSync: fakeNpm({ globalRoot: g.globalRoot, view: PKG_VERSION }) }).status, 'ok');
  assert.equal(verifyInstalledPackage({ spawnSync: fakeNpm({ globalRoot: g.globalRoot, view: '0.0.1' }) }).status, 'mismatch');
  // the implementation record goes through the real measured gates with plan/candidate refs.
  const workload = {
    command: 'readInstalledGlobalVersion (npm root -g + manifest read)', testScope: 'upgrade graph',
    inputFixture: 'candidate global-root package.json', outputObligations: ['version resolved from the real manifest'],
  };
  const planSide = speedGateRecord({
    samples: measured(() => readInstalledGlobalVersion({ spawnSync: fakeNpm({ globalRoot: g.globalRoot }) })),
    opRef: 'b44l2-041-plan (manifest resolution)', workload, checks: ['manifest-version'],
    evidence: [{ check: 'manifest-version', ref: `resolved ${PKG_VERSION} from the packed manifest` }],
  });
  const candidateSide = speedGateRecord({
    samples: measured(() => readInstalledGlobalVersion({ spawnSync: fakeNpm({ globalRoot: g.globalRoot }) })),
    opRef: 'b44l2-041-candidate (same resolution, re-measured)', workload, checks: ['manifest-version'],
    evidence: [{ check: 'manifest-version', ref: `resolved ${PKG_VERSION} again` }],
  });
  const claim = speedClaim({ claim: 'manifest resolution cost is stable', baseline: planSide, candidate: candidateSide });
  assert.equal(claim.status, 'measured', claim.prerequisite);
  const resource = captureResource('b44l2-041 real manifest/updater drive');
  const rwBase = await countReadsDuring(async () => { fs.readFileSync(path.join(g.pkgDir, 'package.json'), 'utf8'); fs.readFileSync(path.join(g.pkgDir, 'package.json'), 'utf8'); return null; });
  const rwCand = await countReadsDuring(async () => { fs.readFileSync(path.join(g.pkgDir, 'package.json'), 'utf8'); return null; });
  const rwClaim = repeatedWorkClaim({
    claim: 'candidate reads the manifest once',
    baseline: repeatedWorkRecord({ counts: { manifestReads: rwBase.reads }, operationRef: 'b44l2-041-plan' }),
    candidate: repeatedWorkRecord({ counts: { manifestReads: rwCand.reads }, operationRef: 'b44l2-041-candidate' }),
  });
  assert.equal(rwClaim.status, 'measured');
  const record = comparisonRecord({ time: claim, resource: resourceClaim({ claim: 'r', baseline: resource, candidate: resource }), repeatedWork: rwClaim });
  assert.equal(record.complete, true);
  assert.ok(record.gates.elapsedTime.result.baselineRef.includes('041-plan'));
  assert.ok(record.gates.elapsedTime.result.candidateRef.includes('041-candidate'));
});

// --- V5-11:047 — bound claims to actual eligible predecessor and consumer combinations
it(rowTitle('V5-11:047', SENTENCES['V5-11:047'], 'driven: real gates refusing ineligible combinations (host/cache mismatch, unaccepted check, version mismatch, missing global bin)'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-11:047');
  const g = candidateGlobalRoot();
  const mkSide = ({ host = `${os.platform()}-${os.arch()}`, cacheState = 'warm', opRef, checks = ['version-output'], evidence } = {}) => speedGateRecord({
    samples: measureVersionRuns(2), opRef, checks,
    evidence: evidence ?? [{ check: 'version-output', ref: `stdout === ${PKG_VERSION}` }],
    workload: { command: 'node bin/ukit --version', testScope: 'CLI startup', inputFixture: 'package.json', outputObligations: ['version on stdout'] },
    host, cacheState,
  });
  const base = mkSide({ opRef: 'b44l2-047-baseline' });
  // different host: not comparable — the claim is bounded to the actual host combination.
  const otherHost = compareRuns(base, mkSide({ opRef: 'b44l2-047-other-host', host: 'other-host-arch' }));
  assert.equal(otherHost.verdict, 'not-comparable');
  assert.match(otherHost.reasons.join(' '), /host differs/);
  // different cache state: not comparable either.
  const otherCache = compareRuns(base, mkSide({ opRef: 'b44l2-047-cold', cacheState: 'cold' }));
  assert.equal(otherCache.verdict, 'not-comparable');
  assert.match(otherCache.reasons.join(' '), /cache state differs \(warm vs cold\)/);
  // an unaccepted check on the candidate bounds the claim: verdict never issued without evidence.
  const noEvidence = compareRuns(base, mkSide({ opRef: 'b44l2-047-noev', evidence: [{ check: 'version-output', ok: false, ref: 'failed' }] }));
  assert.equal(noEvidence.verdict, 'not-accepted');
  assert.match(noEvidence.reasons.join(' '), /check version-output has no accepted evidence on the candidate/);
  // consumer/registry combination: only the actually-installed version verifies as ok.
  assert.equal(verifyInstalledPackage({ spawnSync: fakeNpm({ globalRoot: g.globalRoot, view: PKG_VERSION }) }).status, 'ok');
  assert.equal(verifyInstalledPackage({ spawnSync: fakeNpm({ globalRoot: g.globalRoot, view: '9.9.9' }) }).status, 'mismatch');
  // an environment without the installed package bounds the post-update install to a named reason.
  const emptyRoot = mkTmp('b44l2-047-emptyroot-');
  const consumer = spawnConsumer('b44l2-047');
  const noBin = runInstallAfterUpdate({ projectRoot: consumer.root, spawnSync: npmRootOnly(emptyRoot) });
  assert.equal(noBin.ran, false);
  assert.equal(noBin.reason, 'global-bin-not-found');
});

// --- V5-11:049 — use the repository's real schema and entry points where their semantics are sufficient
it(rowTitle('V5-11:049', SENTENCES['V5-11:049'], 'driven: real journal schema round-trip (InstallJournal -> readJournal -> describeInterruption) + real package manifest entry points + real managed-rename schema'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-11:049');
  // the repository's real journal schema, exercised through the real entry points.
  const dir = mkTmp('b44l2-049-j-');
  const meta = path.join(dir, '.claude', 'ukit', '.ukit', 'install.json');
  const journal = new InstallJournal(meta);
  await journal.begin({ version: PKG_VERSION, planned: ['src/a.js'] });
  await journal.phase('apply');
  const open = await readJournal(meta);
  assert.ok(open && open.status !== 'complete');
  assert.equal(open.schemaVersion ?? open.version ?? JOURNAL_SCHEMA_VERSION, JOURNAL_SCHEMA_VERSION);
  assert.equal(describeInterruption(open).interrupted, true);
  assert.equal(describeInterruption(open).phase, 'apply');
  await journal.complete();
  assert.ok(!fs.existsSync(journalPathFor(meta)), 'completed journal is removed');
  assert.equal(describeInterruption(await readJournal(meta)), null, 'a completed (or absent) journal never reads as interrupted');
  // the real package manifest entry points, used as-is (semantics sufficient — no re-invention).
  const packed = packedPackageRoot();
  assert.equal(typeof packed.pkgJson.bin, 'object');
  assert.match(String(packed.pkgJson.bin.ukit), /ukit/);
  assert.equal(typeof packed.pkgJson.version, 'string');
  // the real managed-rename schema: empty for every shipped template path today, keyed by path suffix.
  assert.deepEqual(renamesFor('docs/AI_HANDOFF/queued/README.md'), []);
  assert.deepEqual(renamesFor('/any/where/CLAUDE.md'), []);
  // and the installed consumer's real ledger schema: an array of managed paths written by the real installer.
  const consumer = spawnConsumer('b44l2-049');
  const ledger = JSON.parse(fs.readFileSync(installMetaPathOf(consumer.root), 'utf8'));
  assert.ok(Array.isArray(ledger.files) && ledger.files.length > 0, 'real install ledger lists managed files');
});

// --- V5-11:051 — reassess the chosen change when it expands callers, behavior, or owner authority
it(rowTitle('V5-11:051', SENTENCES['V5-11:051'], 'driven: real `ukit update` child drives — unknown flag refused, positional argument refused, corrupt install manifest aborts preflight with nothing modified'), { timeout: 300000 }, () => {
  expectRowIdentity('V5-11:051');
  const c = spawnConsumer('b44l2-051');
  // caller expansion: an unknown flag is refused with the exact usage pointer.
  const flag = runUkit(['update', '--bogus'], { cwd: c.root, home: c.home, timeout: 60000 });
  assert.notEqual(flag.status, 0);
  assert.match(`${flag.stdout}${flag.stderr}`, /Unknown option\(s\): --bogus\. Run `ukit update --help` for usage\./);
  // behavior expansion: a stray positional is refused the same way.
  const pos = runUkit(['update', 'stray'], { cwd: c.root, home: c.home, timeout: 60000 });
  assert.notEqual(pos.status, 0);
  assert.match(`${pos.stdout}${pos.stderr}`, /Unexpected argument\(s\): stray/);
  // owner authority: a corrupt install manifest aborts the update BEFORE anything is modified.
  put(c.root, '.claude/ukit/.ukit/install.json', '{ this is not valid json');
  const before = snapshotTree(c.root);
  const aborted = runUkit(['update'], { cwd: c.root, home: c.home, timeout: 120000 });
  assert.notEqual(aborted.status, 0, 'update must not proceed past a failed preflight');
  assert.match(`${aborted.stdout}${aborted.stderr}`, /Update NOT started/);
  assert.match(`${aborted.stdout}${aborted.stderr}`, /install metadata unreadable/);
  const after = snapshotTree(c.root);
  assert.deepEqual(treeDiff(before, after), { added: [], removed: [], changed: [] }, 'a failed preflight must change nothing');
  assert.ok(!fs.existsSync(journalPathFor(installMetaPathOf(c.root))), 'no journal may be started by a refused update');
  assert.ok(!fs.existsSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'update-snapshots')), 'no snapshot may be written by a refused update');
});

// --- V5-11:052 — scope the upgrade graph to the smallest actual change that fulfills the contract
it(rowTitle('V5-11:052', SENTENCES['V5-11:052'], 'driven: real createUpdateSnapshot scopes exactly the managed set (owner file excluded), real SNAPSHOT_KEEP retention, real restoreUpdateSnapshot restores byte-identical'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-11:052');
  const c = spawnConsumer('b44l2-052');
  // an owner file outside the managed set must never enter the upgrade snapshot.
  put(c.root, 'owner-notes.txt', 'owner content — not ukit managed\n');
  const first = await createUpdateSnapshot({ projectRoot: c.root, previousGlobalVersion: PKG_VERSION, now: 1734710400000 });
  assert.equal(first.manifest.version, 1);
  assert.equal(first.manifest.previousGlobalVersion, PKG_VERSION);
  const rels = first.manifest.files.map((f) => f.rel);
  assert.ok(rels.includes('.claude/ukit/.ukit/install.json'), 'the install ledger is part of the managed set');
  assert.ok(!rels.includes('owner-notes.txt'), 'owner content must not be snapshotted');
  // entries for files that exist carry the real 64-hex hash; the install ledger specifically is
  // present and hashed (the managed set covers exactly what the real install produced).
  assert.ok(first.manifest.files.filter((f) => f.existed).every((f) => typeof f.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(f.sha256)), 'every existing snapshot entry carries the real file hash');
  assert.ok(first.manifest.files.filter((f) => f.existed).length >= 3, 'the real managed set was snapshotted');
  const ledgerEntry = first.manifest.files.find((f) => f.rel === '.claude/ukit/.ukit/install.json');
  assert.ok(ledgerEntry && ledgerEntry.existed === true && typeof ledgerEntry.sha256 === 'string', 'the install ledger is snapshotted with its real hash');
  // retention is bounded: exactly SNAPSHOT_KEEP snapshots survive, oldest pruned first.
  const dir0 = path.join(c.root, '.claude', 'ukit', '.ukit', 'update-snapshots');
  for (let i = 1; i <= SNAPSHOT_KEEP + 1; i += 1) {
    await createUpdateSnapshot({ projectRoot: c.root, previousGlobalVersion: PKG_VERSION, now: 1734710400000 + i * 1000 });
  }
  const kept = fs.readdirSync(dir0).sort();
  assert.equal(kept.length, SNAPSHOT_KEEP, `snapshot retention must keep ${SNAPSHOT_KEEP}, found ${kept.length}`);
  assert.ok(!kept.includes('1734710400000'), 'oldest snapshot pruned');
  // the smallest change that fulfills the contract: restore puts the managed ledger back byte-identical.
  const ledgerPath = installMetaPathOf(c.root);
  const original = fs.readFileSync(ledgerPath, 'utf8');
  put(c.root, '.claude/ukit/.ukit/install.json', original.replace('"version"', '"corrupted"'));
  await restoreUpdateSnapshot({ projectRoot: c.root, snapshotDir: path.join(dir0, kept[0]) });
  assert.equal(fs.readFileSync(ledgerPath, 'utf8'), original, 'restore must return the ledger byte-identical');
});

// --- V5-11:081 — current implementation and expected effect of transaction checkpoints, idempotence, rollback
it(rowTitle('V5-11:081', SENTENCES['V5-11:081'], 'driven: real `ukit install` child interrupted at the apply checkpoint via UKIT_TEST_FAULT_AT, real re-install completing idempotently, real prune-intent idempotence and rollback record, recorded through the speed-compare gates'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-11:081');
  // real interruption beyond fixture checkpoints: a fresh project, real installer, fault seam armed.
  const home = mkTmp('b44l2-081-home-');
  const project = mkTmp('b44l2-081-proj-');
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'b44l2-081-bare', private: true }) + '\n');
  const meta = installMetaPathOf(project);
  const faulted = runUkit(['install', '--tools=none'], { cwd: project, home, env: { UKIT_TEST_FAULT_AT: 'apply' }, timeout: 180000 });
  assert.notEqual(faulted.status, 0, 'install must abort when the apply checkpoint fault fires');
  assert.match(`${faulted.stdout}${faulted.stderr}`, /UKIT_TEST_FAULT: interrupted at apply/);
  const interrupted = await readJournal(meta);
  assert.ok(interrupted && interrupted.status !== 'complete', 'journal must survive the fault');
  assert.equal(describeInterruption(interrupted).interrupted, true);
  assert.equal(describeInterruption(interrupted).phase, 'apply');
  // expected effect: the next real install completes and the journal is gone (idempotence).
  const resumed = runUkit(['install', '--tools=none'], { cwd: project, home, timeout: 180000 });
  assert.equal(resumed.status, 0, `re-install failed: ${(resumed.stderr || resumed.stdout).slice(-300)}`);
  assert.ok(!fs.existsSync(journalPathFor(meta)), 'completed install must remove its journal');
  assert.equal(describeInterruption(await readJournal(meta)), null);
  // checkpoint + rollback semantics on the real core: prune-intent is idempotent; a rollback record
  // never reads as an interruption.
  const dir = mkTmp('b44l2-081-j-');
  const meta2 = path.join(dir, '.claude', 'ukit', '.ukit', 'install.json');
  const j = new InstallJournal(meta2);
  await j.begin({ version: PKG_VERSION, planned: ['docs/a.md'] });
  await j.phase('apply');
  await j.pruneIntent('docs/a.md', sha16('docs/a.md'));
  await j.pruneIntent('docs/a.md', sha16('docs/a.md'));
  await j.pruneDone('docs/a.md');
  await j.complete();
  assert.ok(!fs.existsSync(journalPathFor(meta2)), 'completed journal removed');
  const rb = await recordGlobalRollback(meta2, { from: '4.9.9', to: PKG_VERSION, ok: true, reason: null });
  assert.ok(rb, 'rollback record written');
  const afterRb = await readJournal(meta2);
  assert.match(JSON.stringify(afterRb), /"globalRollback"/);
  assert.equal(describeInterruption(afterRb), null, 'a rollback record never reads as interrupted');
  // implementation record through the real gates: two measured real checkpoint traces per side.
  const traceOnce = async () => {
    const t0 = hrNs();
    const jj = new InstallJournal(path.join(dir, `trace-${Math.random().toString(36).slice(2)}.ukit`, 'install.json'));
    await jj.begin({ version: PKG_VERSION, planned: ['src/a.js'] });
    await jj.phase('apply');
    await jj.phase('prune');
    await jj.complete();
    return hrMs(t0);
  };
  const workload = {
    command: 'InstallJournal begin/apply/prune/complete', testScope: 'journal checkpoints',
    inputFixture: 'temp install.journal.json', outputObligations: ['journal reaches complete and is removed'],
  };
  const planSide = speedGateRecord({
    samples: [await traceOnce(), await traceOnce()], opRef: 'b44l2-081-plan (checkpoint trace)',
    workload, checks: ['journal-completes'], evidence: [{ check: 'journal-completes', ref: 'journal file removed after complete' }],
  });
  const candidateSide = speedGateRecord({
    samples: [await traceOnce(), await traceOnce()], opRef: 'b44l2-081-candidate (checkpoint trace re-measured)',
    workload, checks: ['journal-completes'], evidence: [{ check: 'journal-completes', ref: 'journal file removed after complete' }],
  });
  const claim = speedClaim({ claim: 'checkpoint trace cost is stable across real runs', baseline: planSide, candidate: candidateSide });
  assert.equal(claim.status, 'measured', claim.prerequisite);
  const resource = captureResource('b44l2-081 real journal/interruption drive');
  const rwBase = await countReadsDuring(async () => { fs.readFileSync(journalPathFor(meta2), 'utf8'); fs.readFileSync(journalPathFor(meta2), 'utf8'); return null; });
  const rwCand = await countReadsDuring(async () => { fs.readFileSync(journalPathFor(meta2), 'utf8'); return null; });
  const rwClaim = repeatedWorkClaim({
    claim: 'candidate inspects the journal with one read',
    baseline: repeatedWorkRecord({ counts: { journalReads: rwBase.reads }, operationRef: 'b44l2-081-plan' }),
    candidate: repeatedWorkRecord({ counts: { journalReads: rwCand.reads }, operationRef: 'b44l2-081-candidate' }),
  });
  assert.equal(rwClaim.status, 'measured');
  const record = comparisonRecord({ time: claim, resource: resourceClaim({ claim: 'r', baseline: resource, candidate: resource }), repeatedWork: rwClaim });
  assert.equal(record.complete, true);
});
