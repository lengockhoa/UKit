// @test-size large — shared measured machinery for batch-42 lane 7 (class=measure): deep-pool
// continuation rows over workstreams V5-13 (10 rows) and V5-15 (10 rows), keyed by the FULL item id
// ('V5-XX:NNN'). The b41 grammar is re-implemented locally — never imported across batch dirs.
//
// Real surfaces driven (each in its own process or via its real entry point):
//   scripts/bench/speed-compare.mjs gates · src/cli/commands/feedback.js · src/native/prebuilds.js
//   scripts/bench/native-parity.mjs · .claude/ukit/index/post-edit-verify.mjs
//   .claude/ukit/index/test-batches.mjs · npm pack → installed copy · temp-HOME/temp-root fixtures.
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
  feedbackCli: path.join(ROOT, 'src', 'cli', 'commands', 'feedback.js'),
  prebuilds: path.join(ROOT, 'src', 'native', 'prebuilds.js'),
  nativeParity: path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs'),
  postEditVerify: path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs'),
  testBatches: path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs'),
  indexCore: path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
};

const speedCompare = await import(pathToFileURL(SURFACES.speedCompare).href);

export const must = (cond, label) => {
  if (!cond) throw new Error('b42 lane7: ' + label);
};
export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

export const SENTENCES = {
  'V5-13:297': 'Check that valid unaffected state remains usable when a material input to retained implementation and normal caller rewiring changes.',
  'V5-13:298': 'When applicable, confirm canonical reuse and small change behaves correctly after the supported update or resume path.',
  'V5-13:299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect shared logic serves real callers with equivalent behavior.',
  'V5-13:300': 'Verify retained implementation and normal caller rewiring uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-13:301': '[Verify Managed retirement and migration] Prove one active canonical owner with safe ordinary update at the actual support level claimed by this workstream.',
  'V5-13:308': 'Capture one active canonical owner with safe ordinary update with a direct reference to the actual observed operation.',
  'V5-13:309': 'Inspect real case selection and result scope before calling managed retirement and migration verified.',
  'V5-13:310': 'Match the behavior of updater, managed provenance, and superseded live paths to its baseline where compatibility or measured improvement is claimed.',
  'V5-13:311': 'Capture actual error, wait, or recovery status if managed retirement and migration cannot reach its passing outcome.',
  'V5-13:312': 'Recheck accepted proof for updater, managed provenance, and superseded live paths after a corrective change instead of reusing a result invalidated by that change.',
  'V5-15:310': 'Match the behavior of adjacent ideas, authority, and optional backlog to its baseline where compatibility or measured improvement is claimed.',
  'V5-15:321': '[Verify Resource and compute boundaries] Prove speed gains use legitimate resources and preserve other workloads at the actual support level claimed by this workstream.',
  'V5-15:326': 'Measure actual within-scope resource and elapsed effects.',
  'V5-15:330': 'Reconcile receipt, actual result, and requested scope before finalizing resource and compute boundaries.',
  'V5-15:331': 'Capture speed gains use legitimate resources and preserve other workloads with a direct reference to the actual observed operation.',
  'V5-15:332': 'Inspect real case selection and result scope before calling resource and compute boundaries verified.',
  'V5-15:333': 'Match the behavior of authorized test runners, devices, and manual CI to its baseline where compatibility or measured improvement is claimed.',
  'V5-15:336': 'Use the ordinary installed path for resource and compute boundaries where source-level tests would miss packaging or adapter behavior.',
  'V5-15:356': 'Match the behavior of precise source read and edit on current candidate to its baseline where compatibility or measured improvement is claimed.',
  'V5-15:379': 'Match the behavior of decision recommendation, permissions, and current scope to its baseline where compatibility or measured improvement is claimed.',
};

export const TEXT_SHA16 = {
  'V5-13:297': '56a412ee1b290865',
  'V5-13:298': '559071919ea71976',
  'V5-13:299': '46f98319d354b71c',
  'V5-13:300': '1ce0d25cb68b18b6',
  'V5-13:301': 'f778b17d6e458f58',
  'V5-13:308': '6e025c74289ab225',
  'V5-13:309': 'f4e250d77fa37441',
  'V5-13:310': '019c042650606967',
  'V5-13:311': 'deeb3dffc7d6026b',
  'V5-13:312': '628852c93ae7fbe2',
  'V5-15:310': 'f229c2607036307e',
  'V5-15:321': 'c8aac0053a3f38fb',
  'V5-15:326': '9298a15fa45ab01f',
  'V5-15:330': 'dc238012632bd439',
  'V5-15:331': 'b9cb79b6cf9fbeeb',
  'V5-15:332': '7de0938d111b0e17',
  'V5-15:333': '0067ec2cab772159',
  'V5-15:336': '5f84bb2c3266138b',
  'V5-15:356': 'b94981697da56005',
  'V5-15:379': '3f78521268a8f858',
};

export const ROW_IDS = Object.keys(SENTENCES);

// Module-load triple check: embedded table === sha16(sentence) === live batch rows file (when present).
for (const item of ROW_IDS) {
  must(TEXT_SHA16[item] === sha16(SENTENCES[item]), 'embedded textSha16 drift for ' + item);
}
const LIVE_ROWS_FILE = fileURLToPath(new URL('../rows/b42/lane7-rows.json', import.meta.url));
if (fs.existsSync(LIVE_ROWS_FILE)) {
  const liveRows = JSON.parse(fs.readFileSync(LIVE_ROWS_FILE, 'utf8'));
  must(Array.isArray(liveRows) && liveRows.length === ROW_IDS.length, 'lane7-rows.json carries exactly the 20 lane rows');
  for (const row of liveRows) {
    must(SENTENCES[row.item] !== undefined, 'live row ' + row.item + ' missing from SENTENCES');
    must(row.textSha === TEXT_SHA16[row.item], 'live rows textSha drift for ' + row.item);
  }
}

export function assertSentence(item, sentence) {
  must(SENTENCES[item] === sentence, 'sentence drift for ' + item);
  must(TEXT_SHA16[item] === sha16(sentence), 'sha16 drift for ' + item);
  return sentence;
}

export function rowTitle(item, sentence, drive) {
  const checked = assertSentence(item, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), 'drive label must start with "driven: " for ' + item);
  return '[' + item + '] ' + checked + ' — ' + drive;
}

export function HOST() {
  return { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length, osRelease: os.release() };
}

export function CONFIG(extra = {}) {
  return { lane: 'b42-lane7', runner: 'node-test', engine: 'node', ...extra };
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
    'src/cli/commands/feedback.js',
    'src/native/prebuilds.js',
    'scripts/bench/native-parity.mjs',
    '.claude/ukit/index/post-edit-verify.mjs',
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

const TRACKED_DIRS = [];
export function trackDir(dir) {
  TRACKED_DIRS.push(dir);
  return dir;
}
export const mkTmp = (prefix) => trackDir(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
export function teardownLane7Drives() {
  while (TRACKED_DIRS.length) {
    const dir = TRACKED_DIRS.pop();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export function writeRowArtifact(item, obj) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const file = evidenceOut(path.join(ARTIFACT_DIR, 'v5-batch42-lane7-' + String(item).replace(/:/g, '-') + '.json'));
  fs.writeFileSync(file, JSON.stringify({ item, batch: 'b42', lane: 7, class: 'measure', recordedAt: new Date().toISOString(), host: HOST(), ...obj }, null, 2) + '\n', 'utf8');
  return file;
}

export function runDriver(source, env = {}, opts = {}) {
  const r = spawnSync(process.execPath, ['-e', source], {
    encoding: 'utf8',
    timeout: opts.timeout ?? 120000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  if (r.error) throw new Error('b42 lane7 driver spawn failed: ' + String((r.error && r.error.message) || r.error));
  const lines = String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
  must(out !== null, 'driver printed its single JSON line: ' + String(r.stderr || '').slice(-800));
  if (out.ok === false) throw new Error('b42 lane7 driver failed: ' + String(out.error || ''));
  must(out.resourceUsage && Number.isFinite(out.resourceUsage.maxRSS), 'driver captured real resourceUsage.maxRSS');
  if (out.roots) for (const d of Object.values(out.roots)) trackDir(d);
  return out;
}

export const installedPackageRoot = memoSync(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-pkg-')); // intentionally NOT tracked: memoized shared across the rows of one run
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
// HOME. B42_MUTATE_INDEX flips one code line (the material input change); the child reports real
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
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-home-'));
    process.env.HOME = home;
    process.env.TEMP = home;
    process.env.UKIT_NATIVE = 'off';
    const N = Number(process.env.B42_FILES || 18);
    const MUT = Number(process.env.B42_MUTATE_INDEX ?? -1);
    const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-bench-')), 'tree');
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
    const core = await import(pathToFileURL(process.env.B42_CORE_URL).href);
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
    j({ side: process.env.B42_SIDE, sample: process.env.B42_SAMPLE, core: process.env.B42_CORE_URL, mutateIndex: MUT, files: N, discovered: discovered.length, discoverMs, stripMs, totalMs, digests, commentsLeft, codePreserved, counts: { stripCalls: N, discoverRuns: 1, files: N }, node: process.version, resourceUsage: process.resourceUsage(), roots: { root, home } });
  } catch (e) {
    j({ ok: false, error: String((e && e.stack) || e) });
    process.exit(1);
  }
})();
`;

// Child driver: the real Safe Patch post-edit gate (verifyPostEdit) over a temp project with real
// pre-edit backup manifest rows — cold verify on the changed file, the untouched file, the consumed
// row skip, and a corrective-change recheck with a FRESH pre-edit row.
const POSTEDIT_DRIVER_SRC = `
(async () => {
  'use strict';
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  const slim = (r) => ({ status: r.status, delta: r.delta, beforeHash: r.beforeHash, afterHash: r.afterHash, message: r.message, reason: r.reason, riskLabels: r.riskLabels });
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-home-'));
    process.env.HOME = home;
    process.env.TEMP = home;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-pev-'));
    const pev = await import(pathToFileURL(process.env.B42_PEV_URL).href);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'backups', '2026-12-21'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'keep.js'), 'export const keep = () => 1;\\n', 'utf8');
    fs.writeFileSync(path.join(root, 'src', 'other.js'), 'export const other = () => 2;\\n', 'utf8');
    const manifest = path.join(root, '.ukit', 'storage', 'backups', '2026-12-21', 'manifest.jsonl');
    const blobK = path.join(root, '.ukit', 'storage', 'backups', '2026-12-21', 'k.js');
    const blobO = path.join(root, '.ukit', 'storage', 'backups', '2026-12-21', 'o.js');
    fs.writeFileSync(blobK, fs.readFileSync(path.join(root, 'src', 'keep.js')));
    fs.writeFileSync(blobO, fs.readFileSync(path.join(root, 'src', 'other.js')));
    const preRow = (file, rollbackPath, beforeHash) => JSON.stringify({ event: 'pre-edit', file, rollbackPath, beforeHash }) + String.fromCharCode(10);
    fs.writeFileSync(manifest, preRow('src/keep.js', blobK, crypto.createHash('sha256').update(fs.readFileSync(blobK)).digest('hex')) + preRow('src/other.js', blobO, crypto.createHash('sha256').update(fs.readFileSync(blobO)).digest('hex')), 'utf8');
    const noSel = () => [];
    const payloadFor = (rel) => ({ tool_input: { file_path: path.join(root, rel) } });
    fs.writeFileSync(path.join(root, 'src', 'keep.js'), 'export const keep = () => 11;\\nexport const added = 3;\\n', 'utf8');
    const t0 = performance.now();
    const keepCold = await pev.verifyPostEdit({ projectRoot: root, payload: payloadFor('src/keep.js'), selectTests: noSel });
    const keepColdMs = performance.now() - t0;
    const t1 = performance.now();
    const otherWarm = await pev.verifyPostEdit({ projectRoot: root, payload: payloadFor('src/other.js'), selectTests: noSel });
    const otherWarmMs = performance.now() - t1;
    const consumed = await pev.verifyPostEdit({ projectRoot: root, payload: payloadFor('src/keep.js'), selectTests: noSel });
    fs.appendFileSync(manifest, preRow('src/keep.js', blobK, crypto.createHash('sha256').update(fs.readFileSync(blobK)).digest('hex')), 'utf8');
    fs.writeFileSync(path.join(root, 'src', 'keep.js'), 'export const keep = () => 11;\\nexport const added = 3;\\nexport const keep2 = () => 22;\\n', 'utf8');
    const t2 = performance.now();
    const keepRecheck = await pev.verifyPostEdit({ projectRoot: root, payload: payloadFor('src/keep.js'), selectTests: noSel });
    const keepRecheckMs = performance.now() - t2;
    const manifestRows = fs.readFileSync(manifest, 'utf8').trim().split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l)).map((r) => ({ event: r.event, file: r.file }));
    j({ keepCold: slim(keepCold), keepColdMs, otherWarm: slim(otherWarm), otherWarmMs, consumed: { status: consumed.status, reason: consumed.reason }, keepRecheck: slim(keepRecheck), keepRecheckMs, manifestRows, node: process.version, resourceUsage: process.resourceUsage(), roots: { root, home } });
  } catch (e) {
    j({ ok: false, error: String((e && e.stack) || e) });
    process.exit(1);
  }
})();
`;

// Child driver: the real runFeedback CLI contract — manual label capture, --list ledger audit,
// unknown-flag usage/exit — with console.log/console.error captured in-child.
const FEEDBACK_DRIVER_SRC = `
(async () => {
  'use strict';
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-home-'));
    process.env.HOME = home;
    process.env.TEMP = home;
    process.env.UKIT_SESSION_ID = 'sess-b42-lane7';
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-fb-'));
    const fb = await import(pathToFileURL(process.env.B42_FEEDBACK_URL).href);
    const capture = async (fn) => {
      const o = [];
      const e = [];
      const ol = console.log;
      const oe = console.error;
      console.log = (l) => o.push(String(l));
      console.error = (l) => e.push(String(l));
      try { await fn(); return { o, e }; } finally { console.log = ol; console.error = oe; }
    };
    const t0 = performance.now();
    const first = await capture(() => fb.runFeedback({ projectRoot: root, argv: ['wrong route picked', '--target', 'src/a.js'] }));
    const writeMs = performance.now() - t0;
    const t1 = performance.now();
    const second = await capture(() => fb.runFeedback({ projectRoot: root, argv: ['second label'] }));
    const write2Ms = performance.now() - t1;
    const list = await capture(() => fb.runFeedback({ projectRoot: root, argv: ['--list'] }));
    const usage = await capture(() => fb.runFeedback({ projectRoot: root, argv: ['--bogus-flag'] }));
    const usageExitCode = process.exitCode === undefined ? 0 : Number(process.exitCode);
    process.exitCode = 0;
    const manual = path.join(root, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
    const manualRaw = fs.existsSync(manual) ? fs.readFileSync(manual, 'utf8') : '';
    const rows = manualRaw.trim() ? manualRaw.trim().split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l)) : [];
    const walk = (p, acc) => {
      if (!fs.existsSync(p)) return acc;
      for (const ent of fs.readdirSync(p, { withFileTypes: true })) {
        const fp = path.join(p, ent.name);
        if (ent.isDirectory()) walk(fp, acc);
        else acc.push(path.relative(root, fp));
      }
      return acc;
    };
    j({ first, second, list, usage, usageExitCode, writeMs, write2Ms, rows, filesAfter: walk(path.join(root, '.ukit'), []), node: process.version, resourceUsage: process.resourceUsage(), roots: { root, home } });
  } catch (e) {
    j({ ok: false, error: String((e && e.stack) || e) });
    process.exit(1);
  }
})();
`;

const BENCH_WORKLOAD = {
  command: 'discoverProjectFiles(root) + stripCommentsStringAware over an 18-file deterministic fixture',
  testScope: 'temp fixture tree in its own temp HOME, no repo state',
  inputFixture: 'tests/trace/b42/helpers-lane7.js BENCH_DRIVER_SRC fixture (18 deterministic ES module files with comments)',
  outputObligations: [
    'discovered file count equals the fixture size',
    'stripped output keeps every code line',
    'stripped output contains no comments',
    'per-file stripped digests identical across repeated runs and both sides',
  ],
};

export const benchSidesDrive = memoSync(() => {
  const capacityBefore = { cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) }, cacheState: 'cold' };
  const installed = installedPackageRoot();
  const run = (side, sample, coreUrl, mut) => runDriver(BENCH_DRIVER_SRC, {
    B42_SIDE: side,
    B42_SAMPLE: sample,
    B42_CORE_URL: coreUrl,
    B42_FILES: '18',
    B42_MUTATE_INDEX: String(mut ?? -1),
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
  const evidence = [{ check: 'b42-lane7-bench', ref: 'tests/trace/b42/helpers-lane7.js' }];
  const rec = (cfg, opRef, samples, workload) => speedCompare.baselineRecord({
    workload: workload ?? BENCH_WORKLOAD,
    selectedChecks: ['b42-lane7-bench'],
    acceptedEvidence: evidence,
    provenance: PROVENANCE(),
    cacheState: 'cold',
    host: HOST(),
    config: cfg,
    samplesMs: samples,
    operationRef: opRef,
  });
  const sourceRec = rec(CONFIG(), 'b42-lane7:op-source-cold', [s0.totalMs, s1.totalMs]);
  const installedRec = rec(CONFIG(), 'b42-lane7:op-installed-cold', [i0.totalMs, i1.totalMs]);
  const otherRec = rec(CONFIG(), 'b42-lane7:op-other-workload', [sMut.totalMs], { ...BENCH_WORKLOAD, command: BENCH_WORKLOAD.command + ' (materially different workload)' });
  const unfairRec = rec(CONFIG({ variant: 'materially-different-config' }), 'b42-lane7:op-unfair-config', [s1.totalMs]);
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
  const time = speedCompare.speedClaim({ claim: 'packed installed copy vs source for the identical 18-file discover+strip workload', baseline: sourceRec, candidate: installedRec });
  must(time.status === 'measured', 'speedClaim measured on the fair pair');
  const resource = speedCompare.resourceClaim({
    claim: 'peak RSS and CPU time of one full discover+strip child per side',
    baseline: speedCompare.captureResource('b42-lane7:op-source-cold', { resourceUsage: s0.resourceUsage }),
    candidate: speedCompare.captureResource('b42-lane7:op-installed-cold', { resourceUsage: i0.resourceUsage }),
  });
  must(resource.status === 'measured', 'resourceClaim measured from both child processes');
  const resourceOpen = speedCompare.resourceClaim({ claim: 'resource claim with no captured sides', baseline: null, candidate: null });
  must(resourceOpen.status === 'open' && String(resourceOpen.prerequisite).includes('BOTH sides'), 'resourceClaim without sides stays open with the named prerequisite');
  const repeatedWork = speedCompare.repeatedWorkClaim({
    claim: 'the same deterministic workload ran exactly once per sample on both sides',
    baseline: speedCompare.repeatedWorkRecord({ counts: s0.counts, operationRef: 'b42-lane7:op-source-cold' }),
    candidate: speedCompare.repeatedWorkRecord({ counts: i0.counts, operationRef: 'b42-lane7:op-installed-cold' }),
  });
  must(repeatedWork.status === 'measured', 'repeatedWorkClaim measured from real child counts');
  const record = speedCompare.comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'comparisonRecord complete with all three measured gates');
  const openClaim = speedCompare.speedClaim({ claim: 'installed copy faster with no baseline captured', baseline: null, candidate: installedRec });
  must(openClaim.status === 'open' && String(openClaim.prerequisite).includes('comparable baseline'), 'speedClaim without a baseline stays open');
  const variabilitySource = speedCompare.variability([s0.totalMs, s1.totalMs]);
  const variabilityInstalled = speedCompare.variability([i0.totalMs, i1.totalMs]);
  const medians = { source: variabilitySource.median, installed: variabilityInstalled.median };
  const choice = speedCompare.chooseApproach([
    { name: 'source', isolatedMs: medians.source, totalMs: medians.source, endToEndProof: 'pass' },
    { name: 'installed', isolatedMs: medians.installed, totalMs: medians.installed, endToEndProof: 'pass' },
    { name: 'plan-only-unmeasured-rewrite', isolatedMs: Math.min(medians.source, medians.installed) / 4, totalMs: undefined, endToEndProof: 'missing' },
  ]);
  const task = { id: 'b42-lane7:bench', entry: 'template_project/.claude/ukit/index/lib/index-core.mjs' };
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
  const fpInstalled = createHash('sha256').update(fs.readFileSync(installed.coreInstalled)).digest('hex');
  const vBefore = { verifier: 'node-test', candidate: PROVENANCE().candidate, verdict: 'pass', checks: { 'b42-lane7-bench': 'pass' } };
  const vAfter = { verifier: 'node-test', candidate: fpInstalled, verdict: 'pass', checks: { 'b42-lane7-bench': 'pass' } };
  must(PROVENANCE().candidate !== fpInstalled, 'source candidate differs from the installed artifact fingerprint');
  const verifierDiff = speedCompare.compareVerifierRuns(vBefore, vAfter);
  must(verifierDiff.parity === true, 'verifier runs on different candidates reach parity');
  const verifierSame = speedCompare.compareVerifierRuns(vBefore, { ...vAfter, candidate: vBefore.candidate });
  must(verifierSame.parity === false && verifierSame.reasons.includes('both runs are on the same candidate'), 'same-candidate verifier rerun is refused');
  const proof = speedCompare.proofParity({ inventories: { before: inventoryOf(s0), after: inventoryOf(i0) }, verifierRuns: { before: vBefore, after: vAfter } });
  must(proof.parity === true, 'proof parity across inventory + verifier runs');
  const capacityAfter = { cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) }, cacheState: 'warm' };
  const capacity = speedCompare.capacityChanges(capacityBefore, capacityAfter);
  const clock = speedCompare.crossCheckClock({ eventMs: s0.discoverMs + s0.stripMs, wallMs: s0.totalMs });
  const reproduction = speedCompare.reproduce({ host: HOST(), config: CONFIG(), samplesMs: [s0.totalMs] }, { host: HOST(), config: CONFIG(), samplesMs: [s1.totalMs] }, { tolerancePct: 25 });
  const liveCapture = speedCompare.captureResource('b42-lane7:op-live-parent-capture');
  return { installed, samples: { s0, s1, i0, i1, sMut, iMut }, digestParity, mutation, records: { source: sourceRec, installed: installedRec, other: otherRec, unfair: unfairRec }, fairness, comparison, time, resource, resourceOpen, repeatedWork, record, openClaim, choice, gates, partition, inventories, verifierDiff, verifierSame, proof, capacity, clock, reproduction, variabilitySource, variabilityInstalled, medians, liveCapture, host: HOST(), commit: gitCommit(), fingerprint: PROVENANCE().candidate };
});

export const postEditDrive = memoAsync(async () => {
  const out = runDriver(POSTEDIT_DRIVER_SRC, { B42_PEV_URL: SURFACES.postEditVerify }, { timeout: 120000 });
  must(out.keepCold.status === 'ok', 'Safe Patch cold verify on the changed file is ok: ' + JSON.stringify(out.keepCold));
  must(out.otherWarm.status === 'ok', 'Safe Patch verify on the untouched file is ok');
  must(out.consumed.status === 'skipped' && out.consumed.reason === 'no-backup', 'consumed post-edit row is never resurrected');
  must(out.keepRecheck.status === 'ok', 'Safe Patch recheck after the corrective change is ok');
  const recFor = (opRef, samplesMs) => speedCompare.baselineRecord({
    workload: {
      command: 'verifyPostEdit over one small single-file edit delta via Safe Patch',
      testScope: 'temp project root with a pre-edit backup manifest row',
      inputFixture: 'tests/trace/b42/helpers-lane7.js POSTEDIT_DRIVER_SRC fixture',
      outputObligations: ['status ok with an LCS delta against the pre-edit backup', 'post-edit manifest row appended'],
    },
    selectedChecks: ['b42-lane7-postedit'],
    acceptedEvidence: [{ check: 'b42-lane7-postedit', ref: 'tests/trace/b42/helpers-lane7.js' }],
    provenance: PROVENANCE(),
    cacheState: 'cold',
    host: HOST(),
    config: CONFIG(),
    samplesMs,
    operationRef: opRef,
  });
  const time = speedCompare.speedClaim({ claim: 'Safe Patch verify: changed file (fresh delta) vs untouched file (delta 0)', baseline: recFor('b42-lane7:op-postedit-changed', [out.keepColdMs]), candidate: recFor('b42-lane7:op-postedit-untouched', [out.otherWarmMs]) });
  must(time.status === 'measured', 'post-edit verify speedClaim measured');
  return { ...out, time, medians: { changed: out.keepColdMs, untouched: out.otherWarmMs } };
});

export const feedbackDrive = memoAsync(async () => {
  const out = runDriver(FEEDBACK_DRIVER_SRC, { B42_FEEDBACK_URL: SURFACES.feedbackCli }, { timeout: 120000 });
  must(out.rows.length === 2, 'two real feedback records captured');
  must(out.usageExitCode === 1, 'unknown flag exits 1 through the real CLI contract');
  const recFor = (opRef, samplesMs) => speedCompare.baselineRecord({
    workload: {
      command: 'runFeedback manual label capture (feedback-manual.jsonl append)',
      testScope: 'temp project root + temp HOME, session id from the environment',
      inputFixture: 'tests/trace/b42/helpers-lane7.js FEEDBACK_DRIVER_SRC argv',
      outputObligations: ['feedback-manual.jsonl row appended', 'feedback recorded printed'],
    },
    selectedChecks: ['b42-lane7-feedback'],
    acceptedEvidence: [{ check: 'b42-lane7-feedback', ref: 'tests/trace/b42/helpers-lane7.js' }],
    provenance: PROVENANCE(),
    cacheState: 'cold',
    host: HOST(),
    config: CONFIG(),
    samplesMs,
    operationRef: opRef,
  });
  const time = speedCompare.speedClaim({ claim: 'first manual label write vs identical second write (same recipe, same ledger)', baseline: recFor('b42-lane7:op-feedback-write-1', [out.writeMs]), candidate: recFor('b42-lane7:op-feedback-write-2', [out.write2Ms]) });
  must(time.status === 'measured', 'feedback write speedClaim measured');
  return { ...out, time, medians: { firstWrite: out.writeMs, secondWrite: out.write2Ms } };
});

export const nativeParityDrive = memoAsync(async () => {
  const dir = mkTmp('ukit-b42-parity-');
  const outPath = path.join(dir, 'native-parity.json');
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [SURFACES.nativeParity, '--runs', '2', '--out', outPath], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 256 * 1024 * 1024 });
  const parityMs = performance.now() - t0;
  must(r.status === 0, 'native-parity harness ran: ' + String(r.stderr || '').slice(-600));
  must(fs.existsSync(outPath), 'native-parity wrote its report');
  const report = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  must(report.js && report.js.status === 'measured', 'native-parity measured the JS side');
  const pre = await import(pathToFileURL(SURFACES.prebuilds).href);
  const proj = mkTmp('ukit-b42-preinstall-');
  const install = await pre.installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(install.status === 'installed' || install.status === 'unchanged', 'shipped prebuild installs on this host: ' + JSON.stringify(install));
  const manifest = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  const srcBinSha = createHash('sha256').update(fs.readFileSync(install.files.find((f) => !String(f).endsWith('.json')))).digest('hex');
  must(srcBinSha === manifest.sha256, 'source prebuild manifest sha256 matches the real binary bytes');
  const pkg = installedPackageRoot();
  const proj2 = mkTmp('ukit-b42-preinstall-pkg-');
  const installPkg = await pre.installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj2 });
  must(installPkg.status === 'installed' || installPkg.status === 'unchanged', 'packed package prebuild installs on this host: ' + JSON.stringify(installPkg));
  const pkgManifest = JSON.parse(fs.readFileSync(path.join(proj2, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  const pkgBinSha = createHash('sha256').update(fs.readFileSync(installPkg.files.find((f) => !String(f).endsWith('.json')))).digest('hex');
  must(pkgBinSha === pkgManifest.sha256, 'installed adapter manifest sha256 matches the real binary bytes');
  return { report, parityMs, install, manifest, installPkg, pkgManifest, pkgBinSha, pkgNativeDir: path.join(proj2, '.claude', 'ukit', 'native') };
});

export const batchGatesDrive = memoAsync(async () => {
  const tb = await import(pathToFileURL(SURFACES.testBatches).href);
  const rels = ['tests/trace/b42/lane7-deeppool-measure-a.test.js', 'tests/trace/b42/lane7-deeppool-measure-b.test.js'];
  for (const rel of rels) must(fs.existsSync(path.join(ROOT, rel)), 'lane test file exists: ' + rel);
  const inventory = tb.buildInventory({ files: rels });
  must(inventory && Array.isArray(inventory.files) && inventory.files.length === 2, 'buildInventory covers both lane files');
  const batches = tb.planBatches(inventory, {});
  must(Array.isArray(batches) && batches.length >= 1, 'planBatches produced at least one batch');
  const planCheck = tb.verifyPlan(inventory, batches);
  must(Array.isArray(planCheck.missing) && planCheck.missing.length === 0 && planCheck.duplicated.length === 0 && planCheck.extra.length === 0, 'verifyPlan clean over the real lane files');
  const categories = {};
  for (const rel of rels) categories[rel] = tb.classifyFile(path.join(ROOT, rel), {});
  let rssKb = null;
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/time') && typeof tb.parseTimeRss === 'function') {
    const t = spawnSync('/usr/bin/time', ['-l', process.execPath, '-e', '0'], { encoding: 'utf8', timeout: 30000 });
    const parsed = tb.parseTimeRss(String(t.stderr || ''), 'darwin');
    if (Number.isFinite(parsed)) rssKb = parsed;
  }
  const proj = mkTmp('ukit-b42-guard-');
  fs.mkdirSync(path.join(proj, 'data'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'other'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'other', 'keep.txt'), 'untouched\n', 'utf8');
  const guard = tb.createGuard(proj, ['data', 'other']);
  fs.writeFileSync(path.join(proj, 'data', 'a.txt'), 'v1\n', 'utf8');
  const check1 = guard.check();
  fs.writeFileSync(path.join(proj, 'data', 'a.txt'), 'v2\n', 'utf8');
  const check2 = guard.check();
  const freeMb = typeof tb.availableMemoryMb === 'function' ? tb.availableMemoryMb() : null;
  const memory = await tb.waitForMemory({ criticalFreeMb: 1, maxWaitMs: 200, pollMs: 25 });
  const d = benchSidesDrive();
  const batchMs = [d.samples.s0.totalMs, d.samples.s1.totalMs];
  const reuseMeasured = tb.benchReuseDecision({ batchMs, reuseMs: batchMs, orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  const reuseUnmeasured = tb.benchReuseDecision({ batchMs, reuseMs: [] });
  return { rels, inventory, batches, planCheck, categories, rssKb, guard, check1, check2, freeMb, memory, reuseMeasured, reuseUnmeasured, batchMs };
});
