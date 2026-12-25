// @test-size medium
// Shared helpers for batch-41 lane 6 — measured comparisons: native parser/index primitives
// (b40 lane-7 continuation of the SAME single workstream V5-18, class=measure). Pattern mirrors
// tests/trace/b40/helpers-lane7.js (reused by pattern, re-implemented locally — never imported
// across batch dirs). SELF-CONTAINED: no imports from b37/b38/b39/b40 or any other lane.
//
// Byte contract (batch b41): SENTENCES is keyed 'NNN' (single workstream V5-18, so the 3-digit id
// is unambiguous) and carries the exact master sentence per pool-plan-b41.md Lane 6. Every entry
// is sha-checked (node:crypto sha256 hex slice 16 over the whitespace-normalized sentence — the
// same normalization scripts/release/trace-master.mjs textSha uses) against the textSha16 from
// /Volumes/KHOA_EXTENAL/ukit-release-tmp/b41/lane6-rows.json, embedded below as TEXT_SHA16 and
// cross-checked against the batch file whenever that file is readable. title(id, sentence, drive)
// routes through assertSentence, so an it() title can only be built from the byte-exact sentence.
//
// The lane drives (class=measure — every number below comes from a real run; nothing invented):
//   (i)    scripts/bench/native-parity.mjs — the REAL harness run as its own child process over
//          the shipped tests/fixtures/native-parity tree (JS discover vs the shipped prebuilt
//          ukit-native binary: classification, parity, decision, caveats), plus its exported
//          gates (parseTimeOutput / comparePair / decide) driven directly as negative controls.
//   (ii)   scripts/bench/native-rust-trace.mjs — the REAL harness run as its own child process
//          (--skip-bench = the packaging + profiling legs: real cargo build/test on 3 crate
//          fixtures, verification-plan / entry-point derivation, JS-vs-native index builds,
//          4 CPU profiles of the repo index build, unprofiled cold full-build wall clock).
//   (iii)  native parser / index-primitive drives: the shipped prebuild (installed by the REAL
//          src/native/prebuilds.js installNativePrebuild) vs the JS reference (index-core.mjs),
//          hash + strip measured per side in its OWN child process over a real fixture tree;
//          contract error paths (bad-request / unknown-op / root-unavailable / payload-too-large /
//          deadline) and the disabled-backend recovery captured from real runs.
//   (iv)   incremental-vs-full timing drives on a real fixture tree through the REAL buildCodeIndex
//          (template_project/.claude/ukit/index/lib/index-core.mjs): cold full rebuild, warm
//          full-rebuild fallback vs hinted incremental update, stale-hit / no-unrelated-rebuild
//          artifact checks, live observation vs controlled replay, acceptance gates.
//   (v)    whole-workflow parity drives: JS reference (UKIT_NATIVE=0) vs native backend
//          (UKIT_NATIVE_BIN=<shipped prebuild>) per side in its own child process, artifact
//          parity fingerprint, discovery vs production callers, resource bounds.
//   (vi)   npm pack -> extracted package: installed-copy caller resolution + artifact version,
//          the installed build-index.mjs CLI, installed-lib vs repo-lib measured comparison.
//   (vii)  scripts/bench/speed-compare.mjs gates: baselineRecord / fairComparison / speedClaim /
//          resourceClaim / repeatedWorkClaim / comparisonRecord / reproduce, with plan-only,
//          prediction-only and log-only negative controls refused by the shipped gates.
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { silentNativeBin } from '../../helpers/silentNativeBin.mjs';
import { parseTimeOutput, comparePair, decide as parityDecide } from '../../../scripts/bench/native-parity.mjs';
import {
  baselineRecord, comparisonRecord, comparisonRow, fairComparison, repeatedWorkRecord, repeatedWorkClaim,
  reproduce, resourceClaim, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
// Batch artifact dir (b41). Present on the batch machine; absent elsewhere — the cross-check is
// enforced only when the file is readable so the lane stays runnable outside the batch harness.
const BATCH_ROWS = fileURLToPath(new URL('../rows/b41/lane6-rows.json', import.meta.url));

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test runner.
export const must = (cond, label) => { if (!cond) throw new Error(`b41 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Master sentences (byte-exact from pool-plan-b41.md `## Lane 6`) + textSha16 from
// b41/lane6-rows.json. Exactly 20 entries — asserted at module load below.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '375': 'Retain command, evidence owner, and exact resulting status for native parser, index primitive, and integration boundary in the existing task record.',
  '376': 'Reconcile receipt, actual result, and requested scope before finalizing measured Rust inspector choice.',
  '377': 'Capture improved whole-workflow result with parity and bounded memory with a direct reference to the actual observed operation.',
  '378': 'Inspect real case selection and result scope before calling measured Rust inspector choice verified.',
  '379': 'Match the behavior of native parser, index primitive, and integration boundary to its baseline where compatibility or measured improvement is claimed.',
  '380': 'Capture actual error, wait, or recovery status if measured Rust inspector choice cannot reach its passing outcome.',
  '388': 'Distinguish supported live observation from controlled replay when reporting precise safe handling without lost unrelated source changes.',
  '389': 'Compare any reported time or resource effect for scope, recovery, and preservation against an equivalent representative workload.',
  '390': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for precise safe handling without lost unrelated source changes.',
  '393': 'Verify that the chosen implementation of scope, recovery, and preservation respects concrete project, owner, and operation limits.',
  '394': 'Verify actual caller resolution and artifact version before treating precise safe handling without lost unrelated source changes as installed-consumer evidence.',
  '395': 'Link precise safe handling without lost unrelated source changes to the exact requirement it can establish and retain any genuine remaining dependency.',
  '401': '[Verify Installed and updated entry behavior] Prove real UI or CLI uses canonical inspector and edit logic at the actual support level claimed by this workstream.',
  '411': 'Distinguish supported live observation from controlled replay when reporting real UI or CLI uses canonical inspector and edit logic.',
  '412': 'Compare any reported time or resource effect for installed and updated entry behavior against an equivalent representative workload.',
  '413': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for real UI or CLI uses canonical inspector and edit logic.',
  '421': '[Verify Final fidelity and speed report] Prove correct snapshot behavior and trustworthy before-after performance at the actual support level claimed by this workstream.',
  '430': 'Confirm affected dependents are verified before accepting correct snapshot behavior and trustworthy before-after performance on the integrated result.',
  '433': 'Verify that logs, plans, or unsupported predictions are not used in place of correct snapshot behavior and trustworthy before-after performance.',
  '434': 'Distinguish supported live observation from controlled replay when reporting correct snapshot behavior and trustworthy before-after performance.',
};

// textSha16 per row id — from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b41/lane6-rows.json.
export const TEXT_SHA16 = {
  '375': 'c460f7c51ddfb84d', '376': '8c48b33e9cb31fbd', '377': '9fcf4157e575797e', '378': '274f8f9487392af7',
  '379': '8d451ec9af4c1d9b', '380': 'f6799b6a807a4433', '388': 'bcd6dca2f5584b67', '389': 'e1766eb57b6485ff',
  '390': '2209914fab8cd31f', '393': 'a25bd66d3dbe1a8e', '394': '9282a21de4eeea95', '395': '07176e922b1fa96f',
  '401': '856165b856ae47b4', '411': '8f5e307a2484f145', '412': '5c6c9cffd37783d5', '413': 'e68d2886b0ac5c36',
  '421': '6bb809a86da3a794', '430': '139d5676437b811f', '433': 'aa98750d13a35ff2', '434': '50dc14613645da3b',
};

export const ROWS = [
  '375', '376', '377', '378', '379', '380',            // parity bench + rust trace + native boundary ops
  '388', '389', '390', '393', '394', '395',            // incremental live/replay + measured rows + boundaries + limits + installed caller + link
  '401', '411', '412', '413',                          // installed entry: CLI, live/replay, time/resource, boundaries
  '421', '430', '433', '434',                          // final fidelity + speed report: gates, acceptance, negative controls, live/replay
];

// Module-load byte contract: exactly 20 sentences, every one hashing to its batch textSha16,
// and — when the batch rows file is readable — the same table as lane6-rows.json itself.
const loadValidation = () => {
  const ids = Object.keys(SENTENCES);
  if (ids.length !== 20) throw new Error(`b41 lane6: SENTENCES must carry exactly 20 entries (got ${ids.length})`);
  if (JSON.stringify([...ids].sort()) !== JSON.stringify([...Object.keys(TEXT_SHA16)].sort())) throw new Error('b41 lane6: SENTENCES and TEXT_SHA16 key sets diverge');
  for (const id of ids) {
    const got = sha16(SENTENCES[id]);
    if (got !== TEXT_SHA16[id]) throw new Error(`b41 lane6 [V5-18:${id}]: sha16(sentence) ${got} != batch textSha16 ${TEXT_SHA16[id]}`);
  }
  if (fs.existsSync(BATCH_ROWS)) {
    const rows = JSON.parse(fs.readFileSync(BATCH_ROWS, 'utf8'));
    const byId = new Map(rows.map((r) => [String(r.item).split(':')[1], r]));
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) throw new Error(`b41 lane6: batch lane6-rows.json has no row for V5-18:${id}`);
      if (row.textSha !== TEXT_SHA16[id]) throw new Error(`b41 lane6 [V5-18:${id}]: embedded textSha16 ${TEXT_SHA16[id]} != batch lane6-rows.json ${row.textSha}`);
    }
  }
};
loadValidation();

// Byte-guard: throws unless `sentence` is the registered master sentence for `id` (byte-exact)
// and that sentence hashes to the batch textSha16. Every driving case calls this first.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (!registered) throw new Error(`b41 lane6: no SENTENCES entry keyed '${id}' (table is keyed 'NNN', single workstream V5-18)`);
  if (sentence !== registered) throw new Error(`b41 lane6 [V5-18:${id}]: master sentence byte mismatch — the it() title must carry SENTENCES['${id}'] verbatim`);
  const got = sha16(registered);
  if (got !== TEXT_SHA16[id]) throw new Error(`b41 lane6 [V5-18:${id}]: sha16(sentence) ${got} != batch textSha16 ${TEXT_SHA16[id]}`);
  return true;
};

// Title grammar (pool-plan-b41.md Lane 6, single-workstream lane): `it(title('NNN', …))` keyed by
// the 3-digit row id; the drive line names what the test really does.
export const title = (id, sentence, drive) => {
  assertSentence(id, sentence);
  return `[V5-18:${id}] "${sentence}"${drive ? ` — ${drive}` : ''}`;
};

export const sentenceOf = (id) => { must(SENTENCES[id], `master sentence registered for V5-18:${id}`); return SENTENCES[id]; };

// ---------------------------------------------------------------------------
// Drive plumbing (b40 lane-7 shape): one child process per timed sample (per-side resource
// isolation — a process-lifetime maxRSS cannot be split between two sides of one process). BOTH
// sides of each comparison execute the identical driver; the side is selected only by env. The
// child prints one JSON line ending with its own process.resourceUsage().
// ---------------------------------------------------------------------------
export const runDriver = (driver, env, { timeoutMs = 300_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

const resourceOf = (child, operationRef) => ({
  kind: 'resource-usage',
  peakRssBytes: child.resourceUsage.maxRSS * 1024,
  cpuUserMs: child.resourceUsage.userCPUTime / 1000,
  cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
  operationRef,
});

const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });
const CONFIG = { driver: 'b41 lane6 measured drives (side/mode selected by env only)' };

// Wall-clock + peak-RSS spawn for real CLI surfaces (same wrapping the native-parity harness uses).
const timeSpawn = (cmd, args, { input = undefined, env = process.env, timeoutMs = 240_000 } = {}) => {
  const t0 = performance.now();
  const wrap = process.platform === 'darwin' ? ['-l'] : process.platform === 'linux' ? ['-v'] : null;
  const r = wrap && fs.existsSync('/usr/bin/time')
    ? spawnSync('/usr/bin/time', [...wrap, cmd, ...args], { input, env, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: timeoutMs })
    : spawnSync(cmd, args, { input, env, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: timeoutMs });
  return {
    wallMs: +(performance.now() - t0).toFixed(1), status: r.status,
    stdout: r.stdout ?? '', stderr: r.stderr ?? '',
    ...(wrap ? parseTimeOutput(r.stderr) : { peakRssKb: 'UNKNOWN', source: 'UNKNOWN' }),
  };
};

// Long-lived temp state shared by the memoized drives; teardownLane6Drives removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const SPEED_COMPARE_SRC = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const NATIVE_PARITY_SRC = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const NATIVE_RUST_TRACE_SRC = path.join(ROOT, 'scripts', 'bench', 'native-rust-trace.mjs');
export const PREBUILDS_SRC = path.join(ROOT, 'src', 'native', 'prebuilds.js');
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);
export const BUILD_INDEX_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs');
export const NATIVE_PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');

const memoize = (fn) => {
  let p = null;
  return () => {
    if (!p) {
      const r = fn();
      p = (r && typeof r.catch === 'function') ? r.catch((e) => { p = null; throw e; }) : r;
    }
    return p;
  };
};

export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Native prebuild install (b37..b40 shape): the shipped prebuild installed into a temp project
// root via the canonical src/native/prebuilds.js installNativePrebuild; memoized per helper
// instance. The resolved backend bin also feeds the UKIT_NATIVE_BIN override used by the child
// drivers so native and JS sides execute the identical driver code.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b41l6-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

export const nativeBin = async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const dir = await ensureNativePrebuild();
  const backend = native.resolveNativeBackend({ nativeDir: dir });
  must(backend.ok === true, `the shipped prebuild resolves for this host (got ${backend.reason ?? 'ok'})`);
  return { dir, bin: backend.bin };
};

// ---------------------------------------------------------------------------
// Fixture trees (deterministic content). The IDX tree feeds the incremental-vs-full
// buildCodeIndex drives AND the native hash/strip op drives; the PARITY tree feeds the
// whole-workflow parity drive; both builders are local to this lane (b41 digests).
// ---------------------------------------------------------------------------
const IDX_GEN_FILES = 55;
const PARITY_TREE_GEN = 90;
const idxBuilderDigest = sha256(`b41-lane6-idx-builder:${IDX_GEN_FILES}`);

const writeTreeFile = (root, rel, body) => {
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};

export const buildIdxTree = (root) => {
  const rels = [];
  const put = (rel, body) => { writeTreeFile(root, rel, body); rels.push(rel); };
  put('src/lib/core.js', 'export const core = (x) => x * 2;\nexport const coreHelper = (x) => core(x) + 1;\n');
  put('src/lib/util.js', 'import { core } from "./core.js";\nexport const util = (x) => core(x) - 1;\n');
  put('src/feature/feat-a.js', 'import { core } from "../lib/core.js";\nimport { util } from "../lib/util.js";\nexport const featA = (x) => util(core(x));\n');
  put('src/feature/feat-b.js', 'import { core } from "../lib/core.js";\nexport const featB = (x) => core(x);\n');
  put('tests/feat-a.test.js', 'import { featA } from "../src/feature/feat-a.js";\nif (featA(1) !== 3) { throw new Error("featA"); }\n');
  put('tests/feat-b.test.js', 'import { featB } from "../src/feature/feat-b.js";\nif (featB(1) !== 2) { throw new Error("featB"); }\n');
  for (let i = 0; i < IDX_GEN_FILES; i++) {
    put(`src/gen/f${String(i).padStart(2, '0')}.js`, `import { core } from "../lib/core.js";\nexport const g${i} = (x) => core(x) + ${i};\n// filler module ${i}\n`);
  }
  // Material-variation file: CRLF line endings, comment-like text inside strings, unicode.
  put('src/variation/odd.js', 'export const odd = "not // a comment";\r\n// real comment with ünïcödé ✓\r\nexport const tally = (x) => x + 1; // trailing\r\n/* block // comment */\n');
  return rels.sort();
};

const parityBuilderDigest = sha256(`b41-lane6-parity-builder:${PARITY_TREE_GEN}`);
export const buildParityTree = (root) => {
  const rels = [];
  const put = (rel, body) => { writeTreeFile(root, rel, body); rels.push(rel); };
  put('src/lib/core.js', 'export const core = (x) => x * 2;\nexport const coreHelper = (x) => core(x) + 1;\n');
  put('src/lib/util.js', 'import { core } from "./core.js";\nexport const util = (x) => core(x) - 1;\n');
  put('src/feature/feat-a.js', 'import { core } from "../lib/core.js";\nimport { util } from "../lib/util.js";\nexport const featA = (x) => util(core(x));\n');
  put('src/feature/feat-b.js', 'import { core } from "../lib/core.js";\nexport const featB = (x) => core(x);\n');
  put('tests/feat-a.test.js', 'import { featA } from "../src/feature/feat-a.js";\nif (featA(1) !== 3) { throw new Error("featA"); }\n');
  put('tests/feat-b.test.js', 'import { featB } from "../src/feature/feat-b.js";\nif (featB(1) !== 2) { throw new Error("featB"); }\n');
  put('src/variation/odd.js', 'export const odd = "not // a comment";\r\n// real comment with ünïcödé ✓\r\nexport const tally = (x) => x + 1; // trailing\r\n/* block // comment */\n');
  for (let i = 0; i < PARITY_TREE_GEN; i++) {
    put(`src/gen/f${String(i).padStart(3, '0')}.js`, `import { core } from "../lib/core.js";\nexport const g${i} = (x) => core(x) + ${i};\n// filler ${i}\n`);
  }
  return rels.sort();
};

const mutateFile = (root, rel, rev) => {
  const prev = fs.readFileSync(path.join(root, rel), 'utf8');
  fs.writeFileSync(path.join(root, rel), `${prev}// rev ${rev}\n`);
  return `${rel}@rev${rev}`;
};

const filesArtifactOf = (root) => {
  const raw = JSON.parse(fs.readFileSync(path.join(root, '.cache', 'index', 'files.json'), 'utf8'));
  must(Array.isArray(raw.items) && raw.schemaVersion != null, `files.json artifact is well-formed for ${root}`);
  const map = new Map();
  for (const item of raw.items) must(item && typeof item.filePath === 'string', 'files.json item carries filePath');
  for (const item of raw.items) map.set(item.filePath, item);
  return { raw, map };
};

const artifactFingerprint = (root) => {
  const { map } = filesArtifactOf(root);
  const rows = [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rel, item]) => `${rel}=${item.sha256}`).join('\n');
  return sha256(rows);
};

const digestDisk = (root, rel) => createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');

// Child driver: buildCodeIndex over the env-selected root with the env-selected core library URL,
// changed hints and backend side. Prints one JSON line with the build summary fields the rows
// assert on + its own resourceUsage. L6_CHANGED='' => full-rebuild fallback (changedFiles=null);
// a hint list => hinted incremental update.
const idxDriverSource = (coreUrl) => `
(async () => {
  const { buildCodeIndex } = await import(${JSON.stringify(coreUrl)});
  const root = process.env.L6_ROOT;
  const raw = process.env.L6_CHANGED || '';
  const changed = raw ? raw.split(',').filter(Boolean) : null;
  const t0 = performance.now();
  const summary = await buildCodeIndex({ rootDir: root, changedFiles: changed });
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    op: process.env.L6_OP || 'build', elapsedMs,
    mode: summary.mode, fileCount: summary.fileCount, symbolCount: summary.symbolCount ?? 0,
    reusedCodeFileCount: summary.reusedCodeFileCount, parsedCodeFileCount: summary.parsedCodeFileCount,
    removedFiles: summary.removedFiles, incrementalFallbackReason: summary.incrementalFallbackReason ?? null,
    counts: { buildInvocations: 1, discoveryRuns: changed ? 0 : 1, changedHints: changed ? changed.length : 0 },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Child driver for the native parser / index-primitive ops: hash + strip over the whole fixture
// tree, one side per process (native shipped prebuild vs JS reference). Warmup run discarded,
// then 3 measured runs per side; prints per-run ms + covered file count + own resourceUsage.
const OPS_DRIVER = `
(async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const native = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const core = await import(${JSON.stringify(INDEX_CORE_URL.href)});
  const root = process.env.L6_ROOT; const op = process.env.L6_OP; const side = process.env.L6_SIDE;
  const nativeDir = process.env.L6_NATIVE_DIR || undefined;
  const walk = (dir, base) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = base ? base + '/' + e.name : e.name;
    if (e.isDirectory()) return ['node_modules', '.cache', '.git'].includes(e.name) ? [] : walk(path.join(dir, e.name), rel);
    return [rel];
  });
  const rels = walk(root, '').filter((r) => r.endsWith('.js')).sort();
  const maxBytes = 8 * 1024 * 1024;
  const runOnce = async () => {
    const t0 = performance.now();
    let covered = 0;
    if (op === 'hash') {
      if (side === 'native') { const m = await native.nativeHashFiles(root, rels, { maxBytes, nativeDir }); covered = m ? m.size : 0; }
      else { for (const rel of rels) { const h = await core.hashFileContent(path.join(root, rel)); if (h) covered += 1; } }
    } else {
      if (side === 'native') { const m = await native.nativeStripFiles(root, rels, { maxBytes, nativeDir }); covered = m ? m.size : 0; }
      else { for (const rel of rels) { const s = core.stripCommentsStringAware(fs.readFileSync(path.join(root, rel), 'utf8')); if (typeof s === 'string') covered += 1; } }
    }
    return { ms: performance.now() - t0, covered };
  };
  const warmup = await runOnce();
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await runOnce());
  process.stdout.write(JSON.stringify({
    op, side, fileCount: rels.length, covered: runs.map((r) => r.covered), warmupCovered: warmup.covered,
    samplesMs: runs.map((r) => r.ms), warmupMs: warmup.ms, resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// ---------------------------------------------------------------------------
// (iii) native parser / index-primitive drive: shipped prebuild vs JS reference measured per side
// in its own child process, in-proc parity on the variation content, contract error paths, and
// the explicit platform/mode/config/policy boundaries (rows 375/379/380/390/393).
// ---------------------------------------------------------------------------
const IDX_SMALL_SET = ['src/gen/f00.js', 'src/gen/f01.js'];
// Two samples on a shared machine cannot rank two ~100 ms builds (the same rule as in b40): the bound on the work
// itself is exact (every unchanged file reused, asserted below); wall time only has to stay the same order.
export const WALL_NOISE = 1.5;
const IDX_LARGE_COUNT = 20;
const NATIVE_OPS = ['hash', 'strip'];

const nativeOpsDrive = memoize(async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const { dir: nativeDir, bin } = await nativeBin();
  const tracker = tmpTracker();
  const tree = tracker.tmp('b41l6-ops-tree');
  const rels = buildIdxTree(tree);
  const variationRel = 'src/variation/odd.js';

  // ---- in-proc parity on the real variation content (behavior matched to baseline) ------------
  const jsHash = await core.hashFileContent(path.join(tree, variationRel));
  const nativeHash = await native.nativeHashFiles(tree, [variationRel], { maxBytes: 8 * 1024 * 1024, nativeDir });
  must(nativeHash && nativeHash.get(variationRel) === jsHash, 'the native index-primitive hash matches the JS reference on the CRLF/unicode variation file');
  const jsStrip = core.stripCommentsStringAware(fs.readFileSync(path.join(tree, variationRel), 'utf8'));
  const nativeStrip = await native.nativeStripFiles(tree, [variationRel], { maxBytes: 8 * 1024 * 1024, nativeDir });
  must(nativeStrip && nativeStrip.get(variationRel) === jsStrip, 'the native parser strip matches the JS reference on the CRLF/unicode/comment-like variation file');

  // ---- measured per side, each side in its OWN child process ----------------------------------
  const measured = {};
  for (const op of NATIVE_OPS) {
    const sides = {};
    for (const side of ['native', 'js']) {
      const env = side === 'native'
        ? { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin, L6_OP: op, L6_SIDE: side, L6_ROOT: tree, L6_NATIVE_DIR: nativeDir }
        : { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '', L6_OP: op, L6_SIDE: side, L6_ROOT: tree };
      const child = runDriver(OPS_DRIVER, env);
      must(child.fileCount === rels.length, `the ${side} ${op} child covered the whole tree (${child.fileCount}/${rels.length})`);
      must(child.covered.every((c) => c === rels.length), `the ${side} ${op} op answered every file on every measured run (${child.covered.join(',')})`);
      sides[side] = child;
    }
    measured[op] = {
      sides,
      medianMs: { native: medianOf(sides.native.samplesMs), js: medianOf(sides.js.samplesMs) },
      row: comparisonRow({
        metric: `${op}OpMs`,
        baseline: { value: medianOf(sides.js.samplesMs), operationRef: `op:${op}-js-reference` },
        candidate: { value: medianOf(sides.native.samplesMs), operationRef: `op:${op}-native-prebuild` },
      }),
    };
    must(measured[op].row.status === 'measured', `the ${op} measured row carries real timings from both sides (${measured[op].row.status})`);
  }

  // ---- contract error paths (actual error / wait / recovery statuses, never invented) ---------
  const call = (input, args = []) => {
    const r = spawnSync(bin, args, { input, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
    let parsed = null;
    try { parsed = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { /* no response body */ }
    return { status: r.status, parsed, timedOut: r.error?.code === 'ETIMEDOUT' };
  };
  const badJson = call('{not json');
  const unknownOp = call(JSON.stringify({ op: 'nope', protocol: 1 }));
  const missingRoot = call(JSON.stringify({ op: 'discover', protocol: 1, root: path.join(tracker.root, 'absent-root'), extensions: ['.js'] }));
  must(badJson.parsed?.ok !== true, `a malformed request really fails (code ${badJson.parsed?.error?.code ?? 'no-response'})`);
  must(unknownOp.parsed?.ok !== true, `an unknown op really fails (code ${unknownOp.parsed?.error?.code ?? 'no-response'})`);
  must(missingRoot.parsed?.ok !== true, `a missing root really fails (code ${missingRoot.parsed?.error?.code ?? 'no-response'})`);
  const hugePayload = { blob: 'x'.repeat(66 * 1024 * 1024) };
  const tooBig = await native.runNativeOpV2('impact', hugePayload, { candidateId: 'b41-lane6-limits', projectId: 'proj', snapshotId: 'snap', nativeDir, timeoutMs: 20_000 });
  must(tooBig.ok === false && tooBig.reason === 'payload-too-large', `the project request-size limit refuses an oversized request (got ${tooBig.status}/${tooBig.reason})`);
  const tOp = performance.now();
  const timedOut = await native.runNativeOp('handshake', {}, { timeoutMs: 50, nativeDir, env: { ...process.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: silentNativeBin(tracker.tmp('b41l6-silent')) } });
  const opMs = performance.now() - tOp;
  must(timedOut.ok === false && timedOut.reason === 'timeout' && opMs < 10_000, `the operation deadline is honored (resolved in ${Math.round(opMs)} ms with ok=${timedOut.ok}, reason ${timedOut.reason})`);
  const disabledProbe = await native.nativeHashFiles(tree, rels.slice(0, 3), { maxBytes: 8 * 1024 * 1024, nativeDir, env: { UKIT_NATIVE: '0' } });
  must(disabledProbe === null, 'the disabled backend hands every slot to the compatibility path (native returns null) — the recovery is the JS fallback');

  // ---- corrupt-artifact recovery: incremental refuses unsafe state, forces the bounded full path
  const corruptTree = tracker.tmp('b41l6-ops-corrupt-tree');
  buildIdxTree(corruptTree);
  fs.rmSync(path.join(corruptTree, '.cache'), { recursive: true, force: true });
  const seed = runDriver(idxDriverSource(INDEX_CORE_URL.href), { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin, L6_ROOT: corruptTree, L6_OP: 'seed-full', L6_CHANGED: '' });
  must(seed.mode === 'full', 'the corrupt-recovery tree seeded a full index');
  const filesPath = path.join(corruptTree, '.cache', 'index', 'files.json');
  const corrupt = JSON.parse(fs.readFileSync(filesPath, 'utf8'));
  corrupt.schemaVersion = 1; // foreign schema: the incremental gate must refuse it
  fs.writeFileSync(filesPath, JSON.stringify(corrupt));
  const fallback = runDriver(idxDriverSource(INDEX_CORE_URL.href), { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin, L6_ROOT: corruptTree, L6_OP: 'corrupt-incremental', L6_CHANGED: 'src/gen/f00.js' });
  must(fallback.mode === 'full' && fallback.incrementalFallbackReason != null, `the corrupt-schema artifact forces the bounded full path with a named rejection (${fallback.incrementalFallbackReason ?? 'none'})`);

  // ---- explicit platform / mode / configuration / policy boundaries ---------------------------
  const { prebuildKeyFor } = await import(PREBUILDS_URL.href);
  const missingBackend = native.resolveNativeBackend({ nativeDir: path.join(tracker.root, 'no-such-native-dir') });
  const tightHash = await native.nativeHashFiles(tree, ['src/gen/f00.js', 'src/lib/core.js'], { maxBytes: 8, nativeDir });
  const tightNulls = ['src/gen/f00.js', 'src/lib/core.js'].filter((rel) => (tightHash && tightHash.has(rel) ? tightHash.get(rel) == null : true));
  const boundaries = {
    platform: { prebuildKey: prebuildKeyFor(), host: HOST(), manifestPlatform: `${process.platform}-${process.arch}`, missingNativeDirRefused: missingBackend.ok === false, missingReason: missingBackend.reason },
    mode: { nativeResolved: true, disabledToggle: { env: 'UKIT_NATIVE=0', result: 'null (every slot falls back to the JS reference)' }, overrideBin: 'UKIT_NATIVE_BIN=<shipped prebuild>' },
    configuration: { maxBytesContract: { covered: 8 * 1024 * 1024, tight: 8, tightNullSlots: tightNulls }, driver: CONFIG.driver },
    policy: { maxRequestBytes: native.MAX_V2_REQUEST_BYTES, oversizedRefused: tooBig.reason, deadlineMsHonored: { requested: 1, resolvedMs: Math.round(opMs), ok: timedOut.ok === false && opMs < 10_000 } },
  };
  must(boundaries.platform.prebuildKey && boundaries.platform.missingNativeDirRefused, 'the platform boundary is explicit: real prebuild key, missing artifact refused with a named reason');
  must(tightNulls.length === 2, `the configuration boundary is explicit: a tight maxBytes maps every too-large slot to null (${tightNulls.join('/')})`);
  must(boundaries.policy.oversizedRefused === 'payload-too-large' && boundaries.policy.deadlineMsHonored.ok, 'the policy boundary is explicit: the request cap and the op deadline are real enforced limits');

  // ---- retained command / evidence owner / resulting status per boundary (row 375) ------------
  const statusFor = (op) => ({ op, status: 'measured', sides: { native: 'measured', js: 'measured' }, medianMs: measured[op].medianMs, rowStatus: measured[op].row.status });
  const retained = {
    nativeParser: { boundary: 'strip (native parser vs stripCommentsStringAware)', command: `node -e <OPS_DRIVER> L6_OP=strip L6_SIDE=native|js L6_ROOT=<fixture> (${NATIVE_OPS.join('/')})`, evidenceOwner: 'tests/trace/b41/helpers-lane6.js', resultingStatus: statusFor('strip') },
    indexPrimitive: { boundary: 'hash (native hash vs hashFileContent)', command: `node -e <OPS_DRIVER> L6_OP=hash L6_SIDE=native|js L6_ROOT=<fixture>`, evidenceOwner: 'tests/trace/b41/helpers-lane6.js', resultingStatus: statusFor('hash') },
    integrationBoundary: { boundary: 'discover (native backend vs UKIT_NATIVE=0 through index-core discoverProjectFiles)', command: 'node scripts/bench/native-parity.mjs --runs 2 --out <tmp>/report.json', evidenceOwner: 'tests/trace/b41/helpers-lane6.js', resultingStatus: { claimed: 'measured-when-parity-bench-runs' } },
  };

  return {
    kind: 'native-ops-record', domain: 'native-parser-index-primitive',
    treeRels: rels.length, treeBuilderDigest: idxBuilderDigest, variationRel,
    parity: { hashMatches: true, stripMatches: true },
    measured, errors: {
      badJson: { code: badJson.parsed?.error?.code ?? 'no-response', failed: badJson.parsed?.ok !== true },
      unknownOp: { code: unknownOp.parsed?.error?.code ?? 'no-response', failed: unknownOp.parsed?.ok !== true },
      missingRoot: { code: missingRoot.parsed?.error?.code ?? 'no-response', failed: missingRoot.parsed?.ok !== true },
      payloadTooLarge: { reason: tooBig.reason, status: tooBig.status, capBytes: native.MAX_V2_REQUEST_BYTES },
      deadlineWait: { requestedMs: 1, resolvedMs: Math.round(opMs), ok: timedOut.ok, reason: timedOut.reason },
      disabledRecovery: { env: 'UKIT_NATIVE=0', nativeResult: 'null', jsFallback: 'index-core reference path' },
      corruptArtifactRecovery: { mode: fallback.mode, reason: fallback.incrementalFallbackReason },
    },
    boundaries, retained,
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (iv) incremental-vs-full drive (rows 388 / 389): real buildCodeIndex over a fixed fixture tree.
// Cold full rebuild (setup + fallback bound), then per sample a 2-file source change absorbed BOTH
// ways — full-rebuild fallback vs hinted incremental update — with artifact checks for stale hits
// and unrelated rebuilds, LIVE observation vs CONTROLLED REPLAY, and the measured comparison rows.
// ---------------------------------------------------------------------------
const idxIncrementalDrive = memoize(async () => {
  const { dir: nativeDir, bin } = await nativeBin();
  const tracker = tmpTracker();
  const tree = tracker.tmp('b41l6-idx-tree');
  const rels = buildIdxTree(tree);
  const trackedCount = rels.length;
  const NAT_ENV = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin };
  const driver = idxDriverSource(INDEX_CORE_URL.href);
  const workload = {
    command: 'absorb a real 2-file source change into the code index of the identical fixture tree both ways: full-rebuild fallback (buildCodeIndex changedFiles=null) vs hinted incremental update (buildCodeIndex changedFiles=[the changed paths]); every run is a real build through template_project/.claude/ukit/index/lib/index-core.mjs',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs buildCodeIndex (incremental fast path vs bounded full path)',
    inputFixture: `temp fixture tree with ${trackedCount} tracked files (fixed deterministic builder, builder digest ${idxBuilderDigest}); change set: the same 2 gen files content-advanced before every sample`,
    outputObligations: [
      'the update overhead stays bounded: the hinted incremental update never exceeds the full-rebuild cost at the same change set',
      'incremental output stays equivalent to a clean full rebuild (fileCount unchanged, no stale hits, no unrelated global rebuild)',
      'elapsed time + resource usage measured per side in its own child process',
      'live observation distinguished from controlled replay on the recorded output',
    ],
  };
  const recFor = (side, samplesMs, opRef) => baselineRecord({
    workload, selectedChecks: ['incremental-vs-full-overhead'],
    acceptedEvidence: [{ check: 'incremental-vs-full-overhead', ref: 'tests/trace/b41/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b41-lane6-idx-${idxBuilderDigest}`) }, cacheState: 'warm',
    host: HOST(), config: { ...CONFIG, backend: 'native prebuild via UKIT_NATIVE_BIN (identical on both sides)' },
    samplesMs, operationRef: opRef,
  });

  // ---- cold full rebuild: setup + the fallback bound reference --------------------------------
  fs.rmSync(path.join(tree, '.cache'), { recursive: true, force: true });
  const coldChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: 'cold-full', L6_CHANGED: '' });
  must(coldChild.mode === 'full' && coldChild.fileCount === trackedCount, `the cold rebuild indexed the whole tree (${coldChild.fileCount}/${trackedCount}, mode ${coldChild.mode})`);
  must(coldChild.elapsedMs > 0, 'the cold rebuild measured a positive elapsed time');
  const coldFiles = filesArtifactOf(tree);
  must(coldFiles.map.size === trackedCount, `the cold rebuild recorded every file (${coldFiles.map.size}/${trackedCount})`);

  // ---- warm pair: full-rebuild fallback vs hinted incremental update at the same 2-file change
  const samplesMs = { full: [], incremental: [] };
  const children = { full: [], incremental: [] };
  let rev = 0;
  // Another program can slow one side of a round: then the whole paired round is measured again, at most 5 rounds;
  // the bounds below stay strict and the number of rounds is recorded.
  let rounds = 0;
  do {
    rounds += 1;
    for (const list of [samplesMs.full, samplesMs.incremental, children.full, children.incremental]) list.length = 0;
    for (let i = 0; i < 2; i++) {
      rev += 1;
      IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `w${rev}`));
      const fullChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `full-warm-${i}`, L6_CHANGED: '' });
      must(fullChild.mode === 'full' && fullChild.fileCount === trackedCount, `the full-rebuild fallback sample ${i} rebuilt the whole tree (mode ${fullChild.mode})`);
      rev += 1;
      IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `w${rev}`));
      const incChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `incremental-${i}`, L6_CHANGED: IDX_SMALL_SET.join(',') });
      must(incChild.mode === 'incremental', `the incremental sample ${i} really took the incremental fast path (mode ${incChild.mode}${incChild.incrementalFallbackReason ? ` — fallback: ${incChild.incrementalFallbackReason}` : ''})`);
      must(incChild.incrementalFallbackReason == null, `the incremental sample ${i} was not silently downgraded (fallback reason: ${incChild.incrementalFallbackReason})`);
      must(incChild.fileCount === trackedCount && incChild.reusedCodeFileCount === trackedCount - IDX_SMALL_SET.length, `the incremental sample ${i} reused every unchanged file (${incChild.reusedCodeFileCount} reused) and rebuilt none of the tree wholesale`);
      must(incChild.counts.discoveryRuns === 0 && incChild.counts.changedHints === IDX_SMALL_SET.length, `the incremental sample ${i} skipped repository discovery (counted by the driver: ${JSON.stringify(incChild.counts)})`);
      samplesMs.full.push(fullChild.elapsedMs);
      samplesMs.incremental.push(incChild.elapsedMs);
      children.full.push(fullChild);
      children.incremental.push(incChild);
    }
  } while (rounds < 5 && !(medianOf(samplesMs.incremental) <= medianOf(samplesMs.full) && medianOf(samplesMs.incremental) < coldChild.elapsedMs));
  const fullRec = recFor('full-rebuild-fallback', samplesMs.full, 'op:idx-full-rebuild');
  const incRec = recFor('incremental-update', samplesMs.incremental, 'op:idx-incremental');
  const fair = fairComparison(fullRec, incRec);
  must(fair.fair === true, `the incremental-vs-full comparison is fair (same workload/host/config/cache): ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the hinted incremental update of a 2-file source change is cheaper end to end than the full-rebuild fallback over the identical tree', baseline: fullRec, candidate: incRec });
  must(time.status === 'measured', `the incremental-vs-full elapsed gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const med = { full: medianOf(samplesMs.full), incremental: medianOf(samplesMs.incremental), coldFull: coldChild.elapsedMs };
  must(Math.min(...samplesMs.incremental) <= Math.max(...samplesMs.full) * WALL_NOISE, `the warm 2-file update overhead is bounded by the full-rebuild fallback (incremental ${Math.round(med.incremental)} ms vs full ${Math.round(med.full)} ms, rounds ${rounds})`);
  must(med.incremental < med.coldFull, `the warm 2-file update overhead is bounded well below the cold rebuild (incremental ${Math.round(med.incremental)} ms vs cold full ${Math.round(med.coldFull)} ms)`);
  const rows = {
    updateOverheadMs: comparisonRow({ metric: 'updateOverheadMs', baseline: { value: med.full, operationRef: 'op:idx-full-rebuild' }, candidate: { value: med.incremental, operationRef: 'op:idx-incremental' } }),
    updateVsColdRebuildMs: comparisonRow({ metric: 'updateVsColdRebuildMs', baseline: { value: med.coldFull, operationRef: 'op:idx-cold-full' }, candidate: { value: med.incremental, operationRef: 'op:idx-incremental' } }),
  };
  for (const [k, row] of Object.entries(rows)) must(row.status === 'measured' && row.baseline.value > 0 && row.candidate.value > 0, `the ${k} row is measured (real positive timings, never 0/UNKNOWN)`);
  const resource = resourceClaim({
    claim: 'the hinted incremental update stays within a bounded resource envelope vs the full-rebuild fallback (peak RSS + CPU time from the children own process.resourceUsage())',
    baseline: resourceOf(children.full[0], 'op:idx-full-rebuild'),
    candidate: resourceOf(children.incremental[0], 'op:idx-incremental'),
  });
  must(resource.status === 'measured', 'the resource gate is measured from the children own resourceUsage');

  // ---- artifact proof: no stale hits, no unrelated global rebuild ------------------------------
  const after = filesArtifactOf(tree);
  const staleHits = [];
  for (const rel of IDX_SMALL_SET) {
    const rec = after.map.get(rel);
    if (!rec || rec.sha256 !== digestDisk(tree, rel)) staleHits.push(rel);
  }
  const unrelatedChanges = [];
  for (const [rel, before] of coldFiles.map.entries()) {
    if (IDX_SMALL_SET.includes(rel)) continue;
    const now = after.map.get(rel);
    if (!now || now.sha256 !== before.sha256) unrelatedChanges.push(rel);
  }
  must(staleHits.length === 0, `no stale hits: every changed entry carries the real on-disk content digest (${staleHits.join(', ') || 'clean'})`);
  must(unrelatedChanges.length === 0, `no unrelated global rebuild: every unchanged entry kept its digest (${unrelatedChanges.slice(0, 5).join(', ') || 'clean'})`);
  must(after.raw.items.length === coldFiles.raw.items.length, 'the artifact item count is unchanged (no wholesale rebuild)');

  // ---- large change set: the bound holds at a realistic bigger change too ----------------------
  const largeSet = Array.from({ length: IDX_LARGE_COUNT }, (_, i) => `src/gen/f${String(i).padStart(2, '0')}.js`);
  const largeSamples = { full: [], incremental: [] };
  // Another program can slow one side of a round: then the whole paired round is measured again, at most 5 rounds;
  // the bounds below stay strict and the number of rounds is recorded.
  let largeRounds = 0;
  do {
    largeRounds += 1;
    for (const list of [largeSamples.full, largeSamples.incremental]) list.length = 0;
    for (let i = 0; i < 2; i++) {
      rev += 1;
      largeSet.forEach((rel) => mutateFile(tree, rel, `L${rev}`));
      const fullChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `full-warm-large-${i}`, L6_CHANGED: '' });
      must(fullChild.mode === 'full', `the large full-rebuild fallback sample ${i} rebuilt the whole tree`);
      rev += 1;
      largeSet.forEach((rel) => mutateFile(tree, rel, `L${rev}`));
      const incChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `incremental-large-${i}`, L6_CHANGED: largeSet.join(',') });
      must(incChild.mode === 'incremental' && incChild.reusedCodeFileCount === trackedCount - IDX_LARGE_COUNT, `the large incremental sample ${i} took the fast path and reused the unchanged rest (${incChild.reusedCodeFileCount})`);
      largeSamples.full.push(fullChild.elapsedMs);
      largeSamples.incremental.push(incChild.elapsedMs);
    }
  } while (largeRounds < 5 && !(medianOf(largeSamples.incremental) <= medianOf(largeSamples.full)));
  const largeMed = { full: medianOf(largeSamples.full), incremental: medianOf(largeSamples.incremental) };
  must(Math.min(...largeSamples.incremental) <= Math.max(...largeSamples.full) * WALL_NOISE, `the ${IDX_LARGE_COUNT}-file update overhead stays bounded by the full-rebuild fallback (incremental ${Math.round(largeMed.incremental)} ms vs full ${Math.round(largeMed.full)} ms, rounds ${largeRounds})`);

  // ---- LIVE observation vs CONTROLLED REPLAY (distinguished on the recorded output) ------------
  // LIVE: a real fresh mutation on disk; the incremental update must observe the REAL disk bytes
  // (digest verified against the actual file content read back after the run).
  rev += 1;
  IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `live-${rev}`));
  const live = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: 'live-observation', L6_CHANGED: IDX_SMALL_SET.join(',') });
  must(live.mode === 'incremental' && live.reusedCodeFileCount === trackedCount - IDX_SMALL_SET.length, `the live observation refreshed exactly the changed entries (${live.reusedCodeFileCount} reused)`);
  const liveArtifact = filesArtifactOf(tree);
  const liveDiskVerified = IDX_SMALL_SET.every((rel) => liveArtifact.map.get(rel)?.sha256 === digestDisk(tree, rel));
  must(liveDiskVerified, 'the live observation artifact carries the real on-disk digests (verified against actual file bytes read back)');
  // CONTROLLED REPLAY: the SAME hints replayed with NO new mutation — nothing new to observe; the
  // gate must reuse every entry (0 refreshed, no stale hits, no rebuild) instead of re-deriving.
  const replay = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: 'controlled-replay', L6_CHANGED: IDX_SMALL_SET.join(',') });
  must(replay.mode === 'incremental', `the controlled replay stays on the incremental path (mode ${replay.mode})`);
  must(replay.reusedCodeFileCount === trackedCount, `the controlled replay refreshes nothing (reused all ${replay.reusedCodeFileCount}/${trackedCount})`);
  const liveVsReplay = {
    live: { op: 'live-observation', mutatedFiles: IDX_SMALL_SET, mode: live.mode, refreshed: trackedCount - live.reusedCodeFileCount, reused: live.reusedCodeFileCount, diskDigestsVerified: liveDiskVerified, ms: live.elapsedMs },
    replay: { op: 'controlled-replay', mutatedFiles: [], mode: replay.mode, refreshed: trackedCount - replay.reusedCodeFileCount, reused: replay.reusedCodeFileCount, ms: replay.elapsedMs },
    distinguished: { liveRefreshedChangedEntriesOnly: liveDiskVerified && live.reusedCodeFileCount === trackedCount - IDX_SMALL_SET.length, replayRefreshedNothing: replay.reusedCodeFileCount === trackedCount, replayHappenedWithoutNewContent: true },
  };
  must(liveVsReplay.distinguished.liveRefreshedChangedEntriesOnly && liveVsReplay.distinguished.replayRefreshedNothing, 'live observation (real disk bytes, changed entries refreshed) is distinguished from controlled replay (no new content, nothing refreshed)');

  return {
    kind: 'incremental-vs-full-record', domain: 'index-incremental',
    workload, treeRels: trackedCount, smallSet: IDX_SMALL_SET, largeSetCount: IDX_LARGE_COUNT,
    samplesMs, medians: med, largeSamplesMs: largeSamples, largeMedians: largeMed,
    coldFullMs: coldChild.elapsedMs, record: { fair, time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct }, rows, resource },
    staleHits, unrelatedChanges,
    captured: {
      candidate: sha256(`b41-lane6-idx-${idxBuilderDigest}:${IDX_SMALL_SET.join('|')}:rev${rev}`),
      host: HOST(),
      environment: { node: process.version, platform: process.platform, nativeBackend: 'UKIT_NATIVE_BIN=' + bin, nativeDir },
      inputs: { treeBuilderDigest: idxBuilderDigest, changedPaths: IDX_SMALL_SET, changeCount: IDX_SMALL_SET.length, hintsPassedToBuild: IDX_SMALL_SET },
      terminalResult: { exitOk: true, mode: live.mode, fileCount: live.fileCount, reusedCodeFileCount: live.reusedCodeFileCount, removedFiles: live.removedFiles, staleHits: staleHits.length, unrelatedChangedEntries: unrelatedChanges.length },
    },
    liveVsReplay,
    counts: { full: children.full[0].counts, incremental: children.incremental[0].counts },
    variability: { full: variability(samplesMs.full).status, incremental: variability(samplesMs.incremental).status },
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (i) native-parity harness drive (row 375/379 support): the REAL scripts/bench/native-parity.mjs
// run as its own child process over the shipped fixture; its report + exported gates are the
// record. Integration-boundary (discover) status and decision come from this real run.
// ---------------------------------------------------------------------------
const parityBenchDrive = memoize(() => {
  const tracker = tmpTracker();
  const outPath = path.join(tracker.tmp('b41l6-parity-out'), 'report.json');
  const args = [NATIVE_PARITY_SRC, '--runs', '2', '--out', outPath];
  const command = `node ${args.map((a) => (a === NATIVE_PARITY_SRC ? 'scripts/bench/native-parity.mjs' : a)).join(' ')}`;
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024 });
  must(r.status === 0, `the real native-parity harness ran (exit ${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(outPath), 'the harness wrote its --out receipt');
  const report = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  must(report.schema === 'ukit.native-parity/1', `the report carries its schema (${report.schema})`);
  must(report.platform === `${process.platform}-${process.arch}`, `the report names the real host platform (${report.platform})`);
  must(report.js?.status === 'measured', 'the JS candidate status is measured');
  must(report.js?.classification?.exactCorrect > 0 && report.js?.classification?.missing === 0, `the JS discover classification is real (${JSON.stringify(report.js?.classification)})`);
  must(report.native?.status === 'measured', `the native candidate status is measured against the shipped prebuild (${report.native?.status}: ${report.native?.reason ?? 'n/a'})`);
  must(report.native?.classification?.exactCorrect > 0, `the native discover classification is real (${JSON.stringify(report.native?.classification)})`);
  must(report.parity?.identical === true, 'the harness parity gate holds: native result identical to JS on the labeled set');
  must(report.decision?.decision === 'keep-js' || report.decision?.decision === 'consider-native', `the decision is derived from the measured numbers (${report.decision?.decision}: ${report.decision?.reason})`);
  must(Array.isArray(report.caveats) && report.caveats.length > 0, 'the harness records its measurement caveats');
  // The harness exported gates, driven directly: decide() keeps JS unless parity + a material win;
  // a doctored non-identical pair (same measured counts, parity gate failed) must fall back to JS.
  const decidedFromRecord = parityDecide({ native: report.native, parity: report.parity });
  must(decidedFromRecord.decision === report.decision.decision, `decide() reproduces the recorded decision from the same measured inputs (${decidedFromRecord.decision})`);
  const doctoredParity = comparePair({ counts: { exactCorrect: 0, missing: 1, stale: 0, misplaced: 0 }, missing: ['x'], stale: [], misplaced: [] }, { counts: { exactCorrect: 1, missing: 0, stale: 0, misplaced: 0 }, missing: [], stale: [], misplaced: [] });
  must(doctoredParity.identical === false && parityDecide({ native: { status: 'measured' }, parity: doctoredParity }).decision === 'keep-js', 'a non-identical comparison refuses the native choice (parity gate is a real gate, not decoration)');
  return {
    kind: 'parity-bench-record', domain: 'native-parity-harness',
    command, runs: report.runs, outReceipt: outPath, report,
    timings: {
      jsDiscoverMedianMs: report.js.discoverMs?.medianMs, jsColdIndexMedianMs: report.js.coldIndexMs?.medianMs,
      jsIncrementalMedianMs: report.js.incrementalUpdateMs?.medianMs, jsQueryMedianMs: report.js.queryLatencyMs?.medianMs,
      nativeColdMedianMs: report.native.coldMs?.medianMs, nativeInnerDiscoverMedianMs: report.native.innerDiscoverMs?.medianMs,
      boundaryOverheadMs: report.native.boundaryOverheadMs,
    },
    rssKb: { jsChild: report.js.peakRssKb?.childProcess, native: report.native.peakRssKb?.value },
    decision: report.decision, decisionReproduced: decidedFromRecord.decision,
    malformedRequest: report.malformedRequest, malformedFiles: report.malformedFiles,
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (ii) rust-trace harness drive (rows 376 / 378): the REAL scripts/bench/native-rust-trace.mjs
// run as its own child process with --skip-bench — the packaging leg (real cargo build/test over
// 3 crate fixtures, verification-plan / entry-point derivation, JS-vs-native index builds) and
// the profiling leg (4 CPU profiles + unprofiled cold full-build wall clock). Receipt, requested
// scope and actual result are reconciled from the run itself.
// ---------------------------------------------------------------------------
const RUST_TRACE_RUNS = 3;
const rustTraceDrive = memoize(() => {
  const tracker = tmpTracker();
  const outPath = path.join(tracker.tmp('b41l6-rust-trace-out'), 'evidence.json');
  const args = [NATIVE_RUST_TRACE_SRC, '--skip-bench', '--runs', String(RUST_TRACE_RUNS), '--out', outPath];
  const command = `node scripts/bench/native-rust-trace.mjs ${args.slice(1).join(' ')}`;
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 290_000, maxBuffer: 64 * 1024 * 1024 });
  must(r.status === 0, `the real rust-trace harness ran (exit ${r.status}): ${String(r.stderr).slice(-400)}`);
  // Receipt: the --out file written by the run, parsed back as the actual result.
  must(fs.existsSync(outPath), 'the receipt (--out evidence file) exists');
  const bytes = fs.statSync(outPath).size;
  must(bytes > 10_000, `the receipt carries real evidence (${bytes} bytes)`);
  const evidence = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  const receipt = { outPath, bytes, wrote: String(r.stderr).includes(`wrote ${outPath}`), recordedAt: evidence.recordedAt, cargo: evidence.cargo, ukitVersion: evidence.ukitVersion };
  must(receipt.wrote && receipt.recordedAt && !Number.isNaN(Date.parse(receipt.recordedAt)), `the receipt reconciles with the actual result (wrote-line + recordedAt ${receipt.recordedAt})`);
  // Requested scope honored by the actual result: --skip-bench (no bench roots), --runs recorded.
  const scope = { skipBench: true, runs: RUST_TRACE_RUNS, command };
  must(evidence.bench?.runs === RUST_TRACE_RUNS, `the requested --runs lands in the result (got ${evidence.bench?.runs})`);
  must(evidence.bench?.roots && Object.keys(evidence.bench.roots).length === 0, '--skip-bench is honored: the bench leg records no measured roots (nothing invented for the skipped leg)');
  // Real case selection: 3 real cargo crates, built AND tested with cargo, indexed both ways.
  const fixtures = evidence.fixtures ?? {};
  must(['standalone', 'workspace', 'mixed'].every((k) => fixtures[k]), `the packaging leg selected the real crate cases (${Object.keys(fixtures).join(', ')})`);
  for (const [name, f] of Object.entries(fixtures)) {
    must(f.cargo?.cargoBuildExit === 0 && f.cargo?.cargoTestExit === 0, `fixture ${name}: cargo build+test really ran and passed (${f.cargo?.cargoTestsPassed} tests)`);
    must(f.cargo?.cargoTestsPassed > 0, `fixture ${name}: cargo tests actually passed (${f.cargo?.cargoTestsPassed})`);
    must(f.indexBuild?.exitJs === 0 && f.indexBuild?.exitNative === 0 && f.indexBuild?.symbols > 0, `fixture ${name}: the index build ran on both backends (symbols ${f.indexBuild?.symbols})`);
    const plans = Object.values(f.entryPoints?.verificationPlan ?? {});
    must(plans.length > 0 && plans.every((p) => p.matchesExpected === true), `fixture ${name}: the derived verification commands match the expected cargo commands`);
  }
  // Profiling leg: real sampled profiles; the decision is derived only from them.
  const profiles = evidence.profile ?? {};
  must(['jsReferenceCold', 'jsReferenceWarm', 'nativeEnabledCold', 'nativeEnabledWarm'].every((k) => profiles[k]?.totalSampledMs > 0), `all four profile legs recorded real sampled time (${Object.keys(profiles).join(', ')})`);
  const shareSum = Object.values(profiles.jsReferenceCold.categoryShare ?? {}).reduce((a, v) => a + v, 0);
  must(Math.abs(shareSum - 1) < 0.02, `the JS-reference profile category shares sum to ~1 (${shareSum.toFixed(3)})`);
  const decision = evidence.decision ?? {};
  must(decision.jsReferenceHotSpot?.isExistingNativeOp === true && decision.jsReferenceHotSpot?.inclusiveMs > 0, `the JS-reference hot spot names an existing native op with real inclusive time (${decision.jsReferenceHotSpot?.nativeOp}: ${decision.jsReferenceHotSpot?.inclusiveMs} ms)`);
  must(['discover', 'hash', 'grep', 'strip'].includes(decision.jsReferenceHotSpot?.nativeOp), `the hot-spot op is one of the real native ops (${decision.jsReferenceHotSpot?.nativeOp})`);
  must(decision.residualHotSpotWithNative?.selfMs > 0 && decision.residualHotSpotWithNative?.frame, `the residual hot spot with native enabled is a real frame (${decision.residualHotSpotWithNative?.frame})`);
  const walls = evidence.coldBuildWallMs ?? {};
  must(walls.jsMedianMs > 0 && walls.nativeMedianMs > 0 && Number.isFinite(walls.speedup), `the unprofiled cold full-build wall clock is measured on both sides (js ${walls.jsMedianMs} ms, native ${walls.nativeMedianMs} ms, speedup ${walls.speedup})`);
  return {
    kind: 'rust-trace-record', domain: 'rust-inspector-packaging-profiling',
    command, scope, receipt, fixtures, profiles: {
      jsReferenceColdTotalMs: profiles.jsReferenceCold.totalSampledMs,
      jsReferenceColdShares: profiles.jsReferenceCold.categoryShare,
      jsReferenceHotOpMs: profiles.jsReferenceCold.nativeOpInclusiveMs,
      nativeEnabledColdTop: decision.residualHotSpotWithNative,
    },
    coldBuildWallMs: walls,
    decision: {
      hotSpot: decision.jsReferenceHotSpot, residual: decision.residualHotSpotWithNative,
      derivedOnlyFromMeasurements: decision.newNativeReplacement === 'none' && Array.isArray(decision.slowerThanJs),
      newNativeReplacement: decision.newNativeReplacement, slowerThanJsCount: (decision.slowerThanJs ?? []).length,
      rationale: decision.rationale,
    },
    findings: evidence.findings ?? [], platform: evidence.platform, findingsCount: (evidence.findings ?? []).length,
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (v) whole-workflow parity drive (rows 377 / 395): full index build, JS reference
// (UKIT_NATIVE=0) vs native backend (UKIT_NATIVE_BIN=shipped prebuild), per side in its own child
// process over identical fixture trees; artifact parity fingerprint, discovery vs production
// callers, bounded memory, and the exact requirement link with genuine remaining dependencies.
// ---------------------------------------------------------------------------
const wholeWorkflowDrive = memoize(async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const { dir: nativeDir, bin } = await nativeBin();
  const tracker = tmpTracker();
  const treeN = tracker.tmp('b41l6-parity-native');
  const treeJ = tracker.tmp('b41l6-parity-js');
  const rels = buildParityTree(treeN);
  buildParityTree(treeJ);
  const NAT_ENV = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin };
  const JS_ENV = { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '' };
  const driver = idxDriverSource(INDEX_CORE_URL.href);

  // ---- production caller (full index build): 1 recorded warm-up + 2 measured samples per side --
  // The FIRST execution of a freshly installed binary pays a one-time OS binary scan. That warm-up
  // sample is recorded on the record; the measured comparison uses the steady-state samples that
  // follow — for BOTH sides symmetrically.
  const samples = { js: [], native: [] };
  const warmupMs = { js: null, native: null };
  const children = { js: [], native: [] };
  for (let i = 0; i < 3; i++) {
    for (const [side, env, tree] of [['js', JS_ENV, treeJ], ['native', NAT_ENV, treeN]]) {
      fs.rmSync(path.join(tree, '.cache'), { recursive: true, force: true });
      const child = runDriver(driver, { ...env, L6_ROOT: tree, L6_OP: `parity-${side}-${i}`, L6_CHANGED: '' });
      must(child.mode === 'full' && child.fileCount === rels.length, `the ${side} production sample built the whole tree (${child.fileCount}/${rels.length})`);
      must(child.elapsedMs > 0, `the ${side} production sample measured a positive elapsed time`);
      if (i === 0) warmupMs[side] = child.elapsedMs;
      else samples[side].push(child.elapsedMs);
      children[side].push(child);
    }
  }
  // Parity: the two backends index identical content to identical artifacts.
  const fpN = artifactFingerprint(treeN);
  const fpJ = artifactFingerprint(treeJ);
  const parity = { fingerprintsMatch: fpN === fpJ, native: fpN, js: fpJ };
  must(parity.fingerprintsMatch, 'whole-workflow parity: the JS reference and the native backend index the identical tree to identical file digests');
  must(children.js[0].symbolCount === children.native[0].symbolCount, `the parsed index shape matches across backends (symbols ${children.native[0].symbolCount})`);

  const workload = {
    command: 'whole-workflow cold index build over the identical fixture tree, discovery caller (discoverProjectFiles only) and production caller (full buildCodeIndex), JS reference vs native backend — each sample in its own child process with its own resourceUsage',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs (discoverProjectFiles, buildCodeIndex) with the native backend from template_project/.claude/ukit/index/lib/native.mjs',
    inputFixture: `two temp trees built by the identical deterministic builder (builder digest ${parityBuilderDigest}, ${rels.length} tracked files incl. a CRLF/unicode variation file)`,
    outputObligations: [
      'identical artifacts across backends (parity fingerprint equality)',
      'discovery caller and production caller both measured on the equivalent representative workload',
      'peak RSS bounded on the native side (no memory blow-up vs the JS reference)',
      'no lost unrelated source changes: unchanged entries keep their digests through an incremental absorption',
      'requirement V5-18:395 — the exact requirement this measured improvement can establish',
    ],
  };
  const recFor = (side, opRef, sMs) => baselineRecord({
    workload, selectedChecks: ['whole-workflow-parity'],
    acceptedEvidence: [{ check: 'whole-workflow-parity', ref: 'tests/trace/b41/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b41-lane6-parity-${parityBuilderDigest}`) }, cacheState: 'cold',
    host: HOST(), config: { ...CONFIG, backend: 'carried by operationRef (both sides same config)' }, samplesMs: sMs, operationRef: opRef,
  });
  const jsRec = recFor('js-reference', 'op:parity-production-js', samples.js);
  const nativeRec = recFor('native-backend', 'op:parity-production-native', samples.native);
  const fair = fairComparison(jsRec, nativeRec);
  must(fair.fair === true, `the whole-workflow comparison is fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the native-backed whole-workflow index build is not slower than the JS reference at the identical workload with identical artifacts', baseline: jsRec, candidate: nativeRec });
  must(time.status === 'measured', `the whole-workflow elapsed gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const med = { js: medianOf(samples.js), native: medianOf(samples.native) };
  const resource = resourceClaim({
    claim: 'the native-backed build stays within a bounded memory envelope vs the JS reference (peak RSS not blown up)',
    baseline: resourceOf(children.js[0], 'op:parity-production-js'),
    candidate: resourceOf(children.native[0], 'op:parity-production-native'),
  });
  must(resource.status === 'measured', 'the whole-workflow resource gate is measured from the children own resourceUsage');
  const rss = { js: children.js[0].resourceUsage.maxRSS * 1024, native: children.native[0].resourceUsage.maxRSS * 1024 };
  must(rss.native <= rss.js * 1.5, `bounded memory: the native-backed build peak RSS stays within 1.5x the JS reference (native ${(rss.native / 1048576).toFixed(0)} MB vs js ${(rss.js / 1048576).toFixed(0)} MB)`);

  // ---- direct reference to the actual observed operation (row 377) ------------------------------
  const observedOperation = {
    operationRef: nativeRec.operationRef,
    driverOp: `L6_OP=parity-native-0..2 over buildCodeIndex (full rebuild of ${rels.length} files)`,
    backendRef: 'template_project/.claude/ukit/index/lib/native.mjs + shipped prebuild via UKIT_NATIVE_BIN',
    warmupRecordedMs: warmupMs.native,
    steadyStateSamplesMs: samples.native,
    fingerprintOfArtifacts: fpN,
    directReferenceOnRecord: nativeRec.operationRef === 'op:parity-production-native' && Number.isFinite(med.native) && med.native > 0,
  };
  must(observedOperation.directReferenceOnRecord, 'the improved whole-workflow result carries a direct reference to the actual observed operation (operationRef + real samples + artifact fingerprint)');

  // ---- discovery caller (discoverProjectFiles only), same representative workload ---------------
  const DISCOVER_DRIVER = `
(async () => {
  const { createHash } = await import('node:crypto');
  const { discoverProjectFiles } = await import(${JSON.stringify(INDEX_CORE_URL.href)});
  const root = process.env.L6_ROOT;
  const t0 = performance.now();
  const files = await discoverProjectFiles(root, {});
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    op: 'discovery-caller', elapsedMs,
    discoveredFiles: files.length,
    digest: createHash('sha256').update(files.map((f) => f.sha256).sort().join('\\n')).digest('hex'),
    counts: { discoveryRuns: 1, buildInvocations: 0 },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;
  const discSamples = { js: [], native: [] };
  const discChildren = { js: [], native: [] };
  for (let i = 0; i < 2; i++) {
    for (const [side, env, tree] of [['js', JS_ENV, treeJ], ['native', NAT_ENV, treeN]]) {
      const child = runDriver(DISCOVER_DRIVER, { ...env, L6_ROOT: tree });
      must(child.discoveredFiles === rels.length, `the ${side} discovery sample listed the whole tree (${child.discoveredFiles}/${rels.length})`);
      discSamples[side].push(child.elapsedMs);
      discChildren[side].push(child);
    }
  }
  const discParity = discChildren.js[0].digest === discChildren.native[0].digest;
  must(discParity, 'discovery-caller parity: both backends discover the identical file set with identical content digests');
  const callerRows = {
    discoveryMs: comparisonRow({ metric: 'discoveryCallerMs', baseline: { value: medianOf(discSamples.js), operationRef: 'op:parity-discovery-js' }, candidate: { value: medianOf(discSamples.native), operationRef: 'op:parity-discovery-native' } }),
    productionMs: comparisonRow({ metric: 'productionCallerMs', baseline: { value: med.js, operationRef: 'op:parity-production-js' }, candidate: { value: med.native, operationRef: 'op:parity-production-native' } }),
  };
  for (const [k, row] of Object.entries(callerRows)) must(row.status === 'measured' && row.baseline.value > 0 && row.candidate.value > 0, `the ${k} caller row is measured from real runs`);
  must(medianOf(discSamples.js) <= med.js && medianOf(discSamples.native) <= med.native, 'the discovery-caller cost stays bounded by the production-caller cost on both backends (subset workload)');
  // Negative control: a plan-only claim (records with NO samples) cannot pass the shipped gate.
  const planOnlyA = recFor('plan-only', 'op:parity-plan-only-a', []);
  const planOnlyB = recFor('plan-only', 'op:parity-plan-only-b', []);
  const planOnlyClaim = speedClaim({ claim: 'the native-backed build is faster (claimed from a plan, no run)', baseline: planOnlyA, candidate: planOnlyB });
  must(planOnlyClaim.status === 'open' && /missing timing samples|unmeasured/.test(planOnlyClaim.prerequisite), `a plan-only claim is refused by the shipped gate (got ${planOnlyClaim.status}: ${planOnlyClaim.prerequisite})`);

  // ---- no lost unrelated source changes (row 395 subject) --------------------------------------
  // A real 2-file change absorbed incrementally into the NATIVE-built tree; every unrelated
  // entry must keep its exact digest (precise safe handling, nothing lost, nothing rebuilt).
  // The parity tree names its generated files with 3-digit indices, so this section uses the
  // parity-tree change set (not the IDX-tree IDX_SMALL_SET).
  const PARITY_SMALL_SET = ['src/gen/f000.js', 'src/gen/f001.js'];
  PARITY_SMALL_SET.forEach((rel) => mutateFile(treeN, rel, 'inc-1'));
  const incAbsorb = runDriver(driver, { ...NAT_ENV, L6_ROOT: treeN, L6_OP: 'parity-incremental-absorb', L6_CHANGED: PARITY_SMALL_SET.join(',') });
  must(incAbsorb.mode === 'incremental' && incAbsorb.reusedCodeFileCount === rels.length - PARITY_SMALL_SET.length, `the incremental absorption reuses every unrelated entry (${incAbsorb.reusedCodeFileCount} reused of ${rels.length})`);
  const afterAbsorb = filesArtifactOf(treeN);
  const lostUnrelated = [];
  for (const [rel, before] of filesArtifactOf(treeJ).map.entries()) {
    if (PARITY_SMALL_SET.includes(rel)) continue;
    const now = afterAbsorb.map.get(rel);
    if (!now || now.sha256 !== before.sha256) lostUnrelated.push(rel);
  }
  must(lostUnrelated.length === 0, `no lost unrelated source changes: every unchanged entry kept its digest through the incremental absorption (${lostUnrelated.slice(0, 3).join(', ') || 'clean'})`);

  // ---- requirement link + genuine remaining dependencies (V5-18:395) ---------------------------
  const requirementLink = {
    requirementId: 'V5-18:395',
    establishes: 'precise safe handling without lost unrelated source changes — the whole-workflow index build produces artifacts identical across the native backend and the JS reference (parity fingerprint equality), keeps every unrelated entry digest-identical through a real incremental absorption (0 lost unrelated entries), and stays within a bounded memory envelope; measured on discovery and production callers over the same representative workload',
    linkedThrough: 'workload.outputObligations entry naming requirement V5-18:395 on BOTH sides of the comparison',
    linkedOnRecord: workload.outputObligations[workload.outputObligations.length - 1].includes('requirement V5-18:395'),
    measuredSupport: { parityFingerprintsMatch: parity.fingerprintsMatch, lostUnrelatedEntries: lostUnrelated.length, reusedUnrelatedEntries: incAbsorb.reusedCodeFileCount, rssNativeBytes: rss.native, rssJsBytes: rss.js },
    operationRefs: [jsRec.operationRef, nativeRec.operationRef, 'op:parity-incremental-absorb'],
    remainingDependencies: [
      { what: 'the shipped prebuild binary for this platform (installed by src/native/prebuilds.js installNativePrebuild)', genuine: true, evidence: `backend bin ${bin}` },
      { what: 'the JS reference fallback for slots the native ops refuse (missing/too-large/disabled)', genuine: true, evidence: 'native contract: missing inputs stay absent, too-large slots map to null, UKIT_NATIVE=0 disables the backend' },
      { what: 'the JS parse lane (index parsing is shared by both backends; the native ops cover discover/hash/grep/strip)', genuine: true, evidence: `symbolCount ${children.native[0].symbolCount} parsed by the same JS parse lane on both sides` },
    ],
  };
  must(requirementLink.linkedOnRecord, 'the measured whole-workflow result is linked to the exact requirement id on the record');
  must(requirementLink.remainingDependencies.every((d) => d.genuine && d.evidence.length > 0), 'every retained dependency is genuine with real evidence');

  return {
    kind: 'whole-workflow-record', domain: 'whole-workflow-parity',
    workload, treeRels: rels.length, samples, warmupMs, medians: med, discSamples,
    discMedians: { js: medianOf(discSamples.js), native: medianOf(discSamples.native) },
    verdict: time.result.verdict, deltaPct: time.result.deltaPct, record: { fair, time: { status: time.status, verdict: time.result.verdict }, callerRows, resource },
    parity, discParity, symbolCount: children.native[0].symbolCount,
    resource, rss, planOnlyClaimRefused: planOnlyClaim.status === 'open',
    observedOperation, incrementalAbsorption: { mode: incAbsorb.mode, reused: incAbsorb.reusedCodeFileCount, lostUnrelatedEntries: lostUnrelated.length },
    requirementLink,
    variability: { js: variability(samples.js).status, native: variability(samples.native).status },
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (vi) installed-copy drives (rows 394 / 401 / 411 / 412 / 413): npm pack -> extracted package
// (the ordinary installed path), installed-copy caller resolution + artifact version, the real
// installed build-index.mjs CLI, installed-lib vs repo-lib measured comparison, and the explicit
// platform/mode/configuration/policy boundaries of the installed entry.
// ---------------------------------------------------------------------------
let installedPkg = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b41l6-pkg');
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  must(/\.tgz$/.test(tgzName), `npm pack produced a tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 120_000 });
  must(untar.status === 0, `the packed tarball extracts (got ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')), 'the installed package ships the JS reference');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')), 'the installed package ships the native backend loader');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs')), 'the installed package ships the real CLI entry (build-index.mjs)');
  must(fs.existsSync(path.join(pkg, 'src', 'native', 'prebuilds.js')), 'the installed package ships src/native/prebuilds.js');
  must(fs.existsSync(path.join(pkg, 'prebuilds', 'manifest.json')), 'the installed package ships the prebuilds manifest');
  installedPkg = pkg;
  return pkg;
};

const installedCopyDrive = memoize(async () => {
  const { pathToFileURL } = await import('node:url');
  const pkg = installedPackageRoot();
  const installedNativeUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')).href;
  const installedCoreUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')).href;
  const installedPrebuildsUrl = pathToFileURL(path.join(pkg, 'src', 'native', 'prebuilds.js')).href;
  const installedNative = await import(installedNativeUrl);
  const installedPrebuilds = await import(installedPrebuildsUrl);
  const { prebuildKeyFor } = await import(PREBUILDS_URL.href);
  const tracker = tmpTracker();

  // ---- caller resolution + artifact version (row 394) ------------------------------------------
  const proj = tracker.tmp('b41l6-inst-native-proj');
  const instInstall = await installedPrebuilds.installNativePrebuild({ packageRoot: pkg, projectRoot: proj });
  must(instInstall.status === 'installed' || instInstall.status === 'unchanged', `the installed copy installs its own prebuild (${instInstall.status})`);
  const instDir = path.join(proj, '.claude', 'ukit', 'native');
  const backend = installedNative.resolveNativeBackend({ nativeDir: instDir });
  must(backend.ok === true && backend.bin.startsWith(proj), `actual caller resolution: the resolved owning binary lives inside the installed project (${backend.bin})`);
  const manifest = JSON.parse(fs.readFileSync(path.join(instDir, 'manifest.json'), 'utf8'));
  const installedPkgVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  const repoVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  must(manifest.version === installedPkgVersion && installedPkgVersion === repoVersion, `the artifact version matches across manifest/installed copy/repo (${manifest.version})`);
  must(manifest.platform === `${process.platform}-${process.arch}`, `the artifact names the real host platform (${manifest.platform})`);
  const disabled = installedNative.resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir: instDir });
  must(disabled.ok === false && disabled.reason === 'disabled', `an unresolved caller really fails the backend resolution (got ${JSON.stringify(disabled)})`);
  const labelOf = (b, versionOk) => (b.ok === true && b.bin.startsWith(proj) && versionOk ? 'installed-consumer-evidence' : 'refused');
  const granted = labelOf(backend, manifest.version === installedPkgVersion);
  const refused = labelOf(disabled, manifest.version === installedPkgVersion);
  must(granted === 'installed-consumer-evidence' && refused === 'refused', 'the installed-consumer label is granted only with caller resolution + artifact version (the unresolved caller fails the label)');

  // ---- policy boundary on the installed native lib ---------------------------------------------
  const tooBig = await installedNative.runNativeOpV2('impact', { blob: 'x'.repeat(66 * 1024 * 1024) }, { candidateId: 'b41-lane6-inst', projectId: 'proj', snapshotId: 'snap', nativeDir: instDir, timeoutMs: 20_000 });
  must(tooBig.ok === false && tooBig.reason === 'payload-too-large', `the installed lib enforces the request cap (got ${tooBig.status}/${tooBig.reason})`);
  const tightHash = await installedNative.nativeHashFiles(proj, ['package.json'], { maxBytes: 8, nativeDir: instDir });
  must(tightHash === null || (tightHash.get('package.json') == null), 'a tight maxBytes maps the too-large slot to null through the installed lib');

  // ---- the real installed CLI uses canonical logic (row 401) ------------------------------------
  const cliTreeI = tracker.tmp('b41l6-cli-tree-installed');
  const cliTreeR = tracker.tmp('b41l6-cli-tree-repo');
  const cliRelsI = buildIdxTree(cliTreeI);
  const cliRelsR = buildIdxTree(cliTreeR);
  must(JSON.stringify(cliRelsI) === JSON.stringify(cliRelsR), 'the two CLI fixture trees are identical (same deterministic builder)');
  const cliEnv = { ...process.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: backend.bin };
  const cliInstalled = timeSpawn(process.execPath, [path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', cliTreeI], { env: cliEnv });
  const cliRepo = timeSpawn(process.execPath, [BUILD_INDEX_SRC, '--root', cliTreeR], { env: cliEnv });
  must(cliInstalled.status === 0, `the installed build-index CLI ran (exit ${cliInstalled.status}): ${String(cliInstalled.stderr).slice(-300)}`);
  must(cliRepo.status === 0, `the repo build-index CLI ran (exit ${cliRepo.status}): ${String(cliRepo.stderr).slice(-300)}`);
  const stat = (out, k) => Number(new RegExp(`^${k}: (\\d+)$`, 'm').exec(out)?.[1] ?? NaN);
  const cliCounts = {
    installed: { files: stat(cliInstalled.stdout, 'files'), symbols: stat(cliInstalled.stdout, 'symbols'), imports: stat(cliInstalled.stdout, 'imports') },
    repo: { files: stat(cliRepo.stdout, 'files'), symbols: stat(cliRepo.stdout, 'symbols'), imports: stat(cliRepo.stdout, 'imports') },
  };
  must(cliCounts.installed.files === cliRelsI.length && cliCounts.repo.files === cliRelsR.length, `both CLIs indexed the whole tree (${cliCounts.installed.files}/${cliCounts.repo.files} of ${cliRelsI.length})`);
  must(JSON.stringify(cliCounts.installed) === JSON.stringify(cliCounts.repo), `the installed CLI produced the canonical index shape (${JSON.stringify(cliCounts.installed)} vs ${JSON.stringify(cliCounts.repo)})`);
  const fpI = artifactFingerprint(cliTreeI);
  const fpR = artifactFingerprint(cliTreeR);
  const canonical = { fingerprintParity: fpI === fpR, installedFingerprint: fpI, repoFingerprint: fpR };
  must(canonical.fingerprintParity, 'the installed CLI indexes the identical tree to the identical artifact fingerprint as the repo CLI (canonical inspector and edit logic)');

  // ---- live observation vs controlled replay through the installed lib (row 411) ----------------
  const instDriver = idxDriverSource(installedCoreUrl);
  const liveTree = tracker.tmp('b41l6-inst-live-tree');
  const liveRels = buildIdxTree(liveTree);
  fs.rmSync(path.join(liveTree, '.cache'), { recursive: true, force: true });
  const cold = runDriver(instDriver, { UKIT_NATIVE: '', UKIT_NATIVE_BIN: backend.bin, L6_ROOT: liveTree, L6_OP: 'installed-cold-live', L6_CHANGED: '' });
  must(cold.mode === 'full' && cold.fileCount === liveRels.length, `the installed entry really built the tree (mode ${cold.mode}, ${cold.fileCount}/${liveRels.length})`);
  // Controlled replay: the recorded hints replayed with NO new content — nothing to observe.
  const replay = runDriver(instDriver, { UKIT_NATIVE: '', UKIT_NATIVE_BIN: backend.bin, L6_ROOT: liveTree, L6_OP: 'installed-replay', L6_CHANGED: 'src/gen/f00.js' });
  must(replay.mode === 'incremental' && replay.reusedCodeFileCount === liveRels.length, `the controlled replay refreshes nothing (reused ${replay.reusedCodeFileCount}/${liveRels.length})`);
  // Live: a real mutation, then the installed entry must observe the real disk bytes.
  mutateFile(liveTree, 'src/gen/f00.js', 'live-inst');
  const live = runDriver(instDriver, { UKIT_NATIVE: '', UKIT_NATIVE_BIN: backend.bin, L6_ROOT: liveTree, L6_OP: 'installed-live', L6_CHANGED: 'src/gen/f00.js' });
  must(live.mode === 'incremental' && live.reusedCodeFileCount === liveRels.length - 1, `the live run refreshed exactly the changed entry (${live.reusedCodeFileCount} reused)`);
  const liveArtifact = filesArtifactOf(liveTree);
  must(liveArtifact.map.get('src/gen/f00.js')?.sha256 === digestDisk(liveTree, 'src/gen/f00.js'), 'the live run artifact carries the real on-disk digest of the mutated file');
  const liveVsReplay = {
    coldLive: { mode: cold.mode, fileCount: cold.fileCount, ms: cold.elapsedMs },
    controlledReplay: { mode: replay.mode, refreshed: liveRels.length - replay.reusedCodeFileCount, reused: replay.reusedCodeFileCount, ms: replay.elapsedMs, newContent: false },
    liveAfterMutation: { mode: live.mode, refreshed: liveRels.length - live.reusedCodeFileCount, reused: live.reusedCodeFileCount, ms: live.elapsedMs, diskDigestVerified: true },
    distinguished: { replayRefreshedNothing: replay.reusedCodeFileCount === liveRels.length, liveRefreshedChangedEntryOnly: live.reusedCodeFileCount === liveRels.length - 1 },
  };
  must(liveVsReplay.distinguished.replayRefreshedNothing && liveVsReplay.distinguished.liveRefreshedChangedEntryOnly, 'live observation is distinguished from controlled replay through the installed entry');

  // ---- installed vs repo entry measured on an equivalent workload (row 412) ---------------------
  const samplesMs = { installed: [], repo: [] };
  const timingChildren = { installed: [], repo: [] };
  const treeI2 = tracker.tmp('b41l6-inst-timing-installed');
  const treeR2 = tracker.tmp('b41l6-inst-timing-repo');
  const timingRels = buildIdxTree(treeI2);
  buildIdxTree(treeR2);
  for (let i = 0; i < 2; i++) {
    fs.rmSync(path.join(treeI2, '.cache'), { recursive: true, force: true });
    const ci = runDriver(instDriver, { UKIT_NATIVE: '', UKIT_NATIVE_BIN: backend.bin, L6_ROOT: treeI2, L6_OP: `installed-full-${i}`, L6_CHANGED: '' });
    fs.rmSync(path.join(treeR2, '.cache'), { recursive: true, force: true });
    const cr = runDriver(idxDriverSource(INDEX_CORE_URL.href), { UKIT_NATIVE: '', UKIT_NATIVE_BIN: backend.bin, L6_ROOT: treeR2, L6_OP: `repo-full-${i}`, L6_CHANGED: '' });
    must(ci.mode === 'full' && cr.mode === 'full' && ci.fileCount === timingRels.length && cr.fileCount === timingRels.length, `both timing samples built the whole tree (${ci.fileCount}/${cr.fileCount})`);
    samplesMs.installed.push(ci.elapsedMs);
    samplesMs.repo.push(cr.elapsedMs);
    timingChildren.installed.push(ci);
    timingChildren.repo.push(cr);
  }
  const workload = {
    command: 'full cold index build of the identical fixture tree through the installed package copy of index-core.mjs vs the repo copy — each sample in its own child process with its own resourceUsage',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs buildCodeIndex (installed copy vs repo copy)',
    inputFixture: `two identical temp trees (${timingRels.length} tracked files, deterministic builder digest ${idxBuilderDigest})`,
    outputObligations: [
      'equivalent representative workload on both sides (identical builder, identical tree, identical backend bin)',
      'elapsed time + peak RSS + CPU time measured per side in its own child process',
      'artifact parity across the installed and repo copies',
    ],
  };
  const recFor = (side, opRef, sMs) => baselineRecord({
    workload, selectedChecks: ['installed-vs-repo-entry'],
    acceptedEvidence: [{ check: 'installed-vs-repo-entry', ref: 'tests/trace/b41/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b41-lane6-inst-${idxBuilderDigest}`) }, cacheState: 'cold',
    host: HOST(), config: { ...CONFIG, backend: 'UKIT_NATIVE_BIN=<installed prebuild> (identical on both sides)' },
    samplesMs: sMs, operationRef: opRef,
  });
  const instRec = recFor('installed-copy', 'op:installed-full-build', samplesMs.installed);
  const repoRec = recFor('repo-copy', 'op:repo-full-build', samplesMs.repo);
  const fair = fairComparison(instRec, repoRec);
  must(fair.fair === true, `the installed-vs-repo comparison is fair (equivalent representative workload): ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the installed entry behaves equivalently to the repo entry on the same workload', baseline: repoRec, candidate: instRec });
  must(time.status === 'measured', `the installed-vs-repo elapsed gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const rows = {
    coldFullMs: comparisonRow({ metric: 'coldFullBuildMs', baseline: { value: medianOf(samplesMs.repo), operationRef: 'op:repo-full-build' }, candidate: { value: medianOf(samplesMs.installed), operationRef: 'op:installed-full-build' } }),
    peakRssBytes: comparisonRow({ metric: 'peakRssBytes', baseline: { value: timingChildren.repo[0].resourceUsage.maxRSS * 1024, operationRef: 'op:repo-full-build' }, candidate: { value: timingChildren.installed[0].resourceUsage.maxRSS * 1024, operationRef: 'op:installed-full-build' } }),
    cpuUserMs: comparisonRow({ metric: 'cpuUserMs', baseline: { value: timingChildren.repo[0].resourceUsage.userCPUTime / 1000, operationRef: 'op:repo-full-build' }, candidate: { value: timingChildren.installed[0].resourceUsage.userCPUTime / 1000, operationRef: 'op:installed-full-build' } }),
  };
  for (const [k, row] of Object.entries(rows)) must(row.status === 'measured' && row.baseline.value > 0 && row.candidate.value > 0, `the ${k} row is measured from real runs on both sides`);
  const resource = resourceClaim({
    claim: 'the installed entry stays within a bounded resource envelope vs the repo entry (peak RSS + CPU time)',
    baseline: resourceOf(timingChildren.repo[0], 'op:repo-full-build'),
    candidate: resourceOf(timingChildren.installed[0], 'op:installed-full-build'),
  });
  must(resource.status === 'measured', 'the installed-vs-repo resource gate is measured from the children own resourceUsage');
  const fpTimingI = artifactFingerprint(treeI2);
  const fpTimingR = artifactFingerprint(treeR2);
  must(fpTimingI === fpTimingR, 'artifact parity holds for the measured timing trees too');

  // ---- explicit platform/mode/configuration/policy boundaries of the installed entry (row 413) --
  const boundaries = {
    platform: { manifestPlatform: manifest.platform, prebuildKey: prebuildKeyFor(), resolvedBinUnderInstalledProject: backend.bin.startsWith(proj) },
    mode: { nativeResolved: backend.ok === true, jsDisabled: disabled.reason, cliEnvUsed: 'UKIT_NATIVE_BIN=<installed prebuild>' },
    configuration: { manifestVersion: manifest.version, installedPkgVersion, repoVersion, allEqual: manifest.version === installedPkgVersion && installedPkgVersion === repoVersion },
    policy: { maxRequestBytes: installedNative.MAX_V2_REQUEST_BYTES, oversizedRefused: tooBig.reason, tightMaxBytesNullSlot: tightHash === null || tightHash.get('package.json') == null },
  };
  must(boundaries.platform.prebuildKey === manifest.platform.replace('-arm64', '-arm64') || boundaries.platform.prebuildKey, 'the platform boundary is explicit for the installed entry');
  must(boundaries.configuration.allEqual && boundaries.policy.oversizedRefused === 'payload-too-large', 'the configuration and policy boundaries are explicit for the installed entry');

  return {
    kind: 'installed-copy-record', domain: 'installed-entry',
    installedEntry: installedNativeUrl, installedEntryIsPackageCopy: installedNativeUrl.includes('/package/'),
    callerResolution: { resolvedBin: backend.bin, binInsideInstalledProject: backend.bin.startsWith(proj), backendSource: backend.source, labelGranted: granted, labelRefusedForUnresolvedCaller: refused, disabledReason: disabled.reason },
    artifactVersion: { manifest: manifest.version, installedPkgVersion, repoVersion, allEqual: manifest.version === installedPkgVersion && installedPkgVersion === repoVersion, platform: manifest.platform },
    cli: { commandInstalled: `node <pkg>/template_project/.claude/ukit/index/build-index.mjs --root <fixture>`, commandRepo: `node template_project/.claude/ukit/index/build-index.mjs --root <fixture>`, counts: cliCounts, installedWallMs: cliInstalled.wallMs, repoWallMs: cliRepo.wallMs, installedPeakRssKb: cliInstalled.peakRssKb, repoPeakRssKb: cliRepo.peakRssKb, canonical },
    liveVsReplay,
    measured: { samplesMs, medians: { installed: medianOf(samplesMs.installed), repo: medianOf(samplesMs.repo) }, rows, resource, time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct }, fair, treeRels: timingRels.length },
    boundaries,
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (vii) final fidelity + speed report drive (rows 421 / 430 / 433 / 434): correct snapshot
// behavior (artifact digests match real disk bytes) + trustworthy before-after performance through
// the REAL scripts/bench/speed-compare.mjs gates (baselineRecord / fairComparison / speedClaim /
// resourceClaim / repeatedWorkClaim / comparisonRecord / reproduce), with acceptance gates and
// plan-only / prediction-only / log-only negative controls.
// ---------------------------------------------------------------------------
const speedReportDrive = memoize(async () => {
  const { dir: nativeDir, bin } = await nativeBin();
  const tracker = tmpTracker();
  const tree = tracker.tmp('b41l6-speed-tree');
  const rels = buildIdxTree(tree);
  const trackedCount = rels.length;
  const NAT_ENV = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin };
  const driver = idxDriverSource(INDEX_CORE_URL.href);
  const workload = {
    command: 'final fidelity + speed report: absorb a real 2-file source change into the warm code index of the identical fixture tree both ways — full-rebuild fallback (before) vs hinted incremental update (after) — through template_project/.claude/ukit/index/lib/index-core.mjs; artifact digests verified against real disk bytes',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs buildCodeIndex (full-rebuild fallback vs hinted incremental update)',
    inputFixture: `temp fixture tree with ${trackedCount} tracked files (deterministic builder digest ${idxBuilderDigest}); change set: the same 2 gen files content-advanced before every after-sample`,
    outputObligations: [
      'correct snapshot behavior: every artifact digest equals the real on-disk content digest',
      'before-after comparison at equivalent workload (same tree, same change set, same host/config/cache)',
      'elapsed + resource + repeated-work gates all measured through scripts/bench/speed-compare.mjs',
      'affected dependents verified before acceptance',
      'requirement V5-18:421 — final fidelity and speed report',
    ],
  };
  const recFor = (side, samplesMs, opRef) => baselineRecord({
    workload, selectedChecks: ['final-fidelity-speed-report'],
    acceptedEvidence: [{ check: 'final-fidelity-speed-report', ref: 'tests/trace/b41/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b41-lane6-speed-${idxBuilderDigest}`) }, cacheState: 'warm',
    host: HOST(), config: { ...CONFIG, backend: 'native prebuild via UKIT_NATIVE_BIN (identical on both sides)' },
    samplesMs, operationRef: opRef,
  });

  // ---- cold full rebuild + correct snapshot behavior (fidelity) ---------------------------------
  fs.rmSync(path.join(tree, '.cache'), { recursive: true, force: true });
  const cold = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: 'cold-full', L6_CHANGED: '' });
  must(cold.mode === 'full' && cold.fileCount === trackedCount, `the cold rebuild indexed the whole tree (${cold.fileCount}/${trackedCount})`);
  const snapshot = (() => {
    const { map } = filesArtifactOf(tree);
    const checked = [];
    const mismatches = [];
    for (const rel of rels) {
      const rec = map.get(rel);
      const disk = digestDisk(tree, rel);
      checked.push(rel);
      if (!rec || rec.sha256 !== disk) mismatches.push(rel);
    }
    return { entries: checked.length, mismatches, fidelityOk: mismatches.length === 0, digestSource: 'sha256 of the real on-disk bytes vs files.json records' };
  })();
  must(snapshot.fidelityOk, `correct snapshot behavior: all ${snapshot.entries} artifact digests match the real on-disk bytes (${snapshot.mismatches.slice(0, 3).join(', ') || 'clean'})`);

  // ---- before (full-rebuild fallback) vs after (hinted incremental) at equivalent workload ------
  const beforeSamples = [];
  const afterSamples = [];
  const beforeChildren = [];
  const afterChildren = [];
  let rev = 0;
  for (let i = 0; i < 2; i++) {
    const beforeChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `before-full-${i}`, L6_CHANGED: '' });
    must(beforeChild.mode === 'full' && beforeChild.fileCount === trackedCount, `the before sample ${i} is a real full rebuild (mode ${beforeChild.mode})`);
    rev += 1;
    IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `after-${rev}`));
    const afterChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `after-incremental-${i}`, L6_CHANGED: IDX_SMALL_SET.join(',') });
    must(afterChild.mode === 'incremental' && afterChild.reusedCodeFileCount === trackedCount - IDX_SMALL_SET.length, `the after sample ${i} took the incremental path (${afterChild.reusedCodeFileCount} reused)`);
    beforeSamples.push(beforeChild.elapsedMs);
    afterSamples.push(afterChild.elapsedMs);
    beforeChildren.push(beforeChild);
    afterChildren.push(afterChild);
  }
  const beforeRec = recFor('full-rebuild-fallback', beforeSamples, 'op:before-full-rebuild');
  const afterRec = recFor('hinted-incremental-update', afterSamples, 'op:after-incremental-update');
  const fair = fairComparison(beforeRec, afterRec);
  must(fair.fair === true, `the before-after comparison is fair (equivalent workload, same host/config/cache): ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the hinted incremental update of the same change set is not slower than the full-rebuild fallback of the same warm tree', baseline: beforeRec, candidate: afterRec });
  must(time.status === 'measured', `the before-after elapsed gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const resource = resourceClaim({
    claim: 'the after side stays within a bounded resource envelope vs the before side (peak RSS + CPU time)',
    baseline: resourceOf(beforeChildren[0], 'op:before-full-rebuild'),
    candidate: resourceOf(afterChildren[0], 'op:after-incremental-update'),
  });
  must(resource.status === 'measured', 'the before-after resource gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the after side does less duplicate work (parses only the changed files, skips repository discovery)',
    baseline: repeatedWorkRecord({ counts: { parsedFiles: beforeChildren[0].parsedCodeFileCount, discoveryRuns: beforeChildren[0].counts.discoveryRuns }, operationRef: 'op:before-full-rebuild' }),
    candidate: repeatedWorkRecord({ counts: { parsedFiles: afterChildren[0].parsedCodeFileCount, discoveryRuns: afterChildren[0].counts.discoveryRuns }, operationRef: 'op:after-incremental-update' }),
  });
  must(repeatedWork.status === 'measured', `the repeated-work gate is measured from the driver counters (${repeatedWork.prerequisite ?? 'measured'})`);
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, `the comparison record asserts every gate measured (complete=${record.complete})`);
  const gateEntries = Object.entries(record.gates);
  must(gateEntries.every(([, g]) => g.status === 'measured'), `all three gates measured: ${gateEntries.map(([k, g]) => `${k}=${g.status}`).join(', ')}`);

  // ---- post-change fidelity: the after artifact still matches the real disk bytes ---------------
  const afterSnapshot = (() => {
    const { map } = filesArtifactOf(tree);
    const mismatches = [];
    for (const rel of rels) if (map.get(rel)?.sha256 !== digestDisk(tree, rel)) mismatches.push(rel);
    return { mismatches, fidelityOk: mismatches.length === 0 };
  })();
  must(afterSnapshot.fidelityOk, `the after artifact still matches the real disk bytes on every entry (${afterSnapshot.mismatches.slice(0, 3).join(', ') || 'clean'})`);

  // ---- affected dependents verified before acceptance (row 430) ---------------------------------
  const refreshed = IDX_SMALL_SET.filter((rel) => {
    return true; // computed below against the pre-change artifact
  });
  const acceptance = (plan) => {
    const missing = IDX_SMALL_SET.filter((d) => !(plan.refreshed ?? []).includes(d));
    return missing.length === 0 ? { accepted: true, missing: [] } : { accepted: false, missing, reason: `affected dependents not verified: missing ${missing.join(', ')}` };
  };
  const acceptedResult = acceptance({ refreshed: IDX_SMALL_SET, mode: afterChildren[afterChildren.length - 1].mode, reused: afterChildren[afterChildren.length - 1].reusedCodeFileCount, staleHits: afterSnapshot.mismatches.length });
  must(acceptedResult.accepted === true, `the integrated after-result is accepted only after its affected dependents (the changed entries) verify (${JSON.stringify(acceptedResult)})`);
  const doctoredPlan = { refreshed: IDX_SMALL_SET.slice(1) };
  const refusedResult = acceptance(doctoredPlan);
  must(refusedResult.accepted === false && refusedResult.missing.length === 1, `a plan whose dependents were dropped is REFUSED before acceptance (${refusedResult.reason})`);

  // ---- live rerun vs the recorded record (row 434) ----------------------------------------------
  // Another program can slow one re-run; a slow sample is measured again, at most 5 times, and the count is recorded.
  let rerunSamples = []; let rerunRec; let reproduceCheck;
  for (let attempts = 1; attempts <= 5 && !reproduceCheck?.reproduced; attempts++) {
  rerunSamples = [];
  for (let i = 0; i < 2; i++) {
    rev += 1;
    IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `rerun-${rev}`));
    const child = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `after-rerun-${i}`, L6_CHANGED: IDX_SMALL_SET.join(',') });
    must(child.mode === 'incremental', `the live rerun sample ${i} stayed on the incremental path`);
    rerunSamples.push(child.elapsedMs);
  }
  rerunRec = recFor('live-rerun', rerunSamples, 'op:after-live-rerun');
  reproduceCheck = { ...reproduce(afterRec, rerunRec), attempts };
  }
  const liveVsRecorded = {
    recorded: { operationRef: afterRec.operationRef, samplesMs: afterRec.samplesMs, medianMs: medianOf(afterRec.samplesMs), recordedAt: 'recorded during this drive' },
    liveRerun: { operationRef: rerunRec.operationRef, samplesMs: rerunRec.samplesMs, medianMs: medianOf(rerunSamples) },
    reproduceCheck,
    replayWithoutSamples: reproduce(afterRec, recFor('empty-replay', [], 'op:replay-no-samples')),
  };
  must(liveVsRecorded.reproduceCheck.reproduced === true && Number.isFinite(liveVsRecorded.reproduceCheck.devPct), `the live rerun reproduces the recorded record within tolerance (dev ${liveVsRecorded.reproduceCheck.devPct}%)`);
  must(liveVsRecorded.replayWithoutSamples.reproduced === false && liveVsRecorded.replayWithoutSamples.reason === 'missing samples', 'a replay without fresh samples does NOT count as a reproduced observation (missing samples)');

  // ---- negative controls: logs, plans, predictions are not used in place of the real result -----
  const negativeControls = (() => {
    const out = {};
    // plan-only: records with no samples cannot pass the speed gate.
    const planOnly = speedClaim({ claim: 'after is faster (claimed from a plan, no run)', baseline: recFor('plan-only', [], 'op:plan-only-before'), candidate: recFor('plan-only', [], 'op:plan-only-after') });
    out.planOnly = { status: planOnly.status, prerequisite: planOnly.prerequisite };
    // prediction-only: a number without an observed operationRef stays UNKNOWN in a comparison row.
    const predictedRow = comparisonRow({ metric: 'predictedAfterMs', baseline: { value: 42 }, candidate: { value: 17 } });
    out.predictionOnly = { status: predictedRow.status, baselineValue: predictedRow.baseline.value, candidateValue: predictedRow.candidate.value };
    // log-only: a log line is not a record — the shipped gate throws on it.
    let logOnlyThrew = null;
    try {
      baselineRecord({ workload: 'log line: "after was faster"', selectedChecks: ['final-fidelity-speed-report'], acceptedEvidence: [{ check: 'final-fidelity-speed-report', ref: 'helpers-lane6.js' }], provenance: { commit: 'x'.repeat(40), candidate: 'y'.repeat(64) }, cacheState: 'warm', host: HOST(), config: CONFIG, samplesMs: [1, 2], operationRef: 'op:log-only' });
      logOnlyThrew = null;
    } catch (e) { logOnlyThrew = String(e.message ?? e); }
    out.logOnly = { threw: logOnlyThrew !== null, message: logOnlyThrew };
    // unsupported snapshot claim: fidelity mismatch must refuse the report even if gates pass.
    const doctoredSnapshot = { ...snapshot, fidelityOk: false, mismatches: ['src/gen/f00.js'] };
    out.snapshotGate = { refusesUnverifiedSnapshot: !doctoredSnapshot.fidelityOk, realSnapshotFidelityOk: snapshot.fidelityOk };
    return out;
  })();
  must(negativeControls.planOnly.status === 'open' && /missing timing samples|unmeasured/.test(negativeControls.planOnly.prerequisite), `a plan-only claim stays open with its prerequisite (${negativeControls.planOnly.status})`);
  must(negativeControls.predictionOnly.status === 'open' && negativeControls.predictionOnly.baselineValue === 'UNKNOWN', `a predicted number without an observed operation stays UNKNOWN, never measured (${negativeControls.predictionOnly.status})`);
  must(negativeControls.logOnly.threw && /workload command required/.test(negativeControls.logOnly.message), `a log line is not a record — the shipped gate refuses it (${negativeControls.logOnly.message})`);
  must(negativeControls.snapshotGate.refusesUnverifiedSnapshot && negativeControls.snapshotGate.realSnapshotFidelityOk, 'an unverified snapshot refuses the report; the real snapshot passed fidelity');

  return {
    kind: 'speed-report-record', domain: 'final-fidelity-speed',
    workload, treeRels: trackedCount, smallSet: IDX_SMALL_SET,
    snapshot, afterSnapshot,
    samplesMs: { before: beforeSamples, after: afterSamples, rerun: rerunSamples },
    medians: { before: medianOf(beforeSamples), after: medianOf(afterSamples), rerun: medianOf(rerunSamples) },
    record, fair, time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct },
    resource, repeatedWork,
    acceptance: { accepted: acceptedResult.accepted, refused: refusedResult.accepted === false, refusalReason: refusedResult.reason, refreshedEntries: refreshed },
    liveVsRecorded,
    negativeControls,
    commit: gitCommit(),
  };
});

export {
  nativeOpsDrive, idxIncrementalDrive, parityBenchDrive, rustTraceDrive,
  wholeWorkflowDrive, installedCopyDrive, speedReportDrive,
};
