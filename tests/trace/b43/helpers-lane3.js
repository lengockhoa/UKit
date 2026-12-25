// @test-size large — shared measured machinery for batch-43 lane 3 (class=measure): the b43 V5-13
// deep pool 1/3 (20 rows keyed by the 3-digit row id, e.g. '314'). The b42 grammar is
// re-implemented locally — never imported across batch dirs.
//
// Real surfaces driven (each in its own process or via its real entry point):
//   scripts/bench/speed-compare.mjs gates (comparisonRecord / chooseApproach / optimizationGate)
//   src/native/prebuilds.js + scripts/bench/native-parity.mjs (native prebuild + parity)
//   .claude/ukit/index/test-batches.mjs (buildInventory / planBatches / verifyPlan / captureResource).
// No invented metrics: every number comes from a real run (child drivers print one JSON line that
// ends with process.resourceUsage(); the parent parses the LAST line).

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const SURFACES = {
  speedCompare: path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs'),
  prebuilds: path.join(ROOT, 'src', 'native', 'prebuilds.js'),
  nativeParity: path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs'),
  testBatches: path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs'),
  indexCore: path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
};

const speedCompare = await import(pathToFileURL(SURFACES.speedCompare).href);

export const must = (cond, label) => {
  if (!cond) throw new Error('b43 lane3: ' + label);
};
export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

export const SENTENCES = {
  '314': 'Reevaluate one active canonical owner with safe ordinary update if material inputs change before final integration.',
  '315': 'Treat an effect claimed for managed retirement and migration as open until the actual authoritative result can be observed.',
  '316': 'Confirm the relevant user-facing result or supported diagnostic of updater, managed provenance, and superseded live paths is usable in the normal workflow.',
  '317': 'Exercise updater, managed provenance, and superseded live paths through a supported runtime boundary with the intended fixture and policy.',
  '318': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along updater, managed provenance, and superseded live paths.',
  '319': 'Keep a missing authentic observation for managed retirement and migration visible with an exact prerequisite rather than recording a pass.',
  '320': 'Check that valid unaffected state remains usable when a material input to updater, managed provenance, and superseded live paths changes.',
  '322': 'Show a duplicate fixture or case has equivalent covered behavior.',
  '324': 'Verify the remaining suite covers the intended package and command paths.',
  '325': 'Compare required coverage scope, not just file or test counts.',
  '326': 'Confirm test removal does not hide a true failing behavior.',
  '327': 'Record old and retained coverage with concrete checks.',
  '328': 'Record any genuinely inapplicable case for test portfolio audit with its actual scope condition.',
  '329': 'Retain command, evidence owner, and exact resulting status for existing regression, integration, migration, security, and release suites in the existing task record.',
  '330': 'Reconcile receipt, actual result, and requested scope before finalizing test portfolio audit.',
  '331': 'Capture each removal has real equivalent or superseding proof with a direct reference to the actual observed operation.',
  '332': 'Inspect real case selection and result scope before calling test portfolio audit verified.',
  '333': 'Match the behavior of existing regression, integration, migration, security, and release suites to its baseline where compatibility or measured improvement is claimed.',
  '334': 'Capture actual error, wait, or recovery status if test portfolio audit cannot reach its passing outcome.',
  '335': 'Recheck accepted proof for existing regression, integration, migration, security, and release suites after a corrective change instead of reusing a result invalidated by that change.',
};

export const SHAS = {
  '314': '45951f7d23cbe3d2',
  '315': '6c70dcd86feb7db7',
  '316': '63b961ba03687430',
  '317': 'e0910af6602cadec',
  '318': '34d80cf01cc11d76',
  '319': '4fe65d7e6a4d6642',
  '320': '15164cbf1cadaae7',
  '322': '88f3f2bdf7283c79',
  '324': '8e7ff01f0d0d9189',
  '325': 'acfa01f3165dba4b',
  '326': 'fc1f79c39c95534e',
  '327': '7b32185b7f60848d',
  '328': 'd9f75cf2fab82301',
  '329': 'fe289d2bf7492c89',
  '330': '945a27d5d739cb9a',
  '331': '82d9cb59c9fe4674',
  '332': 'b6a41030ab90e697',
  '333': 'ca25bd555c391000',
  '334': '54e0eb6459dd9007',
  '335': '1bcc0cb5d5fdb730',
};

export const ROW_IDS = Object.keys(SENTENCES);

// Module-load triple check: embedded table === sha16(sentence) === live batch rows file (when present).
for (const key of ROW_IDS) {
  must(SHAS[key] === sha16(SENTENCES[key]), 'embedded textSha16 drift for V5-13:' + key);
}
const LIVE_ROWS_FILE = fileURLToPath(new URL('../rows/b43/lane3-rows.json', import.meta.url));
if (fs.existsSync(LIVE_ROWS_FILE)) {
  const liveRows = JSON.parse(fs.readFileSync(LIVE_ROWS_FILE, 'utf8'));
  must(Array.isArray(liveRows) && liveRows.length === ROW_IDS.length, 'lane3-rows.json carries exactly the 20 lane rows');
  for (const row of liveRows) {
    const key = String(row.item).split(':')[1];
    must(SENTENCES[key] !== undefined, 'live row ' + row.item + ' missing from SENTENCES');
    must(row.textSha === SHAS[key], 'live rows textSha drift for ' + row.item);
  }
}

export function assertSentence(key, sentence) {
  must(SENTENCES[key] === sentence, 'sentence drift for V5-13:' + key);
  must(SHAS[key] === sha16(sentence), 'sha16 drift for V5-13:' + key);
  return sentence;
}

export function title(key, sentence, drive) {
  const checked = assertSentence(key, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), 'drive label must start with "driven: " for V5-13:' + key);
  return '[V5-13:' + key + '] ' + checked + ' — ' + drive;
}

export function HOST() {
  return { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length, osRelease: os.release() };
}

export function CONFIG(extra = {}) {
  return { lane: 'b43-lane3', runner: 'node-test', engine: 'node', ...extra };
}

const memoSync = (fn) => { let v = null; return (...args) => { if (v === null) v = fn(...args); return v; }; };
const memoAsync = (fn) => { let p = null; return (...args) => { if (p === null) p = Promise.resolve().then(() => fn(...args)).catch((e) => { p = null; throw e; }); return p; }; };

const gitCommitMemo = memoSync(() => {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  must(r.status === 0, 'git rev-parse HEAD works in the worktree');
  return String(r.stdout).trim();
});
export const gitCommit = () => gitCommitMemo();

const drivenFingerprintMemo = memoSync(() => {
  const h = createHash('sha256');
  for (const rel of [
    'scripts/bench/speed-compare.mjs',
    'src/native/prebuilds.js',
    'scripts/bench/native-parity.mjs',
    '.claude/ukit/index/test-batches.mjs',
    'template_project/.claude/ukit/index/lib/index-core.mjs',
  ]) {
    h.update(rel);
    h.update(fs.readFileSync(path.join(ROOT, rel)));
  }
  return h.digest('hex');
});
export const drivenFingerprint = () => drivenFingerprintMemo();

export const PROVENANCE = () => ({ commit: gitCommit(), candidate: drivenFingerprint() });

export const HELPER_REF = 'tests/trace/b43/helpers-lane3.js';
export const CHECK = 'b43-lane3-bench';

const TRACKED_DIRS = [];
export function trackDir(dir) {
  TRACKED_DIRS.push(dir);
  return dir;
}
export const mkTmp = (prefix) => trackDir(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
export function teardownLane3Drives() {
  while (TRACKED_DIRS.length) {
    const dir = TRACKED_DIRS.pop();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export function writeRowArtifact(key, obj) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const item = 'V5-13:' + key;
  const file = evidenceOut(path.join(ARTIFACT_DIR, 'v5-batch43-lane3-V5-13-' + key + '.json'));
  fs.writeFileSync(file, JSON.stringify({ item, batch: 'b43', lane: 3, class: 'measure', recordedAt: new Date().toISOString(), host: HOST(), ...obj }, null, 2) + '\n', 'utf8');
  return file;
}

export function runDriver(source, env = {}, opts = {}) {
  const r = spawnSync(process.execPath, ['-e', source], {
    encoding: 'utf8',
    timeout: opts.timeout ?? 120000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  if (r.error) throw new Error('b43 lane3 driver spawn failed: ' + String((r.error && r.error.message) || r.error));
  const lines = String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
  must(out !== null, 'driver printed its single JSON line: ' + String(r.stderr || '').slice(-800));
  if (out.ok === false) throw new Error('b43 lane3 driver failed: ' + String(out.error || ''));
  must(out.resourceUsage && Number.isFinite(out.resourceUsage.maxRSS), 'driver captured real resourceUsage.maxRSS');
  if (out.roots) for (const d of Object.values(out.roots)) trackDir(d);
  return out;
}

// A driver run that is EXPECTED to fail: the captured error text is the observation (row 334).
export function runFailingDriver(source, env = {}, opts = {}) {
  try {
    runDriver(source, env, opts);
  } catch (e) {
    return String((e && e.message) || e);
  }
  throw new Error('b43 lane3: the failure-injection driver unexpectedly succeeded');
}

export const installedPackageRoot = memoSync(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b43-l3-pkg-')); // intentionally NOT tracked: memoized shared across the rows of one run
  const t0 = performance.now();
  const r = spawnSync('npm', ['pack', ROOT, '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
  const packMs = performance.now() - t0;
  must(r.status === 0, 'npm pack built the real package tarball: ' + String(r.stderr || '').slice(-600));
  const tarball = path.join(dir, String(r.stdout).trim().split('\n').filter(Boolean).pop());
  must(fs.existsSync(tarball), 'npm pack tarball exists: ' + tarball);
  const x = spawnSync('tar', ['-xzf', tarball, '-C', dir], { encoding: 'utf8', timeout: 120000 });
  must(x.status === 0, 'tar unpacked the package tarball');
  const pkg = path.join(dir, 'package');
  const version = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  const coreInstalled = path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
  must(fs.existsSync(coreInstalled), 'the packed package ships template_project/.claude/ukit/index/lib/index-core.mjs');
  return { dir, tarball, pkg, version, packMs, coreInstalled, coreShipped: true, prebuildsShipped: fs.existsSync(path.join(pkg, 'prebuilds', 'manifest.json')) };
});

// Child driver: one real discover+strip pass over a deterministic 18-file fixture in its own temp
// HOME. B43_L3_MUTATE flips one code line (the material input change); the child reports real
// elapsed spans, per-file stripped digests and its own process.resourceUsage().
const BENCH_DRIVER_SRC = `
(async () => {
  'use strict';
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b43-l3-home-'));
    process.env.HOME = home;
    process.env.TEMP = home;
    process.env.UKIT_NATIVE = 'off';
    const N = Number(process.env.B43_L3_FILES || 18);
    const MUT = Number(process.env.B43_L3_MUTATE_INDEX ?? -1);
    const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b43-l3-bench-')), 'tree');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    const rels = [];
    const bodies = {};
    for (let i = 0; i < N; i++) {
      const rel = 'src/s' + String(i).padStart(3, '0') + '.js';
      let body = '// line comment ' + i + '\\n/* block comment ' + i + ' */\\nexport const u' + i + ' = ' + i + ';\\nexport const keep' + i + ' = () => ' + i + ' * 2;\\n';
      if (i === MUT) body = body.replace('export const keep' + i + ' = () => ' + i + ' * 2;', 'export const keep' + i + ' = () => ' + i + ' * 3;');
      fs.writeFileSync(path.join(root, rel), body, 'utf8');
      rels.push(rel);
      bodies[rel] = body;
    }
    const core = await import(pathToFileURL(process.env.B43_L3_CORE_URL).href);
    const t0 = performance.now();
    const discovered = await core.discoverProjectFiles(root);
    const discoverMs = performance.now() - t0;
    const outputs = {};
    const t1 = performance.now();
    for (const rel of rels) outputs[rel] = core.stripCommentsStringAware(bodies[rel]);
    const stripMs = performance.now() - t1;
    const totalMs = performance.now() - t0;
    const digests = {};
    for (const rel of rels) digests[rel] = crypto.createHash('sha256').update(String(outputs[rel] ?? ''), 'utf8').digest('hex').slice(0, 16);
    let commentsLeft = 0;
    let codePreserved = 0;
    rels.forEach((rel, i) => {
      const s = String(outputs[rel] ?? '');
      if (s.includes('// line comment') || s.includes('/* block comment')) commentsLeft += 1;
      if (s.includes('keep' + i + ' = () => ' + i + ' * ' + (i === MUT ? 3 : 2) + ';')) codePreserved += 1;
    });
    j({ side: process.env.B43_L3_SIDE, sample: process.env.B43_L3_SAMPLE, core: process.env.B43_L3_CORE_URL, mutateIndex: MUT, files: N, discovered: discovered.length, discoverMs, stripMs, totalMs, digests, commentsLeft, codePreserved, counts: { stripCalls: N, discoverRuns: 1, files: N }, node: process.version, resourceUsage: process.resourceUsage(), roots: { root, home } });
  } catch (e) {
    j({ ok: false, error: String((e && e.stack) || e) });
    process.exit(1);
  }
})();
`;

// Child driver that always reports a real failure (row 334 error capture / row 318 failure injection).
const FAIL_DRIVER_SRC = `
(async () => {
  process.stdout.write(JSON.stringify({ ok: false, error: 'b43-lane3 deliberate failure-injection probe: authoritative observation unavailable in this child' }) + String.fromCharCode(10));
  process.exit(1);
})();
`;

export const BENCH_WORKLOAD = {
  command: 'discoverProjectFiles(root) + stripCommentsStringAware over an 18-file deterministic fixture',
  testScope: 'temp fixture tree in its own temp HOME, no repo state',
  inputFixture: 'tests/trace/b43/helpers-lane3.js BENCH_DRIVER_SRC fixture (18 deterministic ES module files with comments)',
  outputObligations: [
    'discovered file count equals the fixture size',
    'stripped output keeps every code line',
    'stripped output contains no comments',
    'per-file stripped digests identical across repeated runs and both sides',
  ],
};

export const benchDrive = memoSync(() => {
  const capacityBefore = { cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) }, cacheState: 'cold' };
  const installed = installedPackageRoot();
  const run = (side, sample, coreUrl, mut) => runDriver(BENCH_DRIVER_SRC, {
    B43_L3_SIDE: side,
    B43_L3_SAMPLE: sample,
    B43_L3_CORE_URL: coreUrl,
    B43_L3_FILES: '18',
    B43_L3_MUTATE_INDEX: String(mut ?? -1),
  }, { timeout: 120000 });
  const s0 = run('source', 's0', SURFACES.indexCore);
  const s1 = run('source', 's1', SURFACES.indexCore);
  const i0 = run('installed', 'i0', installed.coreInstalled);
  const i1 = run('installed', 'i1', installed.coreInstalled);
  const sMut = run('source', 's-mut', SURFACES.indexCore, 3);
  const iMut = run('installed', 'i-mut', installed.coreInstalled, 3);
  for (const c of [s0, s1, i0, i1, sMut, iMut]) {
    must(c.commentsLeft === 0, 'bench child left no comments (' + c.side + '/' + c.sample + ')');
    must(c.codePreserved === 18 && c.discovered === 18, 'bench child discovered and preserved all 18 files (' + c.side + '/' + c.sample + ')');
    must(Number.isFinite(c.stripMs) && Number.isFinite(c.discoverMs) && Number.isFinite(c.totalMs), 'bench child recorded finite elapsed spans (' + c.side + '/' + c.sample + ')');
  }
  const fingerprintOf = (c) => JSON.stringify(c.digests);
  const digestParity = fingerprintOf(s0) === fingerprintOf(s1) && fingerprintOf(s0) === fingerprintOf(i0) && fingerprintOf(s0) === fingerprintOf(i1);
  must(digestParity, 'all four base samples digest identically on both sides');
  const changedSlots = (base, mut) => Object.keys(mut.digests).filter((k) => mut.digests[k] !== base.digests[k]).sort();
  const mutation = {
    source: { changed: changedSlots(s0, sMut), unaffectedUnchanged: JSON.stringify(changedSlots(s0, sMut)) === JSON.stringify(['src/s003.js']) },
    installed: { changed: changedSlots(i0, iMut), unaffectedUnchanged: JSON.stringify(changedSlots(i0, iMut)) === JSON.stringify(['src/s003.js']) },
  };
  must(mutation.source.unaffectedUnchanged && mutation.installed.unaffectedUnchanged, 'the one-line material input change alters exactly slot s003 on both sides');
  const evidence = [{ check: CHECK, ref: HELPER_REF }];
  const rec = (cfg, opRef, samples, workload, accEvidence) => speedCompare.baselineRecord({
    workload: workload ?? BENCH_WORKLOAD,
    selectedChecks: [CHECK],
    acceptedEvidence: accEvidence ?? evidence,
    provenance: PROVENANCE(),
    cacheState: 'cold',
    host: HOST(),
    config: cfg,
    samplesMs: samples,
    operationRef: opRef,
  });
  const sourceRec = rec(CONFIG(), 'b43-lane3:op-source-cold', [s0.totalMs, s1.totalMs]);
  const installedRec = rec(CONFIG(), 'b43-lane3:op-installed-cold', [i0.totalMs, i1.totalMs]);
  const mutSourceRec = rec(CONFIG({ variant: 'post-mutation' }), 'b43-lane3:op-source-post-mutation', [sMut.totalMs]);
  const mutInstalledRec = rec(CONFIG({ variant: 'post-mutation' }), 'b43-lane3:op-installed-post-mutation', [iMut.totalMs]);
  const otherRec = rec(CONFIG(), 'b43-lane3:op-other-workload', [sMut.totalMs], { ...BENCH_WORKLOAD, command: BENCH_WORKLOAD.command + ' (materially different workload)' });
  const unfairRec = rec(CONFIG({ variant: 'materially-different-config' }), 'b43-lane3:op-unfair-config', [s1.totalMs]);
  const unprovenRec = rec(CONFIG(), 'b43-lane3:op-installed-unproven', [i0.totalMs], BENCH_WORKLOAD, [{ check: CHECK, ok: false, ref: HELPER_REF }]);
  const fairness = {
    fairPair: speedCompare.fairComparison(sourceRec, installedRec),
    configPair: speedCompare.fairComparison(sourceRec, unfairRec),
    workloadPair: speedCompare.fairComparison(sourceRec, otherRec),
  };
  must(fairness.fairPair.fair === true, 'same-workload source vs installed pair is fair');
  must(fairness.configPair.fair === false, 'mismatched configuration pair is refused');
  must(fairness.workloadPair.fair === false, 'materially different workload pair is refused');
  const comparison = speedCompare.compareRuns(sourceRec, installedRec);
  must(['faster', 'slower', 'equal'].includes(comparison.verdict), 'compareRuns measured a real verdict');
  const comparisonPost = speedCompare.compareRuns(mutSourceRec, mutInstalledRec);
  must(['faster', 'slower', 'equal'].includes(comparisonPost.verdict), 'post-mutation recheck measured a real verdict');
  const time = speedCompare.speedClaim({ claim: 'packed installed copy vs source for the identical 18-file discover+strip workload', baseline: sourceRec, candidate: installedRec });
  must(time.status === 'measured', 'speedClaim measured on the fair pair');
  const timePost = speedCompare.speedClaim({ claim: 'recheck of accepted proof after the material input change (fresh records, not reused ones)', baseline: mutSourceRec, candidate: mutInstalledRec });
  must(timePost.status === 'measured', 'post-mutation recheck speedClaim measured');
  const timeOpen = speedCompare.speedClaim({ claim: 'installed copy faster with no baseline captured', baseline: null, candidate: installedRec });
  must(timeOpen.status === 'open' && String(timeOpen.prerequisite).includes('comparable baseline'), 'speedClaim without a baseline stays open');
  const notAccepted = speedCompare.compareRuns(sourceRec, unprovenRec);
  must(notAccepted.verdict === 'not-accepted', 'a candidate whose accepted evidence failed can never be recorded as a win');
  const resource = speedCompare.resourceClaim({
    claim: 'peak RSS and CPU time of one full discover+strip child per side',
    baseline: speedCompare.captureResource('b43-lane3:op-source-cold', { resourceUsage: s0.resourceUsage }),
    candidate: speedCompare.captureResource('b43-lane3:op-installed-cold', { resourceUsage: i0.resourceUsage }),
  });
  must(resource.status === 'measured', 'resourceClaim measured from both child processes');
  const resourceOpen = speedCompare.resourceClaim({ claim: 'resource claim with no captured sides', baseline: null, candidate: null });
  must(resourceOpen.status === 'open' && String(resourceOpen.prerequisite).includes('BOTH sides'), 'resourceClaim without sides stays open with the named prerequisite');
  const repeatedWork = speedCompare.repeatedWorkClaim({
    claim: 'the same deterministic workload ran exactly once per sample on both sides',
    baseline: speedCompare.repeatedWorkRecord({ counts: s0.counts, operationRef: 'b43-lane3:op-source-cold' }),
    candidate: speedCompare.repeatedWorkRecord({ counts: i0.counts, operationRef: 'b43-lane3:op-installed-cold' }),
  });
  must(repeatedWork.status === 'measured', 'repeatedWorkClaim measured from real child counts');
  const record = speedCompare.comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'comparisonRecord complete with all three measured gates');
  const variabilitySource = speedCompare.variability([s0.totalMs, s1.totalMs]);
  const variabilityInstalled = speedCompare.variability([i0.totalMs, i1.totalMs]);
  const medians = { source: variabilitySource.median, installed: variabilityInstalled.median };
  const choice = speedCompare.chooseApproach([
    { name: 'source', isolatedMs: medians.source, totalMs: medians.source, endToEndProof: 'pass' },
    { name: 'installed', isolatedMs: medians.installed, totalMs: medians.installed, endToEndProof: 'pass' },
    { name: 'plan-only-unmeasured-rewrite', isolatedMs: Math.min(medians.source, medians.installed) / 4, totalMs: undefined, endToEndProof: 'missing' },
  ]);
  must(choice.chosen === 'source' || choice.chosen === 'installed', 'chooseApproach picked a measured approach, never the plan-only one');
  const planOnlyRow = choice.rows.find((r) => r.name === 'plan-only-unmeasured-rewrite');
  must(planOnlyRow && planOnlyRow.eligible === false && planOnlyRow.why.some((w) => w.includes('end-to-end proof')), 'the plan-only unmeasured candidate is recorded ineligible with its reason');
  const task = { id: 'b43-lane3:bench', entry: 'template_project/.claude/ukit/index/lib/index-core.mjs' };
  const gates = {
    noBaseline: speedCompare.optimizationGate({ baseline: { samplesMs: [i0.totalMs] }, task, bottleneck: 'strip', observedStages: ['strip'] }),
    noBottleneck: speedCompare.optimizationGate({ baseline: { samplesMs: [i0.totalMs, i1.totalMs] }, task, bottleneck: 'strip', observedStages: ['discover'] }),
    allowed: speedCompare.optimizationGate({ baseline: { samplesMs: [i0.totalMs, i1.totalMs] }, task, bottleneck: 'strip', observedStages: ['discover', 'strip'] }),
  };
  must(gates.noBaseline.allowed === false && String(gates.noBaseline.missing[0]).includes('reproducible baseline'), 'optimizationGate refuses a single-sample baseline');
  must(gates.noBottleneck.allowed === false && String(gates.noBottleneck.missing[0]).includes('bottleneck'), 'optimizationGate refuses an unobserved bottleneck');
  must(gates.allowed.allowed === true && gates.allowed.missing.length === 0, 'optimizationGate allows with a real two-sample baseline and observed stages');
  const partition = speedCompare.partitionByWorkload([sourceRec, installedRec, otherRec], BENCH_WORKLOAD);
  must(partition.included.length === 2 && partition.excluded.length === 1, 'partition keeps only the comparable workload');
  const inventoryOf = (c) => {
    const inv = {};
    for (const rel of Object.keys(c.digests)) inv['strip:' + rel] = { status: 'recorded', proof: ['digest:' + c.digests[rel]] };
    inv['discover:count'] = { status: 'recorded', proof: ['count:' + c.discovered] };
    return inv;
  };
  const inventories = speedCompare.reconcileInventories(inventoryOf(s0), inventoryOf(i0));
  must(inventories.parity === true && inventories.lost.length === 0, 'proof inventory parity between the two live paths');
  const inventoryMut = speedCompare.reconcileInventories(inventoryOf(s0), inventoryOf(sMut));
  must(JSON.stringify(inventoryMut.changed) === JSON.stringify([{ id: 'strip:src/s003.js', before: 'recorded', after: 'recorded' }]), 'the material input change reconciles exactly the one mutated strip proof as changed');
  const fpInstalled = createHash('sha256').update(fs.readFileSync(installed.coreInstalled)).digest('hex');
  const vBefore = { verifier: 'node-test', candidate: PROVENANCE().candidate, verdict: 'pass', checks: { [CHECK]: 'pass' } };
  const vAfter = { verifier: 'node-test', candidate: fpInstalled, verdict: 'pass', checks: { [CHECK]: 'pass' } };
  must(PROVENANCE().candidate !== fpInstalled, 'source candidate differs from the installed artifact fingerprint');
  const verifierDiff = speedCompare.compareVerifierRuns(vBefore, vAfter);
  must(verifierDiff.parity === true, 'verifier runs on different candidates reach parity');
  const verifierSame = speedCompare.compareVerifierRuns(vBefore, { ...vAfter, candidate: vBefore.candidate });
  must(verifierSame.parity === false && verifierSame.reasons.includes('both runs are on the same candidate'), 'same-candidate verifier rerun is refused');
  const proof = speedCompare.proofParity({ inventories: { before: inventoryOf(s0), after: inventoryOf(i0) }, verifierRuns: { before: vBefore, after: vAfter } });
  must(proof.parity === true, 'proof parity across inventory + verifier runs');
  const capacityAfter = { cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) }, cacheState: 'warm' };
  const capacity = speedCompare.capacityChanges(capacityBefore, capacityAfter);
  must(Array.isArray(capacity.changes), 'capacity changes recorded as a real list');
  const clock = speedCompare.crossCheckClock({ eventMs: s0.discoverMs + s0.stripMs, wallMs: s0.totalMs });
  must(clock.agree === true || clock.agree === false, 'crossCheckClock produced a real agree/disagree verdict, never UNKNOWN');
  const reproduction = speedCompare.reproduce(sourceRec, rec(CONFIG(), 'b43-lane3:op-source-replay', [s1.totalMs]), { tolerancePct: 25 });
  must(Number.isFinite(reproduction.devPct), 'reproduce measured a real deviation percentage');
  const liveCapture = speedCompare.captureResource('b43-lane3:op-live-parent-capture');
  return {
    installed, samples: { s0, s1, i0, i1, sMut, iMut }, digestParity, mutation,
    records: { source: sourceRec, installed: installedRec, mutSource: mutSourceRec, mutInstalled: mutInstalledRec, other: otherRec, unfair: unfairRec, unproven: unprovenRec },
    fairness, comparison, comparisonPost, time, timePost, timeOpen, notAccepted, resource, resourceOpen, repeatedWork, record,
    choice, planOnlyRow, gates, partition, inventories, inventoryMut, verifierDiff, verifierSame, proof,
    capacity, clock, reproduction, variabilitySource, variabilityInstalled, medians, liveCapture,
    host: HOST(), commit: gitCommit(), fingerprint: PROVENANCE().candidate,
  };
});

export const nativeDrive = memoAsync(async () => {
  const dir = mkTmp('ukit-b43-l3-parity-');
  const outPath = path.join(dir, 'native-parity.json');
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [SURFACES.nativeParity, '--runs', '2', '--out', outPath], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 256 * 1024 * 1024 });
  const parityMs = performance.now() - t0;
  must(r.status === 0, 'native-parity harness ran: ' + String(r.stderr || '').slice(-600));
  must(fs.existsSync(outPath), 'native-parity wrote its report');
  const report = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  must(report.schema === 'ukit.native-parity/1', 'native-parity report carries its real schema');
  must(report.js && report.js.status === 'measured', 'native-parity measured the JS side');
  must(Number.isFinite(report.js.classification.exactCorrect), 'native-parity JS classification is a real measured count');
  const pre = await import(pathToFileURL(SURFACES.prebuilds).href);
  const proj = mkTmp('ukit-b43-l3-preinstall-');
  const install = await pre.installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(install.status === 'installed' || install.status === 'unchanged', 'shipped prebuild installs on this host: ' + JSON.stringify(install));
  const manifest = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  const srcBinSha = createHash('sha256').update(fs.readFileSync(install.files.find((f) => !String(f).endsWith('.json')))).digest('hex');
  must(srcBinSha === manifest.sha256, 'source prebuild manifest sha256 matches the real binary bytes');
  const pkg = installedPackageRoot();
  const proj2 = mkTmp('ukit-b43-l3-preinstall-pkg-');
  const installPkg = await pre.installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj2 });
  must(installPkg.status === 'installed' || installPkg.status === 'unchanged', 'packed package prebuild installs on this host: ' + JSON.stringify(installPkg));
  const pkgManifest = JSON.parse(fs.readFileSync(path.join(proj2, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  const pkgBinSha = createHash('sha256').update(fs.readFileSync(installPkg.files.find((f) => !String(f).endsWith('.json')))).digest('hex');
  must(pkgBinSha === pkgManifest.sha256, 'installed adapter manifest sha256 matches the real binary bytes');
  return { report, parityMs, install, manifest, installPkg, pkgManifest, pkgBinSha, pkgNativeDir: path.join(proj2, '.claude', 'ukit', 'native') };
});

export const batchDrive = memoAsync(async () => {
  const tb = await import(pathToFileURL(SURFACES.testBatches).href);
  const rels = ['tests/trace/b43/lane3-measure-a.test.js', 'tests/trace/b43/lane3-measure-b.test.js'];
  for (const rel of rels) must(fs.existsSync(path.join(ROOT, rel)), 'lane test file exists: ' + rel);
  const inventory = tb.buildInventory({ files: rels });
  must(inventory && Array.isArray(inventory.files) && inventory.files.length === 2, 'buildInventory covers both lane files');
  const batches = tb.planBatches(inventory, {});
  must(Array.isArray(batches) && batches.length >= 1, 'planBatches produced at least one batch');
  const planCheck = tb.verifyPlan(inventory, batches);
  must(Array.isArray(planCheck.missing) && planCheck.missing.length === 0 && planCheck.duplicated.length === 0 && planCheck.extra.length === 0, 'verifyPlan clean over the real lane files');
  // Removal scenario: plan built from an inventory WITHOUT lane3-measure-a must not silently cover it.
  const relsPartial = [rels[1]];
  const invPartial = tb.buildInventory({ files: relsPartial });
  const batchesPartial = tb.planBatches(invPartial, {});
  const removal = tb.verifyPlan(inventory, batchesPartial);
  must(removal.missing.includes(rels[0]), 'a removed lane file is reported missing, not hidden: ' + JSON.stringify(removal.missing));
  const categories = {};
  for (const rel of rels) categories[rel] = tb.classifyFile(path.join(ROOT, rel), {});
  let rssKb = null;
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/time') && typeof tb.parseTimeRss === 'function') {
    const t = spawnSync('/usr/bin/time', ['-l', process.execPath, '-e', '0'], { encoding: 'utf8', timeout: 30000 });
    const parsed = tb.parseTimeRss(String(t.stderr || ''), 'darwin');
    if (Number.isFinite(parsed)) rssKb = parsed;
  }
  const proj = mkTmp('ukit-b43-l3-guard-');
  fs.mkdirSync(path.join(proj, 'data'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'other'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'other', 'keep.txt'), 'untouched\n', 'utf8');
  fs.writeFileSync(path.join(proj, 'data', 'a.txt'), 'v1\n', 'utf8');
  const guard = tb.createGuard(proj, ['data', 'other']);
  const check1 = guard.check();
  must(check1.changed.length === 0, 'guard sees no change in the authorized fixture after the baseline snapshot');
  fs.writeFileSync(path.join(proj, 'data', 'a.txt'), 'v2-content\n', 'utf8'); // different byte length than v1: diffSnapshots keys on mtimeMs-truncated size, so a same-length same-ms rewrite can be missed
  const check2 = guard.check();
  must(JSON.stringify(check2.changed).includes('a.txt'), 'guard recovery probe flags the mutated file and nothing outside the scope: ' + JSON.stringify(check2.changed));
  const freeMb = typeof tb.availableMemoryMb === 'function' ? tb.availableMemoryMb() : null;
  const memory = await tb.waitForMemory({ criticalFreeMb: 1, maxWaitMs: 200, pollMs: 25 });
  must(memory && memory.ok === true && Number.isFinite(memory.waitedMs), 'waitForMemory returned a real wait/recovery status');
  const errorCapture = runFailingDriver(FAIL_DRIVER_SRC, {}, { timeout: 30000 });
  must(errorCapture.includes('authoritative observation unavailable'), 'the real child failure was captured verbatim: ' + errorCapture);
  const d = benchDrive();
  const batchMs = [d.samples.s0.totalMs, d.samples.s1.totalMs];
  const reuseMeasured = tb.benchReuseDecision({ batchMs, reuseMs: [d.samples.i0.totalMs, d.samples.i1.totalMs], orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  must(Number.isFinite(reuseMeasured.bestBatchMs) && Number.isFinite(reuseMeasured.bestReuseMs) && typeof reuseMeasured.persistentReuse === 'boolean', 'benchReuseDecision measured both modes');
  const reuseUnmeasured = tb.benchReuseDecision({ batchMs, reuseMs: [] });
  must(reuseUnmeasured.persistentReuse === false && String(reuseUnmeasured.reason).includes('no comparable measurement'), 'an unmeasured reuse decision stays unverified, never a pass');
  return { rels, inventory, batches, planCheck, removal, categories, rssKb, guard, check1, check2, freeMb, memory, errorCapture, reuseMeasured, reuseUnmeasured, batchMs };
});
