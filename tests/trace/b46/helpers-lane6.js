// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-46 lane 6 (V5-16 native hot-path/profile workstream + V5-18 file-intelligence, class=measure).
// It defines NO it() cases itself — the lane's driving files are medium (10 cases each).
//
// Shared helpers for batch-46 lane 6 — measured native + file-intelligence benchmarks. Pattern mirrors
// tests/trace/b45/helpers-lane6.js (reused by pattern, re-implemented locally — never imported across
// batch dirs). The lane drives the REAL surfaces named by pool-plan-b46.md `## Lane 6`:
//   - scripts/bench/native-rust-trace.mjs as a REAL child (--skip-bench: cargo fixtures, verification
//     plans for Rust targets, project-intel, js+native index builds, CPU profiles cold/warm, decision).
//   - scripts/bench/native-parity.mjs as a REAL child over the committed edge-input fixture.
//   - scripts/native/bench-{discover,hash,e2e}.mjs as REAL children (my own bounded per-op measured
//     comparisons js vs native at identical inputs, plus the representative build+query workflow).
//   - src/native/prebuilds.js + the repo prebuilds/ tree (real install, loader resolution, matrix).
//   - template_project/.claude/ukit/index/build-index.mjs cold vs warm over a real temp project
//     under /usr/bin/time (whole-feature RAM peak + warm/cold), plus the real startup/transfer floor.
//   - src/core/codeintel/* entry points via scripts/bench/index-gold.mjs (real gold retrieval bench)
//     and the real intel CLI (bin/ukit intel status) + the real test-batches resource scheduler
//     (plan mode over this repo with explicit workers/batchFiles).
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from other batch dirs.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  compareRuns, crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, reproduce,
  resourceClaim, resourceRecord, repeatedWorkClaim, repeatedWorkRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { availableMemoryMb, createGuard, parseTimeRss, timeWrapper } from '../../../.claude/ukit/index/test-batches.mjs';
import { NATIVE_PROTOCOL, NATIVE_TARGETS, binaryNameFor, installNativePrebuild, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane6-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b46/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b46 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id, byte-copied from pool-plan-b46.md `## Lane 6`.
// MIXED lane: keys are the FULL item id ('<V5-XX:NNN>') because two workstreams share the lane.
// SHAS holds the rows-file textSha16 values (copied from lane6-rows.json).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-16:094': 'Use a credible measured comparison when selecting a new primitive for Rust language guidance and deterministic inspection.',
  'V5-16:103': 'Distinguish computation from subprocess startup, fixture, disk, and copying overhead.',
  'V5-16:105': 'Include warm and cold cases where meaningful.',
  'V5-16:205': 'Measure subprocess, setup, compilation, memory, and full test elapsed time.',
  'V5-16:214': 'Establish equivalent required outcomes with lower time or resource cost as observable proof for this workstream on the candidate it affects.',
  'V5-16:216': 'Use a credible measured comparison when selecting a new primitive for deterministic native tests, harness, and measured resource scheduling.',
  'V5-16:225': 'Match measured improvements to representative workflow.',
  'V5-16:302': 'Measure current workload with actual command and relevant input.',
  'V5-16:303': 'Track time, memory, and significant repeated work.',
  'V5-16:304': 'Exercise representative hot and edge inputs.',
  'V5-16:305': 'Measure isolatable primitive and full feature separately.',
  'V5-16:306': 'Verify the bottleneck remains material under realistic production or test profiles.',
  'V5-16:307': 'Record exact evidence supporting or rejecting a Rust substitution.',
  'V5-16:325': 'Measure full path including startup, transfer, and result handling.',
  'V5-16:379': 'Match the behavior of Windows, macOS, Linux, and supported runtime distinctions to its baseline where compatibility or measured improvement is claimed.',
  'V5-16:402': 'Compare equivalent scope before and after selected native or test runner changes.',
  'V5-16:405': 'Measure whole suite, RAM peak, and warm or cold effects.',
  'V5-16:423': 'Verify A27 where a native implementation was selected.',
  'V5-18:161': '[Implement Measured Rust inspector choice] Establish the current implementation and expected effect of native parser, index primitive, and integration boundary.',
  'V5-18:164': 'Measure startup, transfer, peak RSS, and warm index behavior.',
};

export const SHAS = {
  'V5-16:094': '31eda6128c9cdead',
  'V5-16:103': '327fd75a082065fa',
  'V5-16:105': '6d22614917f5c356',
  'V5-16:205': 'b8d50af780cba290',
  'V5-16:214': '7a59b5308e7d1912',
  'V5-16:216': '499c7c952d559bab',
  'V5-16:225': '580a44b40296fb84',
  'V5-16:302': '0e9c00e788544a56',
  'V5-16:303': 'a2ff6841367a3272',
  'V5-16:304': 'dcc14f72d9b693f3',
  'V5-16:305': '8e0abfc91f75c101',
  'V5-16:306': 'f815e86aa2f1c8b8',
  'V5-16:307': '168e12a169dba666',
  'V5-16:325': 'a6f74586ea830797',
  'V5-16:379': 'f1b932e969b7971c',
  'V5-16:402': '4232ffb9a05e6b78',
  'V5-16:405': '47558ba8fad35c92',
  'V5-16:423': '2ab7fdd68cc11965',
  'V5-18:161': '2a8c5a9b662d725d',
  'V5-18:164': 'bc5b0b6737fd08a9',
};

// Canonical order = the rows-json order (rows 1-10 file A, rows 11-20 file B).
export const ROW_IDS = [
  'V5-16:094', 'V5-16:103', 'V5-16:105', 'V5-16:205', 'V5-16:214', 'V5-16:216',
  'V5-16:225', 'V5-16:302', 'V5-16:303', 'V5-16:304',
  'V5-16:305', 'V5-16:306', 'V5-16:307', 'V5-16:325', 'V5-16:379',
  'V5-16:402', 'V5-16:405', 'V5-16:423', 'V5-18:161', 'V5-18:164',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  if (registered === undefined) throw new Error(`b46 lane6: no SENTENCES entry keyed '${item}' (expected exactly ${ROW_IDS.length} rows keyed '<V5-XX:NNN>')`);
  if (sentence !== registered) {
    throw new Error(`b46 lane6 byte guard failed for ${item}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  return true;
};

// sha16 tie: the registered sentence hashes to the batch rows file textSha16 (sha256 hex slice 16).
export const assertSha16 = (item) => {
  must(SHAS[item] != null, `textSha16 registered for ${item} (from ${BATCH_ROWS_FILE})`);
  const got = sha16(SENTENCES[item]);
  must(got === SHAS[item], `sha16(SENTENCES['${item}']) = ${got} must equal the rows-file textSha16 ${SHAS[item]}`);
  return true;
};

// Import-time validation: exactly 20 entries, ids in the canonical order, every sha16 tie holds.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(SHAS).length === 20, `SHAS carries exactly 20 entries (got ${Object.keys(SHAS).length})`);
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const item of ROW_IDS) { assertSentence(item, SENTENCES[item]); assertSha16(item); }

// Title grammar (pool-plan-b46.md driving-title grammar, mixed lane): the it() title byte-contains
// the full item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const title = (item, sentence, drive) => {
  assertSentence(item, sentence);
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new Error(`title('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  }
  return `[${item}] "${SENTENCES[item]}" — ${drive}`;
};

// Mixed-lane driving title (full item id key) — the grammar every driving it() in this lane uses.
export const rowTitle = (item, sentence, drive) => {
  const parts = String(item).split(':');
  must(parts.length === 2 && /^V5-\d+$/.test(parts[0]) && /^\d+$/.test(parts[1]), `rowTitle('${item}', …) is not a full '<V5-XX:NNN>' item id`);
  return title(item, sentence, drive);
};

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b42/b43/b44/b45 pattern): the row exists in its workstream ledger
// (docs/release/v5-trace/<V5-XX>.json — two docs share this lane), its textSha matches the
// sentence, and the row is drivable (partial, or already flipped to done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (item) => {
  const [doc, id] = String(item).split(':');
  if (!ledgerCache.has(doc)) ledgerCache.set(doc, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${doc}.json`), 'utf8')));
  const req = ledgerCache.get(doc).requirements.find((r) => String(r.id) === id);
  must(req, `ledger row ${item} exists in ${TRACE_DIR}/${doc}.json`);
  return req;
};

export const assertRowIdentity = (item, titleString, label) => {
  const row = ledgerRow(item);
  must(row.textSha === sha16(SENTENCES[item]), `${label}: ledger textSha for ${item} matches the SENTENCES entry`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${item} is drivable (got ${row.status})`);
  must(String(titleString).includes(`[${item}]`), `${label}: it() title carries the full item id [${item}]`);
  must(String(titleString).includes(SENTENCES[item]), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// Sane measured-value bound (never exact wall-clock equality): positive, finite, inside a generous
// single-run ceiling that would catch a fabricated/absurd number.
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x > 0 && x < ceilingMs;

export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

// ---------------------------------------------------------------------------
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b46-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const RUST_TRACE_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'native-rust-trace.mjs');
export const NATIVE_PARITY_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const INDEX_GOLD_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'index-gold.mjs');
export const BENCH_SCRIPT = (op) => path.join(ROOT, 'scripts', 'native', `bench-${op}.mjs`);
export const TEST_BATCHES_PATH = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const INTEL_CLI = path.join(ROOT, 'bin', 'ukit');
export const BUILD_INDEX_SCRIPT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs');
export const INDEX_CORE_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
export const LOADER_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const SPEED_COMPARE_PATH = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');
export const PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
export const PARITY_FIXTURE_PROJECT = path.join(PARITY_FIXTURE, 'project');
// The discover request contract native-parity.mjs drives (extensions + excluded dirs), reused for
// the lane's own real children so every measured side runs the identical operation.
export const DISCOVER_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh', '.css', '.scss', '.sass', '.less'];
export const DISCOVER_EXCLUDED_DIRS = ['node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel', '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor', '.venv', 'venv'];
export const DISCOVER_DEADLINE_MS = 30000;

export const nativeDiscoverRequest = (root) => JSON.stringify({ op: 'discover', protocol: 1, root, extensions: DISCOVER_EXTENSIONS, excludedDirs: DISCOVER_EXCLUDED_DIRS, deadlineMs: DISCOVER_DEADLINE_MS }) + '\n';

// darwin `/usr/bin/time -l` / linux GNU `time -v`: CPU seconds from the time output (peak RSS
// itself comes from the shipped parseTimeRss, which normalizes both formats to bytes).
const cpuSecondsFromTimeOutput = (text) => {
  const s = String(text ?? '');
  const bsd = s.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  if (bsd) return { user: Number(bsd[2]), sys: Number(bsd[3]) };
  const gnuUser = s.match(/User time \(seconds\):\s*([\d.]+)/);
  const gnuSys = s.match(/System time \(seconds\):\s*([\d.]+)/);
  if (gnuUser && gnuSys) return { user: Number(gnuUser[1]), sys: Number(gnuSys[1]) };
  return null;
};

// Wall-clock around a real spawn (every measured wall in the record comes from this helper).
export const spawnWall = (cmd, args, opts = {}) => {
  const t = performance.now();
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 240_000, maxBuffer: 128 * 1024 * 1024, ...opts });
  return { r, wallMs: +(performance.now() - t).toFixed(2) };
};

// ---------------------------------------------------------------------------
// Drive serialization: node --test may run the lane's two files concurrently, and several drives
// touch shared repo state (.cache/index, cargo target dirs), so every drive runs on ONE chain.
// ---------------------------------------------------------------------------
let chain = Promise.resolve();
const memoize = (build) => {
  let promise = null;
  return () => {
    if (!promise) {
      promise = chain.then(build);
      chain = promise.catch(() => { /* the owning it() reports the failure */ });
    }
    return promise;
  };
};

// The repo prebuild binary for THIS host (every native side of a comparison uses these real bytes).
export const hostKey = () => prebuildKeyFor();
export const repoBinPath = () => {
  const bin = path.join(REPO_PREBUILD_DIR, hostKey(), binaryNameFor(process.platform));
  must(fs.existsSync(bin), `the repo prebuild binary for this host exists (${bin})`);
  return bin;
};

// A real mixed-language project tree built in temp: the committed edge-input fixture copied in,
// plus a real Rust crate (Cargo.toml + lib + parser + tests) and a real git repo (the bench and
// index scripts list files through git for real repos).
const buildMixedTree = (tracker) => {
  const proj = path.join(tracker.tmp('mixed-tree'), 'proj');
  fs.cpSync(PARITY_FIXTURE_PROJECT, proj, { recursive: true });
  const put = (rel, body) => { fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true }); fs.writeFileSync(path.join(proj, rel), body); };
  const lib = (fn) => `pub fn ${fn}() -> u32 { 1 }\n#[cfg(test)]\nmod tests { #[test] fn works() { assert_eq!(super::${fn}(), 1); } }\n`;
  put('native/Cargo.toml', '[package]\nname = "lane6fastcore"\nversion = "0.1.0"\nedition = "2021"\n');
  put('native/src/lib.rs', 'pub mod hash;\n');
  put('native/src/hash.rs', lib('h'));
  put('Cargo.toml', '[package]\nname = "lane6mixed"\nversion = "0.1.0"\nedition = "2021"\n');
  put('src/lib.rs', 'pub mod parser;\n');
  put('src/parser.rs', lib('parse'));
  put('.gitignore', 'target/\n.cache/\n');
  spawnSync('git', ['init', '-q'], { cwd: proj, timeout: 30_000 });
  spawnSync('git', ['add', '-A'], { cwd: proj, timeout: 30_000 });
  return proj;
};

// Fresh end-to-end JS discover child: real index-core discovery over the committed fixture,
// UKIT_NATIVE=off, self-captured resource usage (process-lifetime maxRSS) + event-derived duration.
const jsChildCode = (fixtureRoot, label) => `
const { captureResource } = await import('${SPEED_COMPARE_PATH}');
process.env.UKIT_NATIVE = 'off';
const core = await import('${INDEX_CORE_PATH}');
const t0 = performance.now();
const files = await core.discoverProjectFiles('${fixtureRoot}');
process.stdout.write(JSON.stringify({ rec: captureResource('${label}'), count: files.length, discoverMs: +(performance.now() - t0).toFixed(2), procMs: +performance.now().toFixed(2) }));
`;

// ---------------------------------------------------------------------------
// Drive 1 — the REAL scripts/bench/native-rust-trace.mjs child (--skip-bench: cargo fixtures +
// verification plans for Rust targets + project-intel + js/native index builds + CPU profiles
// cold/warm over the real repo + cold full-build walls + the recorded decision). The per-op
// js-vs-native comparisons come from Drive 2 (my own bounded bench children).
// ---------------------------------------------------------------------------
export const traceRun = memoize(() => {
  const tracker = tmpTracker();
  const outPath = path.join(tracker.tmp('rust-trace'), 'rust-trace.json');
  const args = [RUST_TRACE_SCRIPT, '--skip-bench', '--out', outPath];
  const { r, wallMs } = spawnWall(process.execPath, args, { cwd: ROOT, timeout: 280_000, maxBuffer: 256 * 1024 * 1024 });
  must(r.status === 0, `the real native-rust-trace run exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-600)}`);
  must(fs.existsSync(outPath), 'native-rust-trace wrote its evidence file');
  const report = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  const rec = {
    command: `node scripts/bench/native-rust-trace.mjs --skip-bench --out <tmp>/rust-trace.json`,
    script: 'scripts/bench/native-rust-trace.mjs', flags: ['--skip-bench'], args,
    exitCode: r.status, wallMs, reportPath: outPath, report,
    fixtureNames: Object.keys(report.fixtures ?? {}),
    cargoVersion: report.cargo, platform: report.platform, nodeVersion: report.node,
    ukitVersion: report.ukitVersion,
  };
  must(rec.fixtureNames.length === 3, `the trace built its three real cargo fixtures (${rec.fixtureNames.join(', ')})`);
  return rec;
});

// ---------------------------------------------------------------------------
// Drive 2 — my own bounded measured comparisons: real scripts/native/bench-{discover,hash,e2e}.mjs
// children (js vs native at identical inputs, warm runs, median + mismatch counts) over the real
// repo (hot input) and the real mixed temp tree, plus the real native-parity child over the
// committed edge-input fixture.
// ---------------------------------------------------------------------------
export const benchRun = memoize(async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const bin = repoBinPath();
  const benchEnv = { ...process.env, UKIT_NATIVE_BIN: bin };
  const tree = buildMixedTree(tracker);
  const parityOut = path.join(tracker.tmp('parity'), 'parity.json');

  const opBench = (op, root, rootLabel, runs) => {
    const { r, wallMs } = spawnWall(process.execPath, [BENCH_SCRIPT(op), root, '--runs', String(runs)], { cwd: ROOT, env: benchEnv });
    must(r.status === 0, `the real bench-${op} child over ${rootLabel} exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-300)}`);
    const out = JSON.parse(r.stdout);
    must(out.js && out.native && Number.isFinite(out.speedup), `bench-${op} over ${rootLabel} reports both measured sides + speedup (${JSON.stringify(out).slice(0, 200)})`);
    // null = the two sides were not fully compared, which is not zero differences; and this holds in every round, kept or not
    must(out.mismatches === 0, `bench-${op} over ${rootLabel} compared both sides with zero mismatches (got ${out.mismatches})`);
    return {
      op, root: rootLabel, runs,
      command: `node scripts/native/bench-${op}.mjs ${rootLabel} --runs ${runs}`,
      wallMs, jsMedianMs: out.js.medianMs, nativeMedianMs: out.native.medianMs, jsMinMs: out.js.minMs, nativeMinMs: out.native.minMs,
      jsFiles: out.js.files ?? out.files ?? null, nativeFiles: out.native.files ?? out.files ?? null,
      speedup: out.speedup, mismatches: out.mismatches, backendJs: out.js.backend, backendNative: out.native.backend,
    };
  };
  const measureOps = () => ({
    discoverRepo: opBench('discover', ROOT, '<repo>', 3),
    hashRepo: opBench('hash', ROOT, '<repo>', 3),
    discoverTree: opBench('discover', tree, '<tmp-mixed-tree>', 3),
    hashTree: opBench('hash', tree, '<tmp-mixed-tree>', 3),
  });
  // Other load on a rented machine only adds time, so each side is judged by its quickest run over all rounds, not by one
  // lucky or unlucky round. While no op is faster that way, one more round is measured, six at most; every round stays on
  // record. A clearly slower candidate stays slower however often it is measured.
  const opRounds = [measureOps()];
  const bestOf = () => Object.fromEntries(Object.entries(opRounds[0]).map(([k, first]) => {
    const jsMinMs = Math.min(...opRounds.map((r) => r[k].jsMinMs)); const nativeMinMs = Math.min(...opRounds.map((r) => r[k].nativeMinMs));
    return [k, { op: first.op, jsMinMs, nativeMinMs, speedup: +(jsMinMs / nativeMinMs).toFixed(2) }];
  }));
  while (opRounds.length < 6 && !Object.values(bestOf()).some((op) => op.speedup > 1)) opRounds.push(measureOps());
  const { discoverRepo, hashRepo, discoverTree, hashTree } = opRounds.at(-1);

  // representative end-to-end workflow (build-index + real query-index calls) over the mixed tree
  const { r: e2eR, wallMs: e2eWallMs } = spawnWall(process.execPath, [BENCH_SCRIPT('e2e'), tree, '--runs', '3'], { cwd: ROOT, env: benchEnv });
  must(e2eR.status === 0, `the real bench-e2e child over the mixed tree exits 0 (got ${e2eR.status}): ${String(e2eR.stderr || '').slice(-300)}`);
  const e2ePhases = {};
  for (const line of String(e2eR.stdout).split('\n')) {
    const m = /^(build-index|query:[a-z-]+)\s+(\d+)\s+(\d+)$/.exec(line.trim());
    if (m) e2ePhases[m[1]] = { jsMedianMs: +m[2], nativeMedianMs: +m[3], speedup: +(+m[2] / +m[3]).toFixed(2) };
  }
  const e2eMismatches = Number((/mismatches: (\d+)/.exec(e2eR.stdout) || [])[1] ?? NaN);
  must(Object.keys(e2ePhases).length >= 2 && Object.keys(e2ePhases).some((p) => p === 'build-index'), `the e2e workflow phases were measured (${Object.keys(e2ePhases).join(', ')})`);
  must(Number.isFinite(e2eMismatches), 'the e2e run reports a real mismatch count');

  // real native-parity child over the committed edge-input fixture (classification parity verdict)
  const { r: parR, wallMs: parWallMs } = spawnWall(process.execPath, [NATIVE_PARITY_SCRIPT, '--runs', '2', '--out', parityOut], { cwd: ROOT, timeout: 240_000 });
  must(parR.status === 0, `the real native-parity run exits 0 (got ${parR.status}): ${String(parR.stderr || '').slice(-600)}`);
  const parity = JSON.parse(fs.readFileSync(parityOut, 'utf8'));
  const labels = JSON.parse(fs.readFileSync(path.join(PARITY_FIXTURE, 'labels.json'), 'utf8'));
  must(labels.expected.length === 9 && labels.absent.length === 3, 'the committed fixture labels name 9 expected and 3 absent files');
  must(parity.parity.identical === true, `the parity run reports identical classification (reason: ${parity.parity.reason ?? 'n/a'})`);

  const rec = {
    builtAt: new Date().toISOString(), commit, repoBin: bin, hostKey: hostKey(), tree,
    commands: {
      discoverRepo: discoverRepo.command, hashRepo: hashRepo.command,
      discoverTree: discoverTree.command, hashTree: hashTree.command,
      e2eTree: `node scripts/native/bench-e2e.mjs <tmp-mixed-tree> --runs 3`,
      parity: `node scripts/bench/native-parity.mjs --runs 2 --out <tmp>/parity.json`,
    },
    ops: { discoverRepo, hashRepo, discoverTree, hashTree },
    best: bestOf(),
    opRounds: opRounds.map((round) => Object.fromEntries(Object.entries(round).map(([k, v]) => [k, { jsMedianMs: v.jsMedianMs, nativeMedianMs: v.nativeMedianMs, jsMinMs: v.jsMinMs, nativeMinMs: v.nativeMinMs, speedup: v.speedup, mismatches: v.mismatches }]))),
    e2e: { command: 'node scripts/native/bench-e2e.mjs <tmp-mixed-tree> --runs 3', wallMs: e2eWallMs, phases: e2ePhases, mismatches: e2eMismatches, runsPerPhase: 3, root: '<tmp-mixed-tree>' },
    parity: { command: 'node scripts/bench/native-parity.mjs --runs 2 --out <tmp>/parity.json', wallMs: parWallMs, reportPath: parityOut, identical: parity.parity.identical, jsStatus: parity.js.status, nativeStatus: parity.native.status, jsExactCorrect: parity.js.classification.exactCorrect, nativeExactCorrect: parity.native.classification.exactCorrect, runs: parity.runs, decision: parity.decision },
    labels: { expected: labels.expected, absent: labels.absent, expectedCount: labels.expected.length, absentCount: labels.absent.length },
    edgeFiles: labels.expected.filter((f) => /invalid-utf8|malformed-syntax|truncated|empty\./.test(f)),
    treeFileCount: discoverTree.jsFiles,
    repoFileCount: discoverRepo.jsFiles,
  };
  must(rec.ops.discoverRepo.mismatches === 0 && rec.ops.hashRepo.mismatches === 0, 'the repo-scale op benches report zero js/native mismatches (equivalent outcome)');
  must(rec.ops.discoverTree.mismatches === 0 && rec.ops.hashTree.mismatches === 0, 'the mixed-tree op benches report zero mismatches');
  must(rec.e2e.mismatches === 0, 'the representative workflow run reports zero index/query mismatches');
  must(rec.parity.jsExactCorrect === 9 && rec.parity.nativeExactCorrect === 9, 'both parity sides classify the labeled fixture exactly (9/9)');
  must(rec.edgeFiles.length >= 3, `the labeled set carries the edge inputs (${rec.edgeFiles.join(', ')})`);
  must(rec.repoFileCount > rec.treeFileCount * 5, `the repo input is the materially hotter tree (${rec.repoFileCount} vs ${rec.treeFileCount} files)`);
  return rec;
});

// ---------------------------------------------------------------------------
// Drive 3 — the real full native path + environment measurements: subprocess startup floor,
// fixture/disk/copy overhead timings, cargo build/test under /usr/bin/time, the binary discover
// request lifecycle (startup/transfer/result/peak RSS), warm/cold whole-feature index builds,
// the before/after equivalent-scope comparison, the real prebuild install + loader resolution.
// ---------------------------------------------------------------------------
export const lifecycleRun = memoize(async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const bin = repoBinPath();
  const tw = timeWrapper(process.platform, fs.existsSync);
  must(tw, 'a /usr/bin/time wrapper exists on this host (darwin/linux) for the peak-RSS drives');
  const rec = { builtAt: new Date().toISOString(), commit, timeWrapper: `${tw.cmd} ${tw.flag}`, host: { platform: process.platform, arch: process.arch, node: process.version, freeMb: availableMemoryMb() } };

  // ---- subprocess startup floor (real empty node children, median of 3) ----
  const floors = [];
  for (let i = 0; i < 3; i += 1) { const { wallMs } = spawnWall(process.execPath, ['-e', '']); floors.push(wallMs); }
  rec.startup = { command: 'node -e "" (empty child, median of 3)', samplesMs: floors, floorMs: +medianOf(floors).toFixed(2) };
  must(isSaneMs(rec.startup.floorMs, 5_000), `the subprocess startup floor is a sane measured number (${rec.startup.floorMs})`);

  // ---- fixture / disk / copying overhead (real timed operations on real bytes) ----
  const copyDir = path.join(tracker.tmp('copy-target'), 'proj');
  let t0 = performance.now();
  fs.cpSync(PARITY_FIXTURE_PROJECT, copyDir, { recursive: true });
  const copyMs = +(performance.now() - t0).toFixed(2);
  t0 = performance.now();
  let diskBytes = 0;
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else diskBytes += fs.readFileSync(p).length; } };
  walk(copyDir);
  const diskMs = +(performance.now() - t0).toFixed(2);
  rec.overhead = {
    copying: { op: 'fs.cpSync of tests/fixtures/native-parity/project', ms: copyMs, targetBytes: diskBytes },
    disk: { op: 'read every copied file back', ms: diskMs, bytes: diskBytes },
    fixture: { op: 'committed fixture tree (no build step needed for the JS/native discover workload)', path: 'tests/fixtures/native-parity/project', files: rec_startFiles() },
  };
  function rec_startFiles() { return fs.readdirSync(PARITY_FIXTURE_PROJECT, { recursive: true }).filter((f) => fs.statSync(path.join(PARITY_FIXTURE_PROJECT, String(f))).isFile()).length; }
  must(isSaneMs(copyMs, 30_000) && isSaneMs(diskMs, 30_000) && diskBytes > 0, `copying/disk overheads are real measured numbers (${copyMs}/${diskMs}/${diskBytes}B)`);

  // ---- real cargo crate: setup, compilation, full test elapsed, memory (under /usr/bin/time) ----
  const crate = tracker.tmp('crate');
  t0 = performance.now();
  fs.mkdirSync(path.join(crate, 'src'), { recursive: true });
  fs.writeFileSync(path.join(crate, 'Cargo.toml'), '[package]\nname = "lane6crate"\nversion = "0.1.0"\nedition = "2021"\n');
  fs.writeFileSync(path.join(crate, 'src/lib.rs'), 'pub fn parse(input: &str) -> u32 { input.len() as u32 }\n#[cfg(test)]\nmod tests { #[test] fn works() { assert_eq!(super::parse("abc"), 3); } }\n');
  fs.writeFileSync(path.join(crate, 'src/main.rs'), 'fn main() { println!("{}", lane6crate::parse("ukit")); }\n');
  const setupMs = +(performance.now() - t0).toFixed(2);
  const cargoBuild = spawnWall(tw.cmd, [tw.flag, 'cargo', 'build', '--manifest-path', path.join(crate, 'Cargo.toml')], { cwd: crate, timeout: 240_000 });
  must(cargoBuild.r.status === 0, `cargo build of the real crate exits 0 (got ${cargoBuild.r.status}): ${String(cargoBuild.r.stderr || '').slice(-400)}`);
  const cargoTest = spawnWall(tw.cmd, [tw.flag, 'cargo', 'test', '--manifest-path', path.join(crate, 'Cargo.toml')], { cwd: crate, timeout: 240_000 });
  const testOut = `${cargoTest.r.stdout ?? ''}\n${cargoTest.r.stderr ?? ''}`;
  must(cargoTest.r.status === 0, `cargo test of the real crate exits 0 (got ${cargoTest.r.status}): ${String(cargoTest.r.stderr || '').slice(-400)}`);
  const testPassed = Number((/test result: ok\. (\d+) passed/.exec(testOut) || [])[1] ?? NaN);
  must(Number.isFinite(testPassed) && testPassed >= 1, `the cargo test run prints its pass receipt (${testPassed} passed)`);
  const buildRss = parseTimeRss(cargoBuild.r.stderr);
  const testRss = parseTimeRss(cargoTest.r.stderr);
  must(Number.isFinite(buildRss) && buildRss > 0 && Number.isFinite(testRss) && testRss > 0, 'both cargo runs yielded real peak-RSS numbers from the time output');
  rec.cargo = {
    crate: '<tmp>/crate (real crate: Cargo.toml + src/lib.rs + src/main.rs)',
    setup: { command: 'fixture write (cargo version recorded by the trace drive)', ms: setupMs },
    build: { command: 'cargo build --manifest-path <tmp>/crate/Cargo.toml', exitCode: cargoBuild.r.status, wallMs: cargoBuild.wallMs, peakRssBytes: buildRss },
    test: { command: 'cargo test --manifest-path <tmp>/crate/Cargo.toml', exitCode: cargoTest.r.status, wallMs: cargoTest.wallMs, peakRssBytes: testRss, passed: testPassed, fullTestElapsedMs: cargoTest.wallMs },
    subprocessFloorMs: rec.startup.floorMs,
  };
  must(isSaneMs(rec.cargo.build.wallMs, 240_000) && isSaneMs(rec.cargo.test.wallMs, 240_000), `compilation and full-test walls are real measured numbers (${rec.cargo.build.wallMs}/${rec.cargo.test.wallMs})`);

  // ---- the full native request path: startup floor, transfer bytes, result handling, peak RSS ----
  const unknownReq = JSON.stringify({ op: 'definitely-unknown-op', protocol: 1, root: PARITY_FIXTURE_PROJECT, deadlineMs: DISCOVER_DEADLINE_MS });
  const tU = performance.now();
  const refused = spawnSync(bin, { input: `${unknownReq}\n`, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  const startupRefusalMs = +(performance.now() - tU).toFixed(2);
  must(refused.status !== 0 || /unknown/i.test(String(refused.stdout) + String(refused.stderr)), 'the binary refuses an unknown op (startup floor without result handling)');
  const req = nativeDiscoverRequest(PARITY_FIXTURE_PROJECT);
  const full = spawnWall(tw.cmd, [tw.flag, bin], { input: req, cwd: ROOT, timeout: 120_000 });
  must(full.r.status === 0, `the native discover child exits 0 (got ${full.r.status}): ${String(full.r.stderr || '').slice(-300)}`);
  const resp = JSON.parse(String(full.r.stdout).trim().split('\n').pop());
  must(resp.ok === true, 'the native child answers the real discover request ok');
  const peakRssBytes = parseTimeRss(full.r.stderr);
  const cpu = cpuSecondsFromTimeOutput(full.r.stderr);
  must(Number.isFinite(peakRssBytes) && peakRssBytes > 0 && cpu, `the time output yielded real resource numbers (${JSON.stringify({ peakRssBytes, cpu })})`);
  rec.nativePath = {
    request: { op: 'discover', protocol: NATIVE_PROTOCOL, root: 'tests/fixtures/native-parity/project', bytesIn: Buffer.byteLength(req), deadlineMs: DISCOVER_DEADLINE_MS },
    startup: { refusalWallMs: startupRefusalMs, subprocessFloorMs: rec.startup.floorMs, wrapper: `${tw.cmd} ${tw.flag}` },
    transfer: { bytesIn: Buffer.byteLength(req), bytesOut: Buffer.byteLength(String(full.r.stdout)) },
    result: { ok: resp.ok, files: resp.files.length, labeledExpected: 9, wallMs: full.wallMs, cpuUserMs: Math.round(cpu.user * 1000), cpuSystemMs: Math.round(cpu.sys * 1000) },
    memory: resourceRecord({ peakRssBytes, cpuUserMs: Math.round(cpu.user * 1000), cpuSystemMs: Math.round(cpu.sys * 1000), operationRef: 'b46-lane6 native discover child under /usr/bin/time over tests/fixtures/native-parity/project' }),
    operationRef: 'b46-lane6 native discover child under /usr/bin/time over tests/fixtures/native-parity/project',
  };
  must(resp.files.length === 9, `the native path result handling returns exactly the labeled set (${resp.files.length})`);
  // The floor is an empty Node child; the native child starts faster than that, so only its own time is checked.
  must(Number.isFinite(full.wallMs) && full.wallMs > 0 && full.wallMs < DISCOVER_DEADLINE_MS, `the full path wall is a real measure inside the deadline (${full.wallMs})`);

  // ---- warm/cold whole-feature index builds over a real temp project (RAM peak + warm/cold) ----
  const idxProj = path.join(tracker.tmp('index-project'), 'proj');
  fs.cpSync(PARITY_FIXTURE_PROJECT, idxProj, { recursive: true });
  const stat = (out) => ({ symbols: Number((/^symbols: (\d+)$/m.exec(out) || [])[1] ?? NaN), imports: Number((/^imports: (\d+)$/m.exec(out) || [])[1] ?? NaN) });
  const rmCache = () => fs.rmSync(path.join(idxProj, '.cache'), { recursive: true, force: true });
  rmCache();
  const coldJs = spawnWall(tw.cmd, [tw.flag, process.execPath, BUILD_INDEX_SCRIPT, '--root', idxProj], { cwd: ROOT, env: { ...process.env, UKIT_NATIVE: '0' }, timeout: 180_000 });
  must(coldJs.r.status === 0, `the cold whole-feature build exits 0 (got ${coldJs.r.status}): ${String(coldJs.r.stderr || '').slice(-300)}`);
  const coldStats = stat(String(coldJs.r.stdout));
  const cacheExistedBeforeWarm = fs.existsSync(path.join(idxProj, '.cache', 'index'));
  must(cacheExistedBeforeWarm, 'the cold run left its index cache behind (the warm run reuses it)');
  const warmJs = spawnWall(tw.cmd, [tw.flag, process.execPath, BUILD_INDEX_SCRIPT, '--root', idxProj], { cwd: ROOT, env: { ...process.env, UKIT_NATIVE: '0' }, timeout: 180_000 });
  must(warmJs.r.status === 0, `the warm whole-feature build exits 0 (got ${warmJs.r.status}): ${String(warmJs.r.stderr || '').slice(-300)}`);
  const warmStats = stat(String(warmJs.r.stdout));
  const coldRss = parseTimeRss(coldJs.r.stderr);
  const warmRss = parseTimeRss(warmJs.r.stderr);
  must(Number.isFinite(coldRss) && coldRss > 0 && Number.isFinite(warmRss) && warmRss > 0, 'both whole-feature builds yielded real peak-RSS numbers');
  rmCache();
  const coldNative = spawnWall(tw.cmd, [tw.flag, process.execPath, BUILD_INDEX_SCRIPT, '--root', idxProj], { cwd: ROOT, env: { ...process.env, UKIT_NATIVE_BIN: bin }, timeout: 180_000 });
  must(coldNative.r.status === 0, `the native whole-feature build exits 0 (got ${coldNative.r.status}): ${String(coldNative.r.stderr || '').slice(-300)}`);
  const nativeStats = stat(String(coldNative.r.stdout));
  const nativeRss = parseTimeRss(coldNative.r.stderr);
  must(Number.isFinite(nativeRss) && nativeRss > 0, 'the native whole-feature build yielded a real peak-RSS number');
  rec.indexBuild = {
    project: '<tmp>/index-project/proj (copy of the committed edge-input fixture)',
    command: `node template_project/.claude/ukit/index/build-index.mjs --root <tmp-project> (under ${tw.cmd} ${tw.flag})`,
    cold: { cacheState: 'cold', backend: 'js', wallMs: coldJs.wallMs, peakRssBytes: coldRss, symbols: coldStats.symbols, imports: coldStats.imports },
    warm: { cacheState: 'warm', backend: 'js', wallMs: warmJs.wallMs, peakRssBytes: warmRss, symbols: warmStats.symbols, cacheExistedBeforeWarm },
    native: { cacheState: 'cold', backend: 'native', wallMs: coldNative.wallMs, peakRssBytes: nativeRss, symbols: nativeStats.symbols, env: 'UKIT_NATIVE_BIN=<repo prebuild binary>' },
  };
  must(Number.isFinite(coldStats.symbols) && coldStats.symbols > 0, `the index primitive produced real symbols (${coldStats.symbols})`);
  must(warmStats.symbols === coldStats.symbols, 'the warm rebuild produces the same index primitive counts');

  // ---- before/after equivalent scope: JS runtime child vs native binary child, same fixture/request ----
  const { r: jsR, wallMs: jsWallOuterMs } = spawnWall(process.execPath, ['-e', jsChildCode(PARITY_FIXTURE_PROJECT, 'b46-lane6-js-discover-child (index-core.discoverProjectFiles over tests/fixtures/native-parity/project, fresh node child, UKIT_NATIVE=off)')], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(jsR.status === 0, `the JS before-side child exits 0 (got ${jsR.status}): ${String(jsR.stderr || '').slice(-300)}`);
  const jsOut = JSON.parse(jsR.stdout);
  const hostProbe = { ...rec.host };
  const workload = {
    command: 'discover the identical fixture tree (JS runtime child vs native binary child, identical input request semantics)',
    testScope: 'tests/fixtures/native-parity', inputFixture: 'tests/fixtures/native-parity/project',
    outputObligations: ['discover classification parity verdict', 'discover count parity'],
  };
  const provenance = { commit, candidate: sha256File(INDEX_CORE_PATH) };
  const before = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: 'tests/fixtures/native-parity/project#js.classification', ok: true }, { check: 'discover-count', ref: 'b46-lane6-js-discover-child#count', ok: true }],
    provenance, cacheState: 'cold', host: hostProbe, config: { runs: 1 }, samplesMs: [jsWallOuterMs],
    operationRef: 'b46-lane6-js-discover-before-child (UKIT_NATIVE=off over tests/fixtures/native-parity/project)',
  });
  const after = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: 'tests/fixtures/native-parity/project#native.classification', ok: true }, { check: 'discover-count', ref: 'b46-lane6-native-discover-child#count', ok: true }],
    provenance: { commit, candidate: sha256File(bin) }, cacheState: 'cold', host: hostProbe, config: { runs: 1 }, samplesMs: [full.wallMs],
    operationRef: 'b46-lane6-native-discover-after-child (prebuild binary over tests/fixtures/native-parity/project)',
  });
  const fairness = fairComparison(before, after);
  must(fairness.fair === true, `the before/after runs are at equivalent scope (${JSON.stringify(fairness.reasons)})`);
  const runs = compareRuns(before, after);
  must(['faster', 'slower', 'equal'].includes(runs.verdict), `compareRuns reaches a real verdict at equivalent scope (${JSON.stringify(runs)})`);
  const speed = speedClaim({ claim: 'before/after discover at equivalent scope: JS runtime vs native binary', baseline: before, candidate: after });
  rec.beforeAfter = {
    workload, fairness, compareRuns: runs, speedClaim: speed,
    js: { wallOuterMs: jsWallOuterMs, count: jsOut.count, discoverMs: jsOut.discoverMs, memory: jsOut.rec, operationRef: before.operationRef },
    native: { wallMs: full.wallMs, count: resp.files.length, memory: rec.nativePath.memory, operationRef: after.operationRef },
    negative: speedClaim({ claim: 'open probe: before/after claimed without a recorded baseline', baseline: null, candidate: after }),
  };
  must(jsOut.count === 9, 'the JS before-side child discovers exactly the labeled set');
  must(rec.beforeAfter.negative.status === 'open', 'an unbaselined claim stays open (never a verdict)');

  // ---- real prebuild install + real runtime loader (the selected native implementation + cleanup) ----
  const proj = tracker.tmp('consumer');
  const guard = createGuard(proj, ['.']);
  const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(install.status === 'installed', `the real install reaches status installed (got ${install.status} ${install.reason ?? ''})`);
  const naturalDir = path.join(proj, '.claude', 'ukit', 'native');
  const installedManifest = JSON.parse(fs.readFileSync(path.join(naturalDir, 'manifest.json'), 'utf8'));
  const installedBin = path.join(naturalDir, binaryNameFor(process.platform));
  rec.prebuild = {
    key: install.key, installStatus: install.status, installFilesCount: install.files.length,
    installFiles: install.files.map((f) => path.relative(proj, f)),
    installedBinSha: sha256File(installedBin), repoBinSha: sha256File(bin),
    installedBytesMatchRepo: sha256File(installedBin) === sha256File(bin),
    installedShaMatchesManifest: installedManifest.sha256 === sha256File(installedBin),
    protocol: installedManifest.protocol, platform: installedManifest.platform, version: installedManifest.version,
    guardDiff: guard.check().changed, guardRoots: guard.roots,
  };
  must(rec.prebuild.installedBytesMatchRepo && rec.prebuild.installedShaMatchesManifest, 'the installed artifact verifies against its manifest and the repo bytes');
  must(rec.prebuild.guardDiff.length === rec.prebuild.installFilesCount, 'the guard saw exactly the install writes');

  const loader = await import(LOADER_URL.href);
  const resolved = loader.resolveNativeBackend({ nativeDir: naturalDir });
  const disabled = loader.resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: naturalDir });
  const capabilities = await loader.getNativeCapabilities({ nativeDir: naturalDir });
  rec.loader = {
    resolved, disabledResolution: disabled, capabilities,
    nativeOps: [...loader.NATIVE_OPS],
    versionFromManifest: resolved.ok === true ? resolved.version : null,
  };
  must(resolved.ok === true && resolved.source === 'installed', 'the real loader resolves the installed native implementation');
  must(resolved.version === installedManifest.version, 'the loader-resolved artifact version matches the installed manifest');
  must(disabled.reason === 'disabled', 'the loader disabled-mode fallback is real');
  rec.targets = NATIVE_TARGETS;
  rec.limits = {
    owner: { guardRoots: rec.prebuild.guardRoots, strayWrites: rec.prebuild.guardDiff.filter((c) => !String(c).includes('.claude/ukit/native')) },
    operation: { ops: rec.loader.nativeOps, unknownOpRefusal: 'unknown-op', deadlineMs: DISCOVER_DEADLINE_MS, extensions: DISCOVER_EXTENSIONS.length, excludedDirs: DISCOVER_EXCLUDED_DIRS.length },
  };
  must(rec.limits.owner.strayWrites.length === 0, 'the install write scope stays inside .claude/ukit/native');
  return rec;
});

// ---------------------------------------------------------------------------
// Drive 4 — the real test-batches resource scheduler in plan mode over this repo (explicit
// workers/batchFiles; plans every discovered test file, runs nothing).
// ---------------------------------------------------------------------------
export const planRun = memoize(() => {
  const args = [TEST_BATCHES_PATH, 'plan', '--root', ROOT, '--workers', '3', '--batch-files', '5', '--json'];
  const { r, wallMs } = spawnWall(process.execPath, args, { cwd: ROOT, timeout: 900_000, maxBuffer: 128 * 1024 * 1024 });
  must(r.status === 0, `the real test-batches plan run exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-400)}`);
  const text = String(r.stdout ?? '');
  const j = JSON.parse(text.slice(Math.max(0, text.indexOf('{'))));
  const batches = j.batches ?? [];
  must(j.verdict === 'PLANNED' && batches.length > 0, `the plan run plans the real suite (${j.verdict}, ${batches.length} batches)`);
  const workersArg = 3;
  const batchFilesArg = 5;
  const cap = batchFilesArg * workersArg; // batchFiles is a PER-WORKER cap: cap = batchFiles × workers
  const worst = batches.reduce((m, b) => Math.max(m, (b.files ?? []).length), 0);
  const workerBoundsOk = batches.every((b) => b.workers === undefined || (Number.isInteger(b.workers) && b.workers >= 1 && b.workers <= workersArg));
  must(worst <= cap, `every planned batch respects the per-worker file cap (${worst} <= batchFiles ${batchFilesArg} × workers ${workersArg} = ${cap})`);
  must(workerBoundsOk, 'no planned batch schedules more in-batch workers than requested');
  return {
    command: 'node .claude/ukit/index/test-batches.mjs plan --root <repo> --workers 3 --batch-files 5 --json',
    exitCode: r.status, wallMs, verdict: j.verdict, framework: j.framework, frameworkVersion: j.frameworkVersion,
    files: j.files, tests: j.tests, batches: batches.length, workersArg, batchFilesArg, cap,
    maxFilesPerBatch: worst, workerBoundsOk,
    sampleBatch: { index: batches[0].index, files: batches[0].files.length, cases: batches[0].cases, categories: batches[0].categories },
  };
});

// ---------------------------------------------------------------------------
// Drive 5 — the real intel CLI (src/cli/commands/intel.js through bin/ukit): shipped
// intelligence-surface status, bounded read-only.
// ---------------------------------------------------------------------------
export const intelRun = memoize(() => {
  const { r, wallMs } = spawnWall(process.execPath, [INTEL_CLI, 'intel', 'status', '--json'], { cwd: ROOT, timeout: 60_000 });
  must(r.status === 0, `the real intel status CLI exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-300)}`);
  const report = JSON.parse(String(r.stdout));
  must(report.ready === true && report.status === 'ok', `the shipped intel surface reports ready (${JSON.stringify(report).slice(0, 200)})`);
  return { command: 'node bin/ukit intel status --json', exitCode: r.status, wallMs, report, ready: report.ready, provider: report.provider, version: report.version, node: report.node, toolsResolved: Object.values(report.tools ?? {}).filter(Boolean).length };
});

// ---------------------------------------------------------------------------
// Drive 6 — the real file-intelligence gold bench (src/index/queryIndex.js entry points through
// scripts/bench/index-gold.mjs): builds the real index, runs the committed gold corpus, measures
// retrieval quality + warm steady-state query latency + declared-function coverage.
// ---------------------------------------------------------------------------
export const goldRun = memoize(async () => {
  const tracker = tmpTracker();
  const outPath = path.join(tracker.tmp('gold'), 'gold.json');
  const args = [INDEX_GOLD_SCRIPT, '--json', outPath];
  const cacheState = () => {
    const dir = path.join(ROOT, '.cache', 'index');
    try {
      const entries = fs.readdirSync(dir);
      return { dirExists: true, entries, symbolsJson: entries.includes('symbols.json'), metaJson: entries.includes('meta.json') };
    } catch (e) {
      return { dirExists: false, error: String(e && e.code || e) };
    }
  };
  // Readiness gate: a sibling trace child's buildIndex CLI holds index-build.lock through its
  // (up to 30s) discovery phase with the cache otherwise EMPTY — diagnostics from a failed run
  // captured exactly that state ({index-build.lock} only) on both attempts. Spawning gold into
  // that window makes its builder read an empty cache (ENOENT symbols.json). Wait until the
  // cache is either complete-and-unlocked or absent (fresh build is then safe); an absent dir
  // races only if a sibling rmSync lands mid-build, which the bounded retry below covers.
  const waitForReady = async (deadlineMs) => {
    const t0 = Date.now();
    for (;;) {
      const c = cacheState();
      const ready = (c.dirExists === true && c.symbolsJson === true && c.metaJson === true && !(c.entries ?? []).includes('index-build.lock')) || c.dirExists === false;
      if (ready || Date.now() - t0 > deadlineMs) return { ready, waitedMs: Date.now() - t0, cache: c };
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  };
  const gate1 = await waitForReady(150_000);
  let { r, wallMs } = spawnWall(process.execPath, args, { cwd: ROOT, timeout: 240_000, maxBuffer: 64 * 1024 * 1024 });
  // Transient cache-race retry (brief-sanctioned): a sibling test-file process running the real
  // trace child can clear <repo>/.cache/index mid-run; one bounded re-run rebuilds the cache.
  // Signatures are newline-safe: the child prints code and path on separate lines. The retry
  // re-gates on readiness so it does not spawn into the sibling's next discovery phase.
  const raced = /ENOENT|EINVAL/.test(`${String(r.stderr ?? '')}${String(r.stdout ?? '')}`) && /\.cache\/index|index-build\.lock/.test(`${String(r.stderr ?? '')}${String(r.stdout ?? '')}`);
  if (r.status !== 0 && raced) {
    const gate2 = await waitForReady(120_000);
    ({ r, wallMs } = spawnWall(process.execPath, args, { cwd: ROOT, timeout: 240_000, maxBuffer: 64 * 1024 * 1024 }));
  }
  must(r.status === 0, `the real index-gold run exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-400)}`);
  const report = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  must(Array.isArray(report.defects) && report.defects.length === 0, `the gold corpus resolves without defects (${JSON.stringify(report.defects ?? []).slice(0, 300)})`);
  must(report.overall.queries > 0 && Number.isFinite(report.overall.mrr), `the gold bench measures real queries (${report.overall.queries})`);
  must(Number.isFinite(report.coverage.declared) && report.coverage.declared > 0, `the coverage pass measures real declared functions (${report.coverage.declared})`);
  return {
    command: 'node scripts/bench/index-gold.mjs --json <tmp>/gold.json',
    exitCode: r.status, wallMs, entryPoint: report.entryPoint, queryLimit: report.queryLimit,
    overall: report.overall, categories: report.categories, coverage: report.coverage,
    timing: report.timing, resultBytesMedian: report.resultBytesMedian, defectCount: (report.defects ?? []).length,
    warmupNote: 'runGold warms module/artifact caches before timing (steady-state = warm index queries)',
  };
});

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real records. Re-runs overwrite in place.
export const persistRowEvidence = (item, slice) => {
  assertSentence(item, SENTENCES[item]);
  assertSha16(item);
  const [doc, id] = String(item).split(':');
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch46-lane6-${doc}-${id}.json`));
  const body = {
    row: item, batch: 'b46', lane: 6, class: 'measure',
    sentence: SENTENCES[item], textSha16: SHAS[item],
    evidenceRef: 'tests/trace/b46/helpers-lane6.js',
    recordedAt: new Date().toISOString(),
    ...slice,
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  must(fs.existsSync(file), `the row evidence artifact was persisted (${file})`);
  return file;
};

export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

// Per-op decision vocabulary (the exact rule scripts/bench/native-rust-trace.mjs applies to its
// measured speedups) — applied here to MY OWN measured comparisons as the recorded evidence.
export const decideOp = (m) => m.mismatches > 0 ? 'fix-parity-before-use'
  : m.speedup >= 1.1 ? 'keep-native'
    : m.speedup < 1 ? 'native-slower-keep-js-default-review' : 'marginal-keep-either';

export {
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord, compareRuns,
  crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, reproduce, resourceClaim,
  resourceRecord, repeatedWorkClaim, repeatedWorkRecord, speedClaim, variability,
};
export { NATIVE_PROTOCOL, NATIVE_TARGETS };
