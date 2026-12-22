// Batch 47 lane 2 shared helper — TEST lane (class=test), MIXED grammar: V5-16 x15 (native) +
// V5-12 x5 (velocity). Every row's ledger gap names "Batch 23 re-triage (product, not n/a):
// no direct test yet — needs <…>" — closure = THIS lane's driving it()s ARE the missing asserting
// tests. Each one drives the REAL entry points pool-plan-b47.md `## Lane 2` names
// (src/native/prebuilds.js + the real prebuilds/ matrix, template_project loader + real native
// binary ops, scripts/bench/speed-compare.mjs gates, .claude/ukit/index/test-batches.mjs,
// .claude/ukit/index/post-edit-verify.mjs, real bin/ukit children over temp project roots +
// temp HOMEs) and asserts every operative clause of the master sentence on the real run output.
// NO registry/publish dependence: nothing here touches npm, git state or the network.
//
// Machinery mirrors tests/trace/b46/helpers-lane2.js (single-workstream grammar) re-keyed to the
// MIXED full-item-id grammar of tests/trace/b46/helpers-lane6.js. SELF-CONTAINED: imports nothing
// from b37..b46 or any other lane's helper. Runner: plain node test runner (node --test).
// Conventions:
//   - MIXED grammar: SENTENCES/SHAS are keyed the FULL item id ('<V5-XX:NNN>'); the driving test is
//     it(rowTitle('V5-XX:NNN', SENTENCES['V5-XX:NNN'], drive)) — the title byte-checks the sentence
//     against SENTENCES[item] and throws on drift;
//   - SHAS is the textSha16 table copied from lane2-rows.json (batch artifacts:
//     /Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/); module load hard-asserts the sha triple
//     (helper sentence <-> rows-file textSha16 <-> LIVE ledger row textSha) for all 20 keys — a
//     drifted table throws before any test runs;
//   - class=test rows produce NO per-row evidence artifacts (a normal test closure — the
//     assertion IS the closure), matching the b45/b46 test-lane convention;
//   - temp project roots / homes / package roots are tracked and torn down after each test.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The lane's real entry points, imported so the tests drive the REAL implementations.
import {
  NATIVE_PROTOCOL, NATIVE_TARGETS, PREBUILDS_DIR, PREBUILDS_MANIFEST, PREBUILDS_SUMS,
  binaryNameFor, detectLibc, findTarget, prebuildKeyFor, installNativePrebuild, sha256File,
} from '../../../src/native/prebuilds.js';
import {
  resolveNativeBackend, runNativeOp, nativeHashFiles, NATIVE_OPS, NATIVE_PROTOCOL_VERSION,
} from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import {
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  comparisonRow, compareRuns, crossCheckClock, fairComparison, optimizationGate,
  partitionByWorkload, repeatedWorkClaim, repeatedWorkRecord, reproduce, resourceClaim,
  resourceRecord, speedClaim, validateWorkload, variability, CACHE_STATES, UNKNOWN,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  availableMemoryMb, auditFileText, BUDGETS, classifyFile, createGuard, EXIT, parseArgs,
  parseTimeRss, TIME_BUDGETS_MS, timeWrapper,
} from '../../../.claude/ukit/index/test-batches.mjs';

export {
  NATIVE_PROTOCOL, NATIVE_TARGETS, PREBUILDS_DIR, PREBUILDS_MANIFEST, PREBUILDS_SUMS,
  binaryNameFor, detectLibc, findTarget, prebuildKeyFor, installNativePrebuild, sha256File,
  resolveNativeBackend, runNativeOp, nativeHashFiles, NATIVE_OPS, NATIVE_PROTOCOL_VERSION,
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  comparisonRow, compareRuns, crossCheckClock, fairComparison, optimizationGate,
  partitionByWorkload, repeatedWorkClaim, repeatedWorkRecord, reproduce, resourceClaim,
  resourceRecord, speedClaim, validateWorkload, variability, CACHE_STATES, UNKNOWN,
  availableMemoryMb, auditFileText, BUDGETS, classifyFile, createGuard, EXIT, parseArgs,
  parseTimeRss, TIME_BUDGETS_MS, timeWrapper,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH = 'b47';
export const LANE = 2;
export const BIN = path.join(ROOT, 'bin', 'ukit');
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');
export const SPEED_COMPARE_PATH = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const TEST_BATCHES_PATH = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const POST_EDIT_VERIFY_PATH = path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
export const LOADER_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs');
export const PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
export const PARITY_FIXTURE_PROJECT = path.join(PARITY_FIXTURE, 'project');
// Two real fixture files (small, committed bytes) the deterministic native hash drives use.
export const FIXTURE_FILES = ['src/calc.js', 'docs/readme.md'];

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
export const sha256FileSync = (p) => sha256Hex(fs.readFileSync(p));
export const hrNs = () => Number(process.hrtime.bigint());
export const hrMs = (startNs) => Math.round((hrNs() - startNs) / 1e6);
export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x > 0 && x < ceilingMs;
export const must = (cond, label) => { if (!cond) throw new Error(`b47 lane2 assertion failed: ${label}`); };

// Hermetic env for install/loader drives that must run with the native surface ENABLED regardless
// of the outer shell (an inherited UKIT_NATIVE=off must not mask the behavior under test).
export const envOn = () => ({ ...process.env, UKIT_NATIVE: '' });

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row, byte-copied from pool-plan-b47.md `## Lane 2`.
// MIXED lane: keys are the FULL item id ('<V5-XX:NNN>') because two workstreams share the lane.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-16:160': 'Keep the owner of canonical transition and cleanup responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-16:169': 'Specify how Windows, macOS, Linux, and supported runtime distinctions hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-16:171': 'Use the repository’s real schema and entry points for prebuilt npm matrix where their semantics are sufficient.',
  'V5-16:173': 'Reassess the chosen change for prebuilt npm matrix if it expands affected callers, supported behavior, or owner authority.',
  'V5-16:174': 'Scope prebuilt npm matrix to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-16:177': 'Define the real ready condition for prebuilt npm matrix using observable policy, source, and execution state.',
  'V5-16:188': 'Reuse findings from unchanged evidence when they already establish the real behavior of runtime packaging selector and operator recovery.',
  'V5-16:190': 'Keep the owner of missing target and failure diagnosis responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-16:192': 'Identify dependencies that must be resolved before runtime packaging selector and operator recovery can safely perform the intended effect.',
  'V5-16:193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps missing target and failure diagnosis.',
  'V5-16:200': 'Specify how runtime packaging selector and operator recovery hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-16:208': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of deterministic native tests, harness, and measured resource scheduling.',
  'V5-16:211': 'Keep legitimate custom settings and ownership protections effective along deterministic native tests, harness, and measured resource scheduling.',
  'V5-16:218': 'Resolve exactly where required validation for test performance engineering should happen before a downstream effect.',
  'V5-16:219': 'Reuse findings from unchanged evidence when they already establish the real behavior of deterministic native tests, harness, and measured resource scheduling.',
  'V5-12:188': 'Reuse findings from unchanged evidence when they already establish the real behavior of benchmark fixtures, counters, and observed environment.',
  'V5-12:190': 'Keep the owner of measurement hygiene and variability responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-12:192': 'Identify dependencies that must be resolved before benchmark fixtures, counters, and observed environment can safely perform the intended effect.',
  'V5-12:193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps measurement hygiene and variability.',
  'V5-12:194': 'Preserve known supported platform and host differences at benchmark fixtures, counters, and observed environment.',
};

// textSha16 from the batch 47 lane2-rows.json — asserted at module load and against the live ledger rows.
export const SHAS = {
  'V5-16:160': '77285db6bd623c0f',
  'V5-16:169': '1fbcfde26ac476d4',
  'V5-16:171': 'c76b4f631459fe01',
  'V5-16:173': '80832540e78ae4a3',
  'V5-16:174': '7af27bc3aa7e678f',
  'V5-16:177': '1729757d7a5655df',
  'V5-16:188': '8f1aff9673485577',
  'V5-16:190': 'c4be9db700b57667',
  'V5-16:192': '6ad6c55c4f8eccf9',
  'V5-16:193': '71a1543e85fd47a8',
  'V5-16:200': '5243daffc3451915',
  'V5-16:208': '9fa9c523df3094d1',
  'V5-16:211': '6761476bd46891b5',
  'V5-16:218': 'd0024be279bf9cf5',
  'V5-16:219': '3ce8004fef69c4a3',
  'V5-12:188': '1fe71fa59b110fd3',
  'V5-12:190': 'facf1ff1d3855ba1',
  'V5-12:192': '89671b003f607e19',
  'V5-12:193': '81f673e53c6d99b5',
  'V5-12:194': 'daa05b242b9fb13e',
};

// Canonical order = the rows-json order (rows 1-10 file A, rows 11-20 file B).
export const ROW_IDS = [
  'V5-16:160', 'V5-16:169', 'V5-16:171', 'V5-16:173', 'V5-16:174', 'V5-16:177',
  'V5-16:188', 'V5-16:190', 'V5-16:192', 'V5-16:193',
  'V5-16:200', 'V5-16:208', 'V5-16:211', 'V5-16:218', 'V5-16:219',
  'V5-12:188', 'V5-12:190', 'V5-12:192', 'V5-12:193', 'V5-12:194',
];

// Flip-safe gap ties: every lane row's recorded ledger gap begins with the re-triage no-direct-test
// directive this lane closes. Asserted only while the row is still partial; a flipped row reads done.
export const GAP = Object.fromEntries(ROW_IDS.map((item) => [item, 'no direct test yet']));

// MODULE-LOAD SHA TRIPLE GUARD — throws before any test runs on any drift (helper table vs
// lane-rows sha16 vs the LIVE ledger row's own textSha).
const ledgerCache = new Map();
function ledgerFor(doc) {
  if (!ledgerCache.has(doc)) {
    ledgerCache.set(doc, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${doc}.json`), 'utf8')));
  }
  return ledgerCache.get(doc);
}
if (Object.keys(SENTENCES).length !== 20 || Object.keys(SHAS).length !== 20 || Object.keys(GAP).length !== 20) {
  throw new Error('[b47 lane2] SENTENCES/SHAS/GAP must each hold exactly the 20 lane rows');
}
if (JSON.stringify([...Object.keys(SENTENCES)].sort()) !== JSON.stringify([...ROW_IDS].sort())) {
  throw new Error('[b47 lane2] SENTENCES keys are not exactly the 20 canonical row ids');
}
for (const item of ROW_IDS) {
  const sentence = SENTENCES[item];
  if (typeof sentence !== 'string') throw new Error(`[b47 lane2] no SENTENCES entry keyed '${item}'`);
  const actual = sha16(sentence);
  if (actual !== SHAS[item]) throw new Error(`[b47 lane2] sha16(SENTENCES['${item}']) = ${actual} but lane2-rows.json textSha16 = ${SHAS[item]}`);
  const row = ledgerRow(item);
  if (row.textSha !== SHAS[item]) throw new Error(`[b47 lane2] ledger ${item} textSha ${row.textSha} != pooled textSha16 ${SHAS[item]}`);
  if (!GAP[item]) throw new Error(`[b47 lane2] no GAP tie registered for '${item}'`);
}

/** Live ledger row for one full item id ('V5-XX:NNN') — read-only. */
export function ledgerRow(item) {
  const [doc, id] = String(item).split(':');
  const row = ledgerFor(doc).requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b47 lane2] ledger ${doc} has no row ${id}`);
  return row;
}

/**
 * Byte-guard required by every row: the passed sentence must equal SENTENCES[item] exactly, and the
 * helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(item, sentence) {
  if (SENTENCES[item] === undefined) throw new Error(`[b47 lane2] no SENTENCES entry for '${item}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[item]) {
    throw new Error(`[b47 lane2] sentence drift for '${item}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[item])}`);
  }
  if (sha16(SENTENCES[item]) !== SHAS[item]) {
    throw new Error(`[b47 lane2] sha16(SENTENCES['${item}']) ${sha16(SENTENCES[item])} != lane-rows textSha16 ${SHAS[item]}`);
  }
  return SENTENCES[item];
}

/**
 * Row identity against the LIVE ledger (read-only): the ledger row's textSha equals
 * sha16(master sentence) first 16 hex and the lane-rows sha. Flip-safe gap pin: a `partial` row must
 * still carry its hard-coded ledger directive; a `done` row is accepted as closed; any other status
 * hard-errors.
 */
export function expectRowIdentity(item, titleString) {
  assertSentence(item, SENTENCES[item]);
  const row = ledgerRow(item);
  if (row.textSha !== sha16(SENTENCES[item])) {
    throw new Error(`[b47 lane2] ledger ${item} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[item])}`);
  }
  if (row.textSha !== SHAS[item]) {
    throw new Error(`[b47 lane2] ledger ${item} textSha ${row.textSha} != lane-rows textSha16 ${SHAS[item]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[item])) {
      throw new Error(`[b47 lane2] ledger gap for ${item} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b47 lane2] ${item} has unexpected ledger status ${row.status}`);
  }
  if (titleString !== undefined) {
    if (!String(titleString).includes(`[${item}]`)) throw new Error(`[b47 lane2] it() title must carry the full item id [${item}]`);
    if (!String(titleString).includes(SENTENCES[item])) throw new Error(`[b47 lane2] it() title must byte-contains the master sentence verbatim`);
  }
  return row;
}

// it() title for one row (b46 lane6 mixed grammar): `[<item>] "<exact master sentence>" — <drive>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename) and
// the drive argument must be the one-line "driven: <what the test really does>" description.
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

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function teardownSharedDrives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

const put = (root, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
export { put };
export const writeJsonAt = (root, rel, data) => put(root, rel, JSON.stringify(data, null, 2));

export function snapshotTree(root, skip = []) {
  const out = {};
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip.some((s) => r === s || r.startsWith(`${s}/`))) continue;
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        out[r] = sha16(`link:${fs.realpathSync(p)}`);
      } else if (e.isDirectory()) walk(p, r);
      else out[r] = sha256Hex(fs.readFileSync(p));
    }
  };
  walk(root, '');
  return out;
}
export function treeDiff(before, after) {
  const added = Object.keys(after).filter((k) => !(k in before));
  const removed = Object.keys(before).filter((k) => !(k in after));
  const changed = Object.keys(after).filter((k) => k in before && after[k] !== before[k]);
  return { added, removed, changed };
}

// ---------------------------------------------------------------- child-process drives

export function runNode(args, { cwd = ROOT, env = {}, timeout = 180000, input = '' } = {}) {
  const childEnv = { ...process.env, ...env };
  // Strip the enclosing runner's child context: a nested `node --test` that inherits
  // NODE_TEST_CONTEXT routes its TAP over the runner IPC instead of stdout — fixture drives
  // (and every other spawned node child) must run standalone.
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, args, {
    cwd, env: childEnv, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, input,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// The REAL installed CLI: node <repo>/bin/ukit <args> with cwd = the consumer project, HOME = temp.
export function runUkit(args, { cwd, home, env = {}, timeout = 180000 } = {}) {
  const childEnv = { ...process.env, HOME: home, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, env: childEnv, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// Wall-clock around a real spawn (every measured wall in this lane comes from this helper).
export const spawnWall = (cmd, args, opts = {}) => {
  const t = performance.now();
  const childEnv = { ...process.env, ...(opts.env ?? {}) };
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 240_000, maxBuffer: 128 * 1024 * 1024, ...opts, env: childEnv });
  return { r, wallMs: +(performance.now() - t).toFixed(2) };
};

// A real deterministic measured operation for a fresh child: hash a real fixture file `times`
// times, then report the operation wall (event-derived, inside the child), the child's whole
// process wall and its own captured resource record (the measured side owns its canonical records).
export function measuredChildCode(file, times, label) {
  return `
const { captureResource, repeatedWorkRecord } = await import(${JSON.stringify(new URL(SPEED_COMPARE_PATH, import.meta.url).href)});
const crypto = (await import('node:crypto')).default ?? (await import('node:crypto'));
const fs = (await import('node:fs')).default ?? (await import('node:fs'));
const data = fs.readFileSync(${JSON.stringify(file)});
const t0 = performance.now();
for (let i = 0; i < ${Number(times)}; i += 1) crypto.createHash('sha256').update(data).digest('hex');
const opMs = +(performance.now() - t0).toFixed(2);
process.stdout.write(JSON.stringify({
  label: ${JSON.stringify(label)},
  opMs,
  procMs: +performance.now().toFixed(2),
  bytes: data.length,
  resource: captureResource(${JSON.stringify(label)}),
  repeatedWork: repeatedWorkRecord({ counts: { 'fixture-sha256': ${Number(times)} }, operationRef: ${JSON.stringify(label)} }),
}));
`;
}

// A real measured child run: wallMs is the independent parent-side wall clock; the JSON carries the
// child-owned canonical records (operationMs, processMs, resource, repeatedWork).
export function measureChild(file, times, label, opts = {}) {
  const { r, wallMs } = spawnWall(process.execPath, ['--input-type=module', '-e', measuredChildCode(file, times, label)], {
    encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024, ...opts,
  });
  must(r.status === 0, `the measured child (${label}) exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-400)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  return { wallMs, ...out, stdout: r.stdout, stderr: r.stderr };
}

// ---------------------------------------------------------------- prebuild drives

// The repo prebuild binary + key for THIS host (every host-side native comparison uses these bytes).
export const hostKey = () => prebuildKeyFor();
export const repoBinPath = (key = hostKey()) => {
  const target = findTarget(key);
  must(target, `host key ${key} is one of the shipped targets`);
  const bin = path.join(REPO_PREBUILD_DIR, key, binaryNameFor(target.platform));
  must(fs.existsSync(bin), `the repo prebuild binary for ${key} exists (${bin})`);
  return bin;
};

// A fresh empty temp project root (consumer side of every install drive).
export function freshProject(tag) {
  const root = mkTmp(`${tag}-`);
  fs.mkdirSync(root, { recursive: true });
  return root;
}

/**
 * A REAL-schema prebuilds package root built in temp from the repo's own prebuilds/ layout:
 * prebuilds/manifest.json (protocol, version, per-key sha256/size) + prebuilds/<key>/<binary>.
 * Used to drive changed-source / stale-source / protocol states WITHOUT touching repo state.
 */
export function buildPackageRoot(tag, { key = hostKey(), version = `${PKG_VERSION}-b47a`, protocol = NATIVE_PROTOCOL } = {}) {
  const pkg = mkTmp(`${tag}-`);
  const target = findTarget(key);
  must(target, `buildPackageRoot key ${key} is a shipped target`);
  const binSrc = repoBinPath(key);
  const bytes = fs.readFileSync(binSrc);
  const sha = sha256Hex(bytes);
  fs.mkdirSync(path.join(pkg, PREBUILDS_DIR, key), { recursive: true });
  fs.writeFileSync(path.join(pkg, PREBUILDS_DIR, key, binaryNameFor(target.platform)), bytes);
  const manifest = {
    protocol,
    version,
    targets: { [key]: { sha256: sha, size: bytes.length } },
  };
  fs.writeFileSync(path.join(pkg, PREBUILDS_DIR, PREBUILDS_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return { pkg, key, sha, bytes, size: bytes.length, version, protocol, manifestPath: path.join(pkg, PREBUILDS_DIR, PREBUILDS_MANIFEST), binSrc };
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b47-lane2-worktree-unknown-commit';
  }
  return commitCache;
}

// A fair-comparison workload record shared by this lane's measured-gate drives (the exact shape
// validateWorkload accepts): real command, real scope, real fixture, real output obligations.
export const laneWorkload = (command, testScope, inputFixture, obligations) => ({
  command, testScope, inputFixture, outputObligations: obligations,
});
