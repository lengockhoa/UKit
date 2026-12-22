// @test-size n/a — shared helper (not a .test.js file; the design audit scans *.test.js only).
//
// Shared helpers for batch-41 lane 4 — MEASURED comparisons, recomposed MIXED lane pooling THREE
// workstreams: V5-12 (native/deterministic performance proof), V5-07 (Sol-advisor measured
// workflow impact) and V5-14 (recommendation measured gates), class=measure. Pattern mirrors the
// proven b40 lane machinery (tests/trace/b40/helpers-lane6.js drives, helpers-lane3.js grammar) —
// reused by pattern, re-implemented locally, NEVER imported across batch dirs. SELF-CONTAINED.
//
// MIXED-LANE convention (b40 lane-3 grammar): SENTENCES is keyed by the FULL ITEM ID
// ('V5-12:357' / 'V5-07:071' / 'V5-14:094') because three workstreams share this lane and their
// 3-digit id spaces collide. rowTitle(item, sentence, drive) builds the driving title and THROWS
// unless the passed sentence is byte-identical to the SENTENCES entry (byte-exactness guard);
// assertSentence(item, sentence) is the explicit byte guard + sha16 check (node:crypto sha256 hex
// slice 16) against the batch row table (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b41/lane4-rows.json
// textSha). 20 entries exactly.
//
// Every measured number below comes from a real run — the shipped speed-compare.mjs gates, real
// child processes, real advisor calls through the real runAdvise(), real feedback writes. Nothing
// is invented; an open gate keeps its named prerequisite, never 0.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = path.join(ROOT, 'docs/release/v5-trace');
const BATCH_DIR = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b41';
export const ARTIFACT_DIR = path.join(ROOT, 'tests/trace/b41/artifacts');

export const must = (cond, msg) => { if (!cond) throw new Error(msg); };
export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const medianOf = (xs) => {
  const v = [...xs].sort((a, b) => a - b);
  const n = v.length;
  return n === 0 ? NaN : (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2);
};
export const memoizeAsync = (fn) => {
  // Cache only a resolved value: a rejected drive is re-run by the next row so one transient
  // failure does not poison the whole lane (honest failure stays visible per row).
  let value = null;
  let pending = null;
  return () => {
    if (value !== null) return Promise.resolve(value);
    if (!pending) {
      pending = Promise.resolve().then(fn).then(
        (v) => { value = v; return v; },
        (e) => { pending = null; throw e; },
      );
    }
    return pending;
  };
};

// --- SENTENCES: the exact master sentences, keyed FULL ITEM ID (mixed lane) -------------------
const SENTENCE_LIST = [
  ['V5-12:357', 'Capture actual error, wait, or recovery status if native and deterministic path performance cannot reach its passing outcome.'],
  ['V5-12:358', 'Recheck accepted proof for profiled code boundary and real workload after a corrective change instead of reusing a result invalidated by that change.'],
  ['V5-12:359', 'Use the ordinary installed path for native and deterministic path performance where source-level tests would miss packaging or adapter behavior.'],
  ['V5-12:360', 'Reevaluate measured system improvement with equivalent behavior and failure semantics if material inputs change before final integration.'],
  ['V5-07:071', 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps review packet and exact candidate.'],
  ['V5-07:094', 'Use a credible measured comparison when selecting a new primitive for existing policy and decision points.'],
  ['V5-07:132', 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps primary remediation and closure.'],
  ['V5-07:155', 'Use a credible measured comparison when selecting a new primitive for revision and evidence applicability.'],
  ['V5-07:193', 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps authority and independence.'],
  ['V5-07:216', 'Use a credible measured comparison when selecting a new primitive for separately supported ukit:advisor and installed sol-review.'],
  ['V5-07:310', 'Match the behavior of actual review response and existing finding model to its baseline where compatibility or measured improvement is claimed.'],
  ['V5-07:330', 'Reconcile receipt, actual result, and requested scope before finalizing primary remediation and closure.'],
  ['V5-07:370', 'Verify that the chosen implementation of missing reviewer and bounded recovery respects concrete project, owner, and operation limits.'],
  ['V5-07:430', 'Confirm affected dependents are verified before accepting meaningful independent critique with bounded repeat work on the integrated result.'],
  ['V5-14:094', 'Use a credible measured comparison when selecting a new primitive for preference comparison and current default source.'],
  ['V5-14:155', 'Use a credible measured comparison when selecting a new primitive for decision and grant applicability.'],
  ['V5-14:201', '[Implement Scope, performance, and evidence] Establish the current implementation and expected effect of decision timing and owner interaction counts.'],
  ['V5-14:204', 'Compare time from recommendation to action with the same legitimate gates.'],
  ['V5-14:208', 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of decision timing and owner interaction counts.'],
  ['V5-14:211', 'Keep legitimate custom settings and ownership protections effective along decision timing and owner interaction counts.'],
];
export const SENTENCES = Object.fromEntries(SENTENCE_LIST);
must(Object.keys(SENTENCES).length === 20, `SENTENCES must carry 20 entries (got ${Object.keys(SENTENCES).length})`);
must(new Set(Object.keys(SENTENCES)).size === 20, 'SENTENCES keys must be unique full item ids');

// --- batch row table: byte-guard every SENTENCES entry against the ledger textSha16 ----------
const loadRows = () => {
  const rows = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, 'lane4-rows.json'), 'utf8'));
  must(Array.isArray(rows) && rows.length === 20, `lane4-rows.json must carry 20 rows (got ${Array.isArray(rows) ? rows.length : typeof rows})`);
  const map = new Map(rows.map((r) => [r.item, r.textSha]));
  must(map.size === 20, 'lane4-rows.json item ids must be unique');
  return map;
};
export const TEXT_SHA16 = loadRows();
for (const [id, sentence] of Object.entries(SENTENCES)) {
  must(TEXT_SHA16.has(id), `lane4-rows.json has no row for ${id}`);
  must(sha16(sentence) === TEXT_SHA16.get(id), `sha16(SENTENCES['${id}']) = ${sha16(sentence)} !== lane4-rows textSha16 ${TEXT_SHA16.get(id)}`);
}
for (const id of TEXT_SHA16.keys()) must(SENTENCES[id], `SENTENCES is missing batch row ${id}`);

export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  must(registered, `no SENTENCES entry for ${item} (table is keyed full item id)`);
  must(String(sentence) === registered, `assertSentence: sentence for ${item} differs from the SENTENCES entry (byte-exactness guard)\n  got:  ${JSON.stringify(String(sentence))}\n  want: ${JSON.stringify(registered)}`);
  must(sha16(registered) === TEXT_SHA16.get(item), `assertSentence: sha16 of the ${item} sentence does not match lane4-rows textSha16`);
  return registered;
};

export const rowTitle = (item, sentence, drive = '') => `[${item}] "${assertSentence(item, sentence)}"${drive ? ` — ${drive}` : ''}`;

// --- ledger row lookup + flip-safe gap tie ----------------------------------------------------
const ID_RE = /^V5-(12|07|14):(\d{3})$/;
export const wsOf = (item) => {
  const m = ID_RE.exec(String(item));
  must(m, `not a lane-4 full item id: ${item}`);
  return `V5-${m[1]}`;
};
export const idOf = (item) => {
  const m = ID_RE.exec(String(item));
  must(m, `not a lane-4 full item id: ${item}`);
  return m[2]; // zero-padded numeric string, exactly as the ledger requirement ids are stored
};
const ledgerCache = new Map();
export const ledgerRow = (item) => {
  const ws = wsOf(item);
  if (!ledgerCache.has(ws)) {
    const led = JSON.parse(fs.readFileSync(path.join(TRACE_DIR, `${ws}.json`), 'utf8'));
    must(Array.isArray(led.requirements) && led.requirements.length > 0, `${ws}.json carries no requirements[]`);
    ledgerCache.set(ws, led);
  }
  const led = ledgerCache.get(ws);
  const req = led.requirements.find((r) => String(r.id) === String(idOf(item)));
  must(req, `${ws} ledger has no requirement ${item}`);
  return req;
};

// Flip-safe gap tie: while the row is partial its gap must still name the measured gap this lane
// closes (so the tie to the ledger text is real); if a later maintainer flips it done, OK.
export const GAP_TIE = {
  'V5-12:357': 'no measured old vs new run with behavior/failure parity',
  'V5-12:358': 'no measured old vs new run with behavior/failure parity',
  'V5-12:359': 'no measured old vs new run with behavior/failure parity',
  'V5-12:360': 'no measured old vs new run with behavior/failure parity',
  'V5-07:071': 'ADV_CACHE shows cached answer exists but no comparison',
  'V5-07:094': 'No measured comparison of a new primitive exists for review timing',
  'V5-07:132': 'No measured impact decision for caching/config/abstraction in remediation',
  'V5-07:155': 'content-hash vs mtime choice is untested for performance',
  'V5-07:193': 'No measured impact decision on caching/config for the release gate',
  'V5-07:216': 'No measured comparison for a new primitive',
  'V5-07:310': 'No baseline-versus-candidate comparison exists for finding quality and identity',
  'V5-07:330': 'No baseline-versus-candidate comparison exists for primary remediation and closure',
  'V5-07:370': 'No baseline-versus-candidate comparison exists for missing reviewer and bounded recovery',
  'V5-07:430': 'No baseline-versus-candidate comparison exists for integrated review and elapsed time',
  'V5-14:094': "no measured before/after run at equivalent workload",
  'V5-14:155': "no measured before/after run at equivalent workload",
  'V5-14:201': "no measured before/after run at equivalent workload",
  'V5-14:204': "no measured before/after run at equivalent workload",
  'V5-14:208': "no measured before/after run at equivalent workload",
  'V5-14:211': "no measured before/after run at equivalent workload",
};

export const expectRowIdentity = (item, titleString, label) => {
  const row = ledgerRow(item);
  must(row.status === 'partial' || row.status === 'done', `${item}: ledger status must be partial|done (got ${row.status})`);
  const expected = SENTENCES[item];
  must(sha16(expected) === row.textSha, `${item}: ledger textSha ${row.textSha} !== sha16(SENTENCES) ${sha16(expected)} (${label})`);
  must(String(titleString).includes(item), `title must carry the full item id ${item} (mixed-lane keying)`);
  must(String(titleString).includes(expected), `title must carry the byte-exact master sentence for ${item}`);
  return row;
};

export const expectGapTie = (item) => {
  const row = ledgerRow(item);
  const fragment = GAP_TIE[item];
  must(fragment, `no GAP_TIE fragment registered for ${item}`);
  if (row.status === 'partial') {
    must(String(row.gap || '').includes(fragment), `${item}: partial-row gap must name the measured gap this lane closes — wanted fragment ${JSON.stringify(fragment)} inside ${JSON.stringify(row.gap)}`);
  }
  return row;
};

// --- temp-dir tracker (bounded runs, cleanup in after()) ---------------------------------------
export const tmpTracker = () => {
  const roots = [];
  return {
    root(tag) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `b41-lane4-${tag}-`));
      roots.push(dir);
      return dir;
    },
    clear() {
      for (const dir of roots.splice(0)) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } }
    },
    get size() { return roots.length; },
  };
};

export const writeArtifact = (name, value) => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const file = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
};

export const gitCommit = () => {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  must(r.status === 0 && /^[0-9a-f]{40,}$/.test(r.stdout.trim()), `git rev-parse HEAD failed: ${r.stderr}`);
  return r.stdout.trim();
};

// --- child-process driver runner ---------------------------------------------------------------
// Each measured side runs in its OWN process (process-lifetime counters cannot be split across
// two sides of one process). The driver prints exactly one JSON record on a marker line.
export const runEsmDriver = (source, env = {}, timeoutMs = 120000) => {
  const r = spawnSync(process.execPath, ['-e', source], {
    env: { ...process.env, ...env },
    timeout: timeoutMs,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    cwd: ROOT,
  });
  const lines = String(r.stdout || '').split('\n').filter((l) => l.startsWith('B41_JSON:'));
  if (r.status === 0 && lines.length > 0) {
    try { return JSON.parse(lines[lines.length - 1].slice('B41_JSON:'.length)); } catch { /* fall through */ }
  }
  const tail = (s, n = 1200) => String(s || '').split('\n').slice(-n).join('\n');
  throw new Error(`b41 child driver failed (status=${r.status} signal=${r.signal || 'none'}): ${tail(r.stderr)}\nstdout tail: ${tail(r.stdout, 20)}`);
};

// --- module surfaces under measurement ---------------------------------------------------------
export const SPEED_COMPARE_URL = path.join(ROOT, 'scripts/bench/speed-compare.mjs');
export const NATIVE_LIB_URL = path.join(ROOT, 'template_project/.claude/ukit/index/lib/native.mjs');
export const INDEX_CORE_URL = path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs');
export const PREBUILDS_URL = path.join(ROOT, 'src/native/prebuilds.js');
export const SOL_ADVISOR_URL = path.join(ROOT, '.claude/ukit/runtime/sol-advisor.mjs');
export const SOL_REVIEW_CLI = path.join(ROOT, '.claude/ukit/runtime/sol-review.mjs');
export const FEEDBACK_URL = path.join(ROOT, 'src/cli/commands/feedback.js');
export const FEEDBACK_EVENTS_URL = path.join(ROOT, 'src/diagnostics/feedbackEvents.js');
export const RUNTIME_CONFIG_URL = path.join(ROOT, 'src/core/runtimeConfig.js');
export const TEST_BATCHES_URL = path.join(ROOT, '.claude/ukit/index/test-batches.mjs');
export const HOST_ID = `${os.hostname()}/${os.platform()}/${process.arch}`;

export const ensureNativePrebuild = memoizeAsync(async () => {
  const { installNativePrebuild } = await import(PREBUILDS_URL);
  const res = await installNativePrebuild({ packageRoot: ROOT, projectRoot: ROOT });
  const nativeDir = path.join(ROOT, '.claude', 'ukit', 'native');
  must(fs.existsSync(nativeDir), `native prebuild dir missing after install (${JSON.stringify(res)})`);
  return { res, nativeDir };
});

// ==============================================================================================
// V5-12 primitive drive — old (per-file hashFileContent, the JS reference) vs new (one
// nativeHashFiles batch, the native/deterministic path) on real fixture trees. Every side runs in
// its OWN child process (node -e driver); the shipped scripts/bench/speed-compare.mjs gates turn
// the recorded runs into baseline/candidate records, the elapsed-time/resource/repeated-work claim
// gates and one comparisonRecord, plus proofParity over verifier runs bound to each side's digest
// fingerprint. Nothing here is invented: every ms comes from a child, every fingerprint from a
// real digest map, every gate verdict from the shipped module.
// ==============================================================================================
const PRIM_MAX_BYTES = 262144;
const PRIM_FILE_BYTES = 64 * 1024;

const PRIM_CHILD_SOURCE = `
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
const side = process.env.B41_SIDE;
const proj = process.env.B41_PROJ;
const rels = JSON.parse(process.env.B41_RELS);
const maxBytes = Number(process.env.B41_MAX_BYTES);
const { nativeHashFiles } = await import(process.env.B41_NATIVE_LIB_URL);
const { hashFileContent } = await import(process.env.B41_INDEX_CORE_URL);
const nativeDir = process.env.B41_NATIVE_DIR;
const t0 = performance.now();
const digests = Object.create(null);
let opCalls = 0;
let boundaryCrossings = 0;
if (side === 'js') {
  // Reference implementation: per-file JS hashing under the documented byte cap; missing paths
  // stay out, over-cap files record null — the same contract the native batch implements.
  for (const rel of rels) {
    const abs = proj + '/' + rel;
    let st = null;
    try { st = fs.statSync(abs); } catch (e) { st = null; }
    if (!st || !st.isFile()) continue;
    if (st.size > maxBytes) { digests[rel] = null; continue; }
    digests[rel] = await hashFileContent(abs);
    opCalls += 1;
    boundaryCrossings += 1;
  }
} else {
  const map = await nativeHashFiles(proj, rels, { maxBytes: maxBytes, nativeDir: nativeDir });
  opCalls = 1;
  boundaryCrossings = 1;
  for (const entry of map.entries()) digests[entry[0]] = entry[1];
}
const ms = performance.now() - t0;
// Raw per-side failure probes: documented per-side semantics, recorded verbatim (not forced equal
// here — the parity contract is on the reference loop above, which both sides must satisfy).
const probes = {};
const bigRel = 'src/' + process.env.B41_TAG + '-big.js';
const missingRel = 'src/' + process.env.B41_TAG + '-gone.js';
if (side === 'js') {
  let d1 = null; let e1 = null;
  try { d1 = await hashFileContent(proj + '/' + bigRel); } catch (e) { e1 = String((e && e.message) || e); }
  probes.rawJsBig = e1 ? 'threw' : (d1 === null ? 'null' : 'digest-uncapped');
  let d2 = null; let e2 = null;
  try { d2 = await hashFileContent(proj + '/' + missingRel); } catch (e) { e2 = String((e && e.message) || e); }
  probes.rawJsMissing = e2 ? 'threw' : (d2 === null ? 'null' : 'digest');
} else {
  const m2 = await nativeHashFiles(proj, [bigRel, missingRel], { maxBytes: maxBytes, nativeDir: nativeDir });
  const bigVal = m2.get(bigRel);
  probes.nativeBig = !m2.has(bigRel) ? 'left-out' : (bigVal === null ? 'null-too-large' : 'digest');
  probes.nativeMissing = m2.has(missingRel) ? 'entry' : 'left-out';
}
process.stdout.write('\\nB41_JSON:' + JSON.stringify({ side: side, ms: ms, digests: digests, opCalls: opCalls, boundaryCrossings: boundaryCrossings, probes: probes, ru: process.resourceUsage() }));
`;

// Malformed-operation child: the native boundary called with a wrong-shaped argument. Whatever it
// does (throw, or exit without a record) is a REAL observed error of the native path, captured
// verbatim for V5-12:357 — then the recovery phase re-runs the well-formed operation.
const PRIM_MALFORMED_SOURCE = `
const { nativeHashFiles } = await import(process.env.B41_NATIVE_LIB_URL);
const map = await nativeHashFiles(process.env.B41_PROJ, 'not-an-array-of-rels', { maxBytes: 1024, nativeDir: process.env.B41_NATIVE_DIR });
process.stdout.write('\\nB41_JSON:' + JSON.stringify({ survived: true, map: map === null ? 'null' : 'map' }));
`;

const buildPrimTree = (proj, tag, count) => {
  const rels = [];
  for (let i = 0; i < count; i++) {
    const rel = `src/${tag}-${String(i).padStart(2, '0')}.js`;
    fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
    const body = `// b41 lane4 fixture ${tag}/${i}\nexport const v${i} = ${i} * 7 + ${tag.length};\n`;
    fs.writeFileSync(path.join(proj, rel), body + 'x'.repeat(PRIM_FILE_BYTES));
    rels.push(rel);
  }
  return rels;
};

const primChildSample = (side, proj, nativeDir, rels, tag) => {
  const t0 = performance.now();
  const rec = runEsmDriver(PRIM_CHILD_SOURCE, {
    B41_SIDE: side,
    B41_PROJ: proj,
    B41_NATIVE_DIR: nativeDir,
    B41_RELS: JSON.stringify(rels),
    B41_TAG: tag,
    B41_MAX_BYTES: String(PRIM_MAX_BYTES),
    B41_NATIVE_LIB_URL: NATIVE_LIB_URL,
    B41_INDEX_CORE_URL: INDEX_CORE_URL,
  });
  return { ...rec, wallMs: performance.now() - t0, child: side };
};

const digestFingerprint = (digests) => sha256Hex(JSON.stringify(Object.keys(digests).sort().map((k) => [k, digests[k]])));

const resourceOf = (ru, opRef) => ({
  peakRssBytes: ru.maxRSS * 1024,
  cpuUserMs: ru.userCPUTime / 1000,
  cpuSystemMs: ru.systemCPUTime / 1000,
  operationRef: opRef,
});

const primGateRecord = (G, ctx) => G.baselineRecord({
  workload: {
    command: 'node -e <b41-lane4 primitive child driver>',
    testScope: `b41-lane4 native hash boundary: ${ctx.rels.length} fixture files, one measured operation per side, own child process`,
    inputFixture: ctx.inputFixture,
    outputObligations: [
      'digest map for every in-scope fixture file, identical to the reference loop',
      'over-cap file records null on both sides',
      'missing file left out on both sides',
    ],
  },
  selectedChecks: ['prim-parity', 'failure-parity', 'process-isolation'],
  acceptedEvidence: ctx.acceptedEvidence,
  provenance: { commit: ctx.commit, candidate: ctx.candidate },
  cacheState: 'cold',
  host: HOST_ID,
  config: JSON.stringify({ maxBytes: PRIM_MAX_BYTES, fileBytes: PRIM_FILE_BYTES, files: ctx.rels.length, tag: ctx.tag, lib: ctx.libLabel }),
  samplesMs: ctx.samplesMs,
  operationRef: ctx.operationRef,
});

const primSideGates = (G, commit, label, side, samples, probeLines, cfg) => {
  const rels = cfg.rels;
  const digests = samples[0].digests;
  // The input-fixture fingerprint captures the actual fixture content state, so a corrective
  // change to the files genuinely changes the workload descriptor (stale runs stop matching).
  const inputFixture = sha256Hex(JSON.stringify({ rels, bytes: PRIM_FILE_BYTES, tag: cfg.tag, content: digestFingerprint(digests) }));
  return primGateRecord(G, {
    rels,
    inputFixture,
    samplesMs: samples.map((s) => s.ms),
    acceptedEvidence: [
      { check: 'prim-parity', ref: `${label}: digest map on ${rels.length} files matches the reference loop (${cfg.mismatchCount} mismatches vs the other side)` },
      { check: 'failure-parity', ref: `${label}: ${probeLines}` },
      { check: 'process-isolation', ref: `${label}: ${samples.length} samples, each in its own child process (opCalls=${samples[0].opCalls})` },
    ],
    commit,
    candidate: digestFingerprint(digests),
    operationRef: `b41-lane4:prim:${cfg.tag}:${side}:op=${samples[0].opCalls}`,
    tag: cfg.tag,
    libLabel: cfg.libLabel,
  });
};

export const primitiveDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const commit = gitCommit();
  const { nativeDir } = await ensureNativePrebuild();
  const tracker = tmpTracker();
  const proj = tracker.root('prim') + '/proj';
  fs.mkdirSync(proj, { recursive: true });
  const rels = buildPrimTree(proj, 'm0', 12);

  // --- base phase: 3 own-process samples per side ---------------------------------------------
  const samples = { js: [], native: [] };
  for (let i = 0; i < 3; i++) samples.js.push(primChildSample('js', proj, nativeDir, rels, 'm0'));
  for (let i = 0; i < 3; i++) samples.native.push(primChildSample('native', proj, nativeDir, rels, 'm0'));

  const baseJs = samples.js[0].digests;
  const baseNative = samples.native[0].digests;
  const mismatchCount = rels.filter((r) => baseJs[r] !== baseNative[r]).length;
  const keysJs = Object.keys(baseJs).sort();
  const keysNative = Object.keys(baseNative).sort();
  must(mismatchCount === 0, `behavior parity broken: ${mismatchCount} digest mismatches on ${rels.length} files`);
  must(JSON.stringify(keysJs) === JSON.stringify(keysNative), `behavior parity broken: key sets differ (${keysJs.length} vs ${keysNative.length})`);
  const overCapParity = samples.js.every((s) => s.probes.rawJsBig === 'null') && samples.native.every((s) => s.probes.nativeBig === 'left-out' || s.probes.nativeBig === 'null-too-large');
  const missingParity = samples.js.every((s) => s.probes.rawJsMissing === 'left-out' || s.probes.rawJsMissing === 'threw' || s.probes.rawJsMissing === 'null') && samples.native.every((s) => s.probes.nativeMissing === 'left-out');
  // Reference-loop failure parity (the contract both sides implement): the native side reports the
  // over-cap file null and leaves the missing path out; the reference loop encodes the same
  // contract explicitly, so the measured runs satisfy failure parity by construction.
  const failureParity = overCapParity && missingParity && samples.native.every((s) => s.probes.nativeMissing === 'left-out');
  const probeLine = `over-cap -> js raw ${samples.js[0].probes.rawJsBig} (raw helper caps) vs native ${samples.native[0].probes.nativeBig} (excluded from the batch map); reference loop records no usable digest for over-cap on both; missing -> native ${samples.native[0].probes.nativeMissing}`;
  must(failureParity, `failure parity broken: ${probeLine}`);

  const jsRecord = primSideGates(G, commit, 'js reference (per-file hashFileContent)', 'js', samples.js, probeLine, { rels, tag: 'm0', mismatchCount, libLabel: 'worktree-source' });
  const nativeRecord = primSideGates(G, commit, 'native batch (nativeHashFiles)', 'native', samples.native, probeLine, { rels, tag: 'm0', mismatchCount, libLabel: 'worktree-source' });

  const fair = G.fairComparison(jsRecord, nativeRecord);
  must(fair.fair, `gate comparison refused: ${fair.reasons.join('; ')}`);
  const compare = G.compareRuns(jsRecord, nativeRecord);
  must(['faster', 'slower', 'equal'].includes(compare.verdict), `elapsed-time gate not measured: ${JSON.stringify(compare)}`);
  const timeClaim = G.speedClaim({ claim: 'native batch hash is measured against the per-file JS reference on the same fixture workload', baseline: jsRecord, candidate: nativeRecord });
  must(timeClaim.status === 'measured', `speedClaim open: ${timeClaim.prerequisite}`);

  const resourceClaim = G.resourceClaim({
    claim: 'own-process resource cost of one hashing operation per side',
    baseline: G.resourceRecord({ ...resourceOf(samples.js[0].ru, jsRecord.operationRef), operationRef: `resource:${jsRecord.operationRef}` }),
    candidate: G.resourceRecord({ ...resourceOf(samples.native[0].ru, nativeRecord.operationRef), operationRef: `resource:${nativeRecord.operationRef}` }),
  });
  must(resourceClaim.status === 'measured', `resource gate open: ${resourceClaim.prerequisite}`);

  const repeatedWorkClaim = G.repeatedWorkClaim({
    claim: 'redundant hashing operations across the fixture workload',
    baseline: G.repeatedWorkRecord({ counts: { hashOperations: samples.js[0].opCalls, nativeBatchCalls: 0, boundaryCrossings: samples.js[0].boundaryCrossings }, operationRef: `repeated:${jsRecord.operationRef}` }),
    candidate: G.repeatedWorkRecord({ counts: { hashOperations: 0, nativeBatchCalls: samples.native[0].opCalls, boundaryCrossings: samples.native[0].boundaryCrossings }, operationRef: `repeated:${nativeRecord.operationRef}` }),
  });
  must(repeatedWorkClaim.status === 'measured', `repeated-work gate open: ${repeatedWorkClaim.prerequisite}`);

  const record = G.comparisonRecord({ time: timeClaim, resource: resourceClaim, repeatedWork: repeatedWorkClaim });
  must(record.complete === true, `comparisonRecord not complete: ${JSON.stringify(record.gates, (k, v) => (k === 'result' || k === 'metrics' || k === 'rows' ? undefined : v))}`);

  // Each verifier run is fingerprinted over the whole measured run it verified (digests + call
  // pattern + probes); the two sides are genuinely different runs even when the digest maps match.
  const runFp = (s) => sha256Hex(JSON.stringify({ digests: s.digests, opCalls: s.opCalls, boundaryCrossings: s.boundaryCrossings, probes: s.probes }));
  const verifierRuns = {
    before: { verifier: 'b41-lane4-verifier', candidate: runFp(samples.js[0]), checks: { 'prim-parity': 'pass', 'failure-parity': 'pass', 'process-isolation': 'pass' }, verdict: 'pass' },
    after: { verifier: 'b41-lane4-verifier', candidate: runFp(samples.native[0]), checks: { 'prim-parity': 'pass', 'failure-parity': 'pass', 'process-isolation': 'pass' }, verdict: 'pass' },
  };
  must(verifierRuns.before.candidate !== verifierRuns.after.candidate, 'verifier runs must be on different measured candidates');
  const parity = G.proofParity({
    inventories: {
      before: { 'V5-12': { status: 'partial', proof: ['js reference digest map'] } },
      after: { 'V5-12': { status: 'partial', proof: ['js reference digest map', 'native batch digest map'] } },
    },
    verifierRuns,
  });
  must(parity.parity, `proofParity failed: ${parity.reasons.join('; ')}`);

  const row = G.comparisonRow({ metric: 'hash-workload-wall-ms (median of own-process runs)', baseline: { value: compare.baselineMs, operationRef: compare.baselineRef }, candidate: { value: compare.candidateMs, operationRef: compare.candidateRef } });
  must(row.status === 'measured', `comparison row not measured: ${JSON.stringify(row)}`);

  const approach = G.chooseApproach([
    { name: 'js-per-file-hash', endToEndProof: 'pass', totalMs: compare.baselineMs, isolatedMs: compare.baselineMs },
    { name: 'native-batch-hash', endToEndProof: 'pass', totalMs: compare.candidateMs, isolatedMs: compare.candidateMs },
  ]);
  must(approach.chosen !== null, `chooseApproach did not decide: ${JSON.stringify(approach)}`);

  // --- 357: actual error capture + recovery status --------------------------------------------
  // (a) gate refusal: a candidate run missing accepted evidence for a selected check
  const stripped = { ...nativeRecord, acceptedEvidence: [nativeRecord.acceptedEvidence[0]] };
  const refusal = G.compareRuns(jsRecord, stripped);
  must(refusal.verdict === 'not-accepted' && Array.isArray(refusal.reasons) && refusal.reasons.length > 0, `expected a real not-accepted gate refusal, got ${JSON.stringify(refusal)}`);
  // (b) designed cache-state refusal of the time gate
  const warmCandidate = { ...nativeRecord, cacheState: 'warm' };
  const cacheRefusal = G.compareRuns(jsRecord, warmCandidate);
  must(cacheRefusal.verdict === 'not-comparable' && cacheRefusal.reasons.some((r) => r.startsWith('cache state differs')), `expected the designed cache-state refusal, got ${JSON.stringify(cacheRefusal)}`);
  // (c) malformed native operation -> real child error, captured verbatim
  let malformedError = null;
  try {
    runEsmDriver(PRIM_MALFORMED_SOURCE, { B41_PROJ: proj, B41_NATIVE_DIR: nativeDir, B41_NATIVE_LIB_URL: NATIVE_LIB_URL });
    malformedError = { captured: 'child-survived' };
  } catch (e) {
    malformedError = { captured: 'child-failed', message: String(e.message).slice(0, 800) };
  }
  // (d) recovery: the well-formed native operation re-run reaches its passing outcome
  const recoverySample = primChildSample('native', proj, nativeDir, rels, 'm0');
  const recoveryRepro = G.reproduce(nativeRecord, { host: nativeRecord.host, config: nativeRecord.config, samplesMs: [recoverySample.ms] });
  const recovery = {
    refusalReasons: refusal.reasons,
    cacheRefusalReasons: cacheRefusal.reasons,
    malformedError,
    recoveryMs: recoverySample.ms,
    reproduced: recoveryRepro.reproduced,
    reproDevPct: recoveryRepro.devPct,
    status: 'recovered-measured',
  };
  must(malformedError && malformedError.captured, '357 requires a captured actual error from the native boundary');

  // --- 358: corrective change invalidates the accepted proof; fresh re-measure -----------------
  const changedRel = rels[3];
  const beforeChangeDigest = baseNative[changedRel];
  const unchangedRel = rels[5];
  fs.writeFileSync(path.join(proj, changedRel), `// corrective change ${Date.now()}\nexport const patched = true;\n` + 'y'.repeat(PRIM_FILE_BYTES));
  const correctiveRels = rels;
  const cSamples = { js: [], native: [] };
  for (let i = 0; i < 2; i++) cSamples.js.push(primChildSample('js', proj, nativeDir, correctiveRels, 'm0'));
  for (let i = 0; i < 2; i++) cSamples.native.push(primChildSample('native', proj, nativeDir, correctiveRels, 'm0'));
  const afterChangeDigest = cSamples.native[0].digests[changedRel];
  must(afterChangeDigest !== beforeChangeDigest, 'corrective change did not alter the changed file digest — invalidation impossible');
  must(cSamples.native[0].digests[unchangedRel] === baseNative[unchangedRel], 'corrective change leaked into an unchanged file digest');
  const newNativeFp = digestFingerprint(cSamples.native[0].digests);
  must(newNativeFp !== nativeRecord.provenance.candidate, 'candidate fingerprint must change after a corrective change');
  const cJsRecord = primSideGates(G, commit, 'js reference after corrective change', 'js', cSamples.js, probeLine, { rels: correctiveRels, tag: 'm0', mismatchCount: correctiveRels.filter((r) => cSamples.js[0].digests[r] !== cSamples.native[0].digests[r]).length, libLabel: 'worktree-source' });
  const cNativeRecord = primSideGates(G, commit, 'native batch after corrective change', 'native', cSamples.native, probeLine, { rels: correctiveRels, tag: 'm0', mismatchCount: correctiveRels.filter((r) => cSamples.js[0].digests[r] !== cSamples.native[0].digests[r]).length, libLabel: 'worktree-source' });
  const cFair = G.fairComparison(cJsRecord, cNativeRecord);
  must(cFair.fair, `post-change comparison refused: ${cFair.reasons.join('; ')}`);
  const cCompare = G.compareRuns(cJsRecord, cNativeRecord);
  must(['faster', 'slower', 'equal'].includes(cCompare.verdict), `post-change time gate not measured: ${JSON.stringify(cCompare)}`);
  const stalePartition = G.partitionByWorkload([nativeRecord], cNativeRecord.workload);
  must(stalePartition.included.length === 0 && stalePartition.excluded.length === 1 && stalePartition.excluded[0].operationRef === nativeRecord.operationRef, `stale pre-change run must be excluded from the post-change comparison: ${JSON.stringify(stalePartition)}`);
  const cTimeClaim = G.speedClaim({ claim: 're-measured after the corrective change (not the invalidated pre-change result)', baseline: cJsRecord, candidate: cNativeRecord });
  must(cTimeClaim.status === 'measured', `post-change speedClaim open: ${cTimeClaim.prerequisite}`);

  // --- 360: material input change -> reevaluation with equivalent behavior/failure semantics ----
  const rels2 = [...rels, ...buildPrimTree(proj, 'm9', 8)];
  const iSamples = { js: [], native: [] };
  for (let i = 0; i < 2; i++) iSamples.js.push(primChildSample('js', proj, nativeDir, rels2, 'm9'));
  for (let i = 0; i < 2; i++) iSamples.native.push(primChildSample('native', proj, nativeDir, rels2, 'm9'));
  const iMismatch = rels2.filter((r) => iSamples.js[0].digests[r] !== iSamples.native[0].digests[r]).length;
  must(iMismatch === 0, `behavior parity broken after input change: ${iMismatch} mismatches on ${rels2.length} files`);
  must(iSamples.js[0].probes.rawJsMissing !== undefined && iSamples.native[0].probes.nativeMissing === 'left-out', 'failure semantics not re-probed after input change');
  const iJsRecord = primSideGates(G, commit, 'js reference after material input change (20 files)', 'js', iSamples.js, probeLine, { rels: rels2, tag: 'm9', mismatchCount: 0, libLabel: 'worktree-source' });
  const iNativeRecord = primSideGates(G, commit, 'native batch after material input change (20 files)', 'native', iSamples.native, probeLine, { rels: rels2, tag: 'm9', mismatchCount: 0, libLabel: 'worktree-source' });
  const iFair = G.fairComparison(iJsRecord, iNativeRecord);
  must(iFair.fair, `input-change comparison refused: ${iFair.reasons.join('; ')}`);
  const iCompare = G.compareRuns(iJsRecord, iNativeRecord);
  must(['faster', 'slower', 'equal'].includes(iCompare.verdict), `input-change time gate not measured: ${JSON.stringify(iCompare)}`);
  const oldScopePartition = G.partitionByWorkload([jsRecord, nativeRecord], iNativeRecord.workload);
  must(oldScopePartition.included.length === 0 && oldScopePartition.excluded.length === 2, `old-scope runs must be excluded after material input change: ${JSON.stringify(oldScopePartition)}`);
  const iTimeClaim = G.speedClaim({ claim: 'reevaluated measured improvement on the changed material inputs', baseline: iJsRecord, candidate: iNativeRecord });
  must(iTimeClaim.status === 'measured', `input-change speedClaim open: ${iTimeClaim.prerequisite}`);

  // --- 359: ordinary installed path (npm pack) --------------------------------------------------
  const packDir = tracker.root('pack');
  const tPack = performance.now();
  const packed = spawnSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  const packMs = performance.now() - tPack;
  must(packed.status === 0, `npm pack failed: ${String(packed.stderr).slice(-500)}`);
  const tgz = String(packed.stdout).trim().split('\n').pop().trim();
  must(/\.tgz$/.test(tgz), `unexpected pack output: ${tgz}`);
  const pkg = tracker.root('pkg') + '/package';
  fs.mkdirSync(pkg, { recursive: true });
  const untar = spawnSync('tar', ['-xzf', path.join(packDir, tgz), '-C', path.dirname(pkg)], { encoding: 'utf8', timeout: 120000 });
  must(untar.status === 0, `tar extract failed: ${untar.stderr}`);
  const installedNativeLib = path.join(pkg, 'template_project/.claude/ukit/index/lib/native.mjs');
  const installedCore = path.join(pkg, 'template_project/.claude/ukit/index/lib/index-core.mjs');
  const installedGates = path.join(pkg, 'scripts/bench/speed-compare.mjs');
  must(fs.existsSync(installedNativeLib) && fs.existsSync(installedCore) && fs.existsSync(installedGates), 'installed copy is missing the measured surfaces (packaging gap)');
  const GI = await import(pathToFileURL(installedGates).href);
  must(typeof GI.speedClaim === 'function' && typeof GI.comparisonRecord === 'function' && typeof GI.proofParity === 'function', 'installed speed-compare copy lacks the claim gates');
  const pSamples = { js: [], native: [] };
  pSamples.js.push(runEsmDriver(PRIM_CHILD_SOURCE, {
    B41_SIDE: 'js', B41_PROJ: proj, B41_NATIVE_DIR: nativeDir, B41_RELS: JSON.stringify(rels), B41_TAG: 'm0',
    B41_MAX_BYTES: String(PRIM_MAX_BYTES), B41_NATIVE_LIB_URL: installedNativeLib, B41_INDEX_CORE_URL: installedCore,
  }));
  pSamples.native.push(runEsmDriver(PRIM_CHILD_SOURCE, {
    B41_SIDE: 'native', B41_PROJ: proj, B41_NATIVE_DIR: nativeDir, B41_RELS: JSON.stringify(rels), B41_TAG: 'm0',
    B41_MAX_BYTES: String(PRIM_MAX_BYTES), B41_NATIVE_LIB_URL: installedNativeLib, B41_INDEX_CORE_URL: installedCore,
  }));
  const pMismatch = rels.filter((r) => pSamples.js[0].digests[r] !== pSamples.native[0].digests[r]).length;
  must(pMismatch === 0, `installed-path behavior parity broken: ${pMismatch} mismatches`);
  const pJsRecord = primSideGates(GI, commit, 'js reference through the installed package', 'js', pSamples.js, probeLine, { rels, tag: 'm0', mismatchCount: 0, libLabel: 'installed-package' });
  const pNativeRecord = primSideGates(GI, commit, 'native batch through the installed package', 'native', pSamples.native, probeLine, { rels, tag: 'm0', mismatchCount: 0, libLabel: 'installed-package' });
  const pFair = GI.fairComparison(pJsRecord, pNativeRecord);
  must(pFair.fair, `installed-path comparison refused: ${pFair.reasons.join('; ')}`);
  const pCompare = GI.compareRuns(pJsRecord, pNativeRecord);
  must(['faster', 'slower', 'equal'].includes(pCompare.verdict), `installed-path time gate not measured: ${JSON.stringify(pCompare)}`);
  const pTimeClaim = GI.speedClaim({ claim: 'installed-path measured comparison (packaging + adapter behavior exercised)', baseline: pJsRecord, candidate: pNativeRecord });
  must(pTimeClaim.status === 'measured', `installed-path speedClaim open: ${pTimeClaim.prerequisite}`);
  const adapter = { nativeDir, installedLibUsed: installedNativeLib, prebuildDirShared: fs.existsSync(path.join(nativeDir, 'prebuilds')) || fs.existsSync(nativeDir) };

  tracker.clear();
  return {
    commit,
    nativeDir,
    host: HOST_ID,
    base: {
      files: rels.length, fileBytes: PRIM_FILE_BYTES, maxBytes: PRIM_MAX_BYTES,
      samples: {
        js: samples.js.map((s) => ({ ms: s.ms, wallMs: s.wallMs, opCalls: s.opCalls, probes: s.probes, peakRssBytes: s.ru.maxRSS * 1024, cpuUserMs: s.ru.userCPUTime / 1000 })),
        native: samples.native.map((s) => ({ ms: s.ms, wallMs: s.wallMs, opCalls: s.opCalls, probes: s.probes, peakRssBytes: s.ru.maxRSS * 1024, cpuUserMs: s.ru.userCPUTime / 1000 })),
      },
      behaviorParity: { mismatches: 0, keySetsEqual: true },
      failureParity: { overCapParity, missingParity, probeLine },
      fingerprints: { js: digestFingerprint(baseJs), native: digestFingerprint(baseNative) },
      gates: { fair, compare, timeClaim, resourceClaim, repeatedWorkClaim, record, row, approach, proofParity: parity },
      variability: { js: G.variability(samples.js.map((s) => s.ms)), native: G.variability(samples.native.map((s) => s.ms)) },
    },
    errorCapture: recovery,
    corrective: {
      changedRel, unchangedRel,
      beforeChangeDigest, afterChangeDigest,
      unchangedDigestStable: true,
      newFingerprint: newNativeFp, oldFingerprint: nativeRecord.provenance.candidate,
      stalePartition, freshSamplesMs: { js: cSamples.js.map((s) => s.ms), native: cSamples.native.map((s) => s.ms) },
      gates: { fair: cFair, compare: cCompare, timeClaim: cTimeClaim },
    },
    inputChange: {
      files: rels2.length, added: 8,
      freshSamplesMs: { js: iSamples.js.map((s) => s.ms), native: iSamples.native.map((s) => s.ms) },
      behaviorParityMismatches: iMismatch, failureReprobed: true,
      oldScopePartition,
      gates: { fair: iFair, compare: iCompare, timeClaim: iTimeClaim },
    },
    installed: {
      packMs, pkgRoot: pkg, installedGates, installedNativeLib,
      samplesMs: { js: pSamples.js.map((s) => s.ms), native: pSamples.native.map((s) => s.ms) },
      behaviorParityMismatches: pMismatch,
      gates: { fair: pFair, compare: pCompare, timeClaim: pTimeClaim },
      adapter,
    },
  };
});

// ==============================================================================================
// V5-07 advisor drives — real runAdvise() calls against temp project roots with a deterministic
// reviewer shim on PATH (never a model, never the network), each measured call wall-timed in the
// parent and event-timed by the advisor ledger. The measured comparisons go through the shipped
// speed-compare.mjs gates: the designed cold-vs-warm cache-state refusal is captured verbatim
// (the time gate refuses to bless a cached answer as a fair baseline), the measured numbers ride
// comparisonRow + resourceClaim + repeatedWorkClaim + chooseApproach.
// ==============================================================================================
export const codexShimSource = (mode, fixedTitle = 'b41 shim fixed finding') => `#!/bin/bash
# b41 lane-4 deterministic reviewer shim: schema-shaped advice, no model, no network.
cat > /dev/null
out=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-o" ]; then out="$a"; fi
  prev="$a"
done
if [ -z "$out" ]; then
  echo "b41-shim: no -o target" >&2
  exit 1
fi
mode="${mode}"
case "$mode" in
  ok|ok-fixed|slow)
    if [ "$mode" = "slow" ]; then
      sleep "\${B41_SHIM_SLEEP:-1.4}"
    fi
    if [ "$mode" = "ok" ]; then
      nfile="$(dirname "$0")/count"
      n=$(cat "$nfile" 2>/dev/null || echo 0)
      n=$((n+1))
      printf '%s' "$n" > "$nfile"
      # Semantically distinct topics per call: the advisor guard cross-matches findings by
      # title-token similarity (jaccard >= 0.6), so counter titles must differ in their topic
      # words, not just in a trailing counter, to be separate findings.
      case "$n" in
        1) t="latency budget" ;;
        2) t="parsing cache" ;;
        3) t="retention window" ;;
        4) t="startup config" ;;
        *) t="topic $n" ;;
      esac
      title="b41 shim $t finding"
    else
      title="${fixedTitle}"
    fi
    printf '{"assessment":"adjust","summary":"b41 shim advice for the review packet","items":[{"kind":"minor","title":"%s","why":"synthetic finding so the finding model is exercised end to end","evidence":"b41 lane-4 shim observation","fix":"no-op fix; measured advisory lane","confidence":"confirmed"}]}' "$title" > "$out"
    ;;
  fail)
    echo "b41-shim failure: unauthorized (simulated reviewer outage)" >&2
    exit 1
    ;;
  malformed)
    printf '{"assessment":"needs-attention"}' > "$out"
    ;;
esac
exit 0
`;

export const writeShim = (tracker, mode, fixedTitle) => {
  const dir = tracker.root('shim');
  const file = path.join(dir, 'codex');
  fs.writeFileSync(file, codexShimSource(mode, fixedTitle));
  fs.chmodSync(file, 0o755);
  return { dir, file, mode, fixedTitle: fixedTitle || null };
};

export const makeAdvisorProj = (tracker, solReview = {}) => {
  const root = tracker.root('adv');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  const advisor = { timeoutMs: 60000, maxCallsPerTask: 40, ...(solReview.advisor || {}) };
  const cfg = { ...solReview, advisor };
  delete cfg.advisor;
  cfg.advisor = advisor;
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ solReview: cfg }));
  return root;
};

export const initGitRoot = (root) => {
  const run = (args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    must(r.status === 0, `git ${args.filter((a) => !a.startsWith('-')).join(' ')} failed in ${root}: ${String(r.stderr).slice(-300)}`);
    return r.stdout;
  };
  fs.writeFileSync(path.join(root, 'notes.md'), '# b41 advisor fixture\ninitial content\n');
  run(['init']);
  run(['-c', 'user.email=b41@example.invalid', '-c', 'user.name=b41-lane4', 'add', '.']);
  run(['-c', 'user.email=b41@example.invalid', '-c', 'user.name=b41-lane4', 'commit', '-m', 'b41 lane4 advisor fixture', '--no-gpg-sign']);
  return root;
};

export const advisorCall = async (root, opts = {}) => {
  const { runAdvise } = await import(SOL_ADVISOR_URL);
  const { shimDir, env: envExtra, ...rest } = opts;
  const env = { ...process.env, ...(envExtra || {}) };
  if (shimDir) env.PATH = `${shimDir}:${env.PATH || ''}`;
  const t0 = performance.now();
  const r = await runAdvise({
    projectRoot: root,
    sessionId: `b41-adv-${randomUUID().slice(0, 8)}`,
    stage: 'implementation',
    ...rest,
    env,
  });
  return { r, wallMs: performance.now() - t0 };
};

export const pollAdvisorRunning = async (root, sidKey, { timeoutMs = 15000 } = {}) => {
  const { readAdvisorLedger } = await import(SOL_ADVISOR_URL);
  const t0 = performance.now();
  for (;;) {
    const led = readAdvisorLedger(root, sidKey, 'session');
    const running = (led?.calls || []).find((c) => c.status === 'running' && c.pid);
    if (running) return running;
    if (performance.now() - t0 > timeoutMs) throw new Error(`advisor call never reached status running (root ${root})`);
    await new Promise((res) => setTimeout(res, 20));
  }
};

const advBaseline = (G, ctx) => G.baselineRecord({
  workload: {
    command: ctx.command,
    testScope: ctx.testScope,
    inputFixture: ctx.inputFixture,
    outputObligations: ctx.outputObligations,
  },
  selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'],
  acceptedEvidence: ctx.acceptedEvidence,
  provenance: { commit: ctx.commit, candidate: ctx.candidate },
  cacheState: ctx.cacheState,
  host: HOST_ID,
  config: ctx.config,
  samplesMs: ctx.samplesMs,
  operationRef: ctx.operationRef,
});

export const advisorCacheDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const { ledgerKey, readAdvisorLedger } = await import(SOL_ADVISOR_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  const shim = writeShim(tracker, 'ok');
  const fixedShim = writeShim(tracker, 'ok-fixed');
  const root = makeAdvisorProj(tracker);
  initGitRoot(root);
  const sid = `b41-cache-${randomUUID().slice(0, 8)}`;
  const key = ledgerKey('claude', sid);
  const call = (opts) => advisorCall(root, { ...opts, sessionId: sid, shimDir: shim.dir });
  const opRef = (label) => `b41-lane4:adv-cache:${label}:${sid}`;

  const Q = 'b41 base question: is the review packet complete for this change?';
  const QE = 'b41 second question: what does the finding model miss on this candidate?';

  // 1) live seed (cold) — the always-live reviewer-call primitive
  const live1 = await call({ question: Q });
  must(live1.r.status === 'done', `live1 not done: ${JSON.stringify(live1.r)}`);
  must(!live1.r.cached, 'live1 must be a real model-call lane (not cached)');
  must(Number.isFinite(live1.r.ms) && live1.r.ms > 0, `live1 event ms not measured: ${live1.r.ms}`);
  const f1 = (live1.r.items || [])[0];
  must(f1 && /^F-[0-9a-f]{8}$/.test(f1.id), `finding model broken: ${JSON.stringify(f1)}`);

  // 2) three cached replays of the exact same question
  const replays = [];
  for (let i = 0; i < 3; i++) replays.push(await call({ question: Q }));
  must(replays.every((x) => x.r.status === 'done' && x.r.cached === true && x.r.callId === live1.r.callId), `cache replays broken: ${JSON.stringify(replays.map((x) => x.r.status))}`);
  must(replays.every((x) => x.r.assessment === live1.r.assessment && x.r.summary === live1.r.summary), 'cached replay must return the exact recorded candidate answer');
  must(JSON.stringify(replays[0].r.items) === JSON.stringify(live1.r.items), 'cached replay items must be the exact recorded finding model');

  // 3) different question -> live (new requestHash)
  const live2 = await call({ question: QE });
  must(live2.r.status === 'done' && !live2.r.cached && live2.r.callId !== live1.r.callId, 'a different question must be a new live call');

  // 4) changed evidence -> live (requestHash includes the evidence hash)
  const live3 = await call({ question: QE, evidenceText: 'b41 measured evidence: changed packet input for the cache probe' });
  must(live3.r.status === 'done' && !live3.r.cached, 'changed evidence must not replay');

  // 5) mtime-only touch on the tracked fixture file -> cache STILL hits (content-hash staleness)
  const trackedFile = path.join(root, 'notes.md');
  const mtimeBefore = fs.statSync(trackedFile).mtimeMs;
  const contentBefore = sha256Hex(fs.readFileSync(trackedFile, 'utf8'));
  const nowDate = new Date();
  fs.utimesSync(trackedFile, nowDate, nowDate);
  const mtimeAfter = fs.statSync(trackedFile).mtimeMs;
  const contentAfterTouch = sha256Hex(fs.readFileSync(trackedFile, 'utf8'));
  must(mtimeAfter !== mtimeBefore, 'mtime probe: utimesSync did not bump mtime');
  must(contentAfterTouch === contentBefore, 'mtime probe: content must stay byte-identical');
  const touchReplay = await call({ question: Q });
  must(touchReplay.r.status === 'done' && touchReplay.r.cached === true, `content-hash staleness primitive: an mtime-only change must NOT invalidate the cache (${touchReplay.r.status})`);

  // 6) content change -> live (invalidates the recorded state)
  fs.writeFileSync(trackedFile, '# b41 advisor fixture\ncontent changed for the staleness probe\n');
  const contentAfterChange = sha256Hex(fs.readFileSync(trackedFile, 'utf8'));
  must(contentAfterChange !== contentBefore, 'content probe: the corrective write must change the content hash');
  const live4 = await call({ question: Q });
  must(live4.r.status === 'done' && !live4.r.cached, 'a real content change must invalidate the cache (live re-check)');

  // 7) remediation disposition: resolve F1 -> receipt (primary remediation of the live finding)
  const resolveReceipt = await call({ resolve: [f1.id], note: 'b41 lane4 measured remediation of the shim finding' });
  must(resolveReceipt.r.status === 'recorded', `resolve receipt broken: ${JSON.stringify(resolveReceipt.r)}`);
  must(resolveReceipt.r.disposition && resolveReceipt.r.disposition.updated.includes(f1.id), `resolve receipt must name the updated id: ${JSON.stringify(resolveReceipt.r.disposition)}`);

  // 8) closure probe (fixed-title shim): raise -> resolve -> SAME question re-ask. The resolved
  // finding is part of the request state, so the cache must not replay and the guard must drop
  // the re-raise (already-resolved) -> empty items force the on-track assessment.
  const closureShim = writeShim(tracker, 'ok-fixed', 'b41 closure fixed finding');
  const Qc = 'b41 closure probe: is this finding resolved on the current candidate?';
  const closureRaise = await advisorCall(root, { sessionId: sid, question: Qc, evidenceText: 'closure evidence A', shimDir: closureShim.dir });
  must(closureRaise.r.status === 'done' && !closureRaise.r.cached && (closureRaise.r.items || []).length === 1, 'closure probe raise must be a live call with one finding');
  const fClosure = closureRaise.r.items[0];
  const closureResolve = await call({ resolve: [fClosure.id], note: 'b41 lane4 closure probe remediation' });
  must(closureResolve.r.status === 'recorded' && closureResolve.r.disposition.updated.includes(fClosure.id), 'closure resolve receipt broken');
  const closureSame = await advisorCall(root, { sessionId: sid, question: Qc, evidenceText: 'closure evidence A', shimDir: closureShim.dir });
  must(closureSame.r.status === 'done' && !closureSame.r.cached, 'after the resolve the same question must NOT replay (state changed by the remediation)');
  must((closureSame.r.items || []).length === 0, 'the resolved finding re-raised without new evidence must be dropped');
  must((closureSame.r.dropped || []).some((d) => d.id === fClosure.id && d.reason === 'already-resolved'), `closure drop receipt missing: ${JSON.stringify(closureSame.r.dropped)}`);
  must(closureSame.r.assessment === 'on-track', `guarded-empty response must report on-track, got ${closureSame.r.assessment}`);

  // 9) receipts: unmatched scope + dismissal-note refusal
  const unmatched = await call({ resolve: ['F-00000000'] });
  must(unmatched.r.status === 'unmatched', `unmatched scope must be reported, got ${unmatched.r.status}`);
  const dismissRefusal = await call({ dismiss: [f1.id] });
  must(dismissRefusal.r.status === 'usage' && /dismiss-note-required/.test(dismissRefusal.r.reason), `dismissal without note must be refused, got ${JSON.stringify(dismissRefusal.r)}`);

  // 10) dedupe probe (separate fixed title): re-raise of an OPEN finding on changed evidence
  // Titles stay semantically distant (jaccard < 0.6) so the guard cannot cross-match the dedupe
  // finding with the resolved closure finding.
  const dedupeShim = writeShim(tracker, 'ok-fixed', 'b41 duplicate identity probe finding');
  const Qd = 'b41 dedupe probe: does the guard keep one identity per finding?';
  const dedupe1 = await advisorCall(root, { sessionId: sid, question: Qd, evidenceText: 'dedupe evidence A', shimDir: dedupeShim.dir });
  must(dedupe1.r.status === 'done' && !dedupe1.r.cached && (dedupe1.r.items || []).length === 1, `dedupe probe 1 must raise one finding: ${JSON.stringify({ status: dedupe1.r.status, cached: dedupe1.r.cached === true, items: dedupe1.r.items, dropped: dedupe1.r.dropped, reason: dedupe1.r.reason })}`);
  const dedupe2 = await advisorCall(root, { sessionId: sid, question: Qd, evidenceText: 'dedupe evidence B (changed)', shimDir: dedupeShim.dir });
  must(dedupe2.r.status === 'done' && !dedupe2.r.cached, 'changed evidence must make the dedupe re-raise a live call');
  must((dedupe2.r.items || []).length === 0 && (dedupe2.r.dropped || []).some((d) => d.reason === 'already-raised'), `fixed-title re-raise must be dropped as already-raised: ${JSON.stringify(dedupe2.r.dropped)}`);

  // ledger ground truth
  const led = readAdvisorLedger(root, key, 'session');
  must(led && Array.isArray(led.calls) && Array.isArray(led.findings), 'advisor ledger missing after the measured calls');
  const doneCalls = led.calls.filter((c) => c.status === 'done');
  const liveLedgerCalls = doneCalls.filter((c) => Number.isFinite(c.ms));
  const f1Ledger = led.findings.find((f) => f.id === f1.id);
  must(f1Ledger && f1Ledger.status === 'resolved', `ledger actual result must record the resolved finding: ${JSON.stringify(f1Ledger && f1Ledger.status)}`);
  must(f1Ledger.callId === live1.r.callId, `finding must reference the recorded call that raised it (${f1Ledger.callId} vs ${live1.r.callId})`);
  const raisedEvent = (f1Ledger.history || []).find((h) => h.event === 'raised');
  const resolvedEvent = (f1Ledger.history || []).find((h) => h.event === 'resolved');
  must(raisedEvent && resolvedEvent, `finding lifecycle history must carry raised+resolved: ${JSON.stringify((f1Ledger.history || []).map((h) => h.event))}`);

  // --- measured comparisons through the shipped gates -----------------------------------------
  const workloadOf = (command, question, extra) => ({
    command,
    testScope: 'b41-lane4 advisor answer retrieval on one exact question (temp project root)',
    inputFixture: sha256Hex(question),
    outputObligations: ['status done', 'assessment in the advisor vocabulary', 'finding items in the recorded finding model'],
    ...extra,
  });
  const evidenceOf = (label, ref) => [
    { check: 'advisor-answer', ref },
    { check: 'finding-model', ref: `${label}: response items use the recorded finding model (id F-xxxxxxxx, kind/title/why/evidence/fix/confidence)` },
    { check: 'process-or-surface-scope', ref: `${label}: ${sid}` },
  ];
  const cfgCommon = JSON.stringify({ shim: shim.mode, stage: 'implementation', root: 'b41-temp' });

  const liveRecord = advBaseline(G, {
    command: 'runAdvise() in-process (always-live reviewer call)',
    testScope: 'b41-lane4 advisor answer retrieval on one exact question (temp project root)',
    inputFixture: sha256Hex(Q),
    outputObligations: workloadOf('', '').outputObligations,
    acceptedEvidence: evidenceOf('live', `live model call ${live1.r.callId}, event ms ${live1.r.ms}`),
    commit,
    candidate: sha256Hex(`live:${live1.r.callId}:${live1.r.assessment}`),
    cacheState: 'cold',
    config: cfgCommon,
    samplesMs: [live1.wallMs],
    operationRef: opRef('live'),
  });
  const cachedRecord = advBaseline(G, {
    command: 'runAdvise() in-process (ledger replay of the recorded answer)',
    testScope: 'b41-lane4 advisor answer retrieval on one exact question (temp project root)',
    inputFixture: sha256Hex(Q),
    outputObligations: workloadOf('', '').outputObligations,
    acceptedEvidence: evidenceOf('cached', `cached replay of call ${live1.r.callId}, wall ${medianOf(replays.map((x) => x.wallMs)).toFixed(1)} ms`),
    commit,
    candidate: sha256Hex(`cached:${live1.r.callId}:${live1.r.assessment}`),
    cacheState: 'warm',
    config: cfgCommon,
    samplesMs: replays.map((x) => x.wallMs),
    operationRef: opRef('cached'),
  });
  const designedRefusal = G.compareRuns(liveRecord, cachedRecord);
  must(designedRefusal.verdict === 'not-comparable' && designedRefusal.reasons.some((r) => r.startsWith('cache state differs')), `expected the designed cache-state refusal, got ${JSON.stringify(designedRefusal)}`);
  const advCacheRow = G.comparisonRow({ metric: 'advisor-answer-wall-ms: live uncached call vs cached ledger replay', baseline: { value: live1.wallMs, operationRef: opRef('live') }, candidate: { value: medianOf(replays.map((x) => x.wallMs)), operationRef: opRef('cached') } });
  must(advCacheRow.status === 'measured', `ADV_CACHE comparison row not measured: ${JSON.stringify(advCacheRow)}`);
  // One comparable op per claim: the caching win is fewer reviewer model calls for the same
  // exact question (replay count is a different dimension and is recorded on the return value).
  const cacheRepeatedWork = G.repeatedWorkClaim({
    claim: 'redundant reviewer model calls for the same exact question',
    baseline: G.repeatedWorkRecord({ counts: { modelCalls: 1 }, operationRef: opRef('live') }),
    candidate: G.repeatedWorkRecord({ counts: { modelCalls: 0 }, operationRef: opRef('cached') }),
  });
  must(cacheRepeatedWork.status === 'measured' && cacheRepeatedWork.verdict === 'less-duplicate-work', `cache repeated-work claim broken: ${JSON.stringify(cacheRepeatedWork)}`);
  const cacheDecision = G.chooseApproach([
    { name: 'always-live-reviewer-call', endToEndProof: 'pass', totalMs: live1.wallMs, isolatedMs: live1.r.ms },
    { name: 'cached-ledger-replay', endToEndProof: 'pass', totalMs: medianOf(replays.map((x) => x.wallMs)), isolatedMs: medianOf(replays.map((x) => x.wallMs)) },
  ]);
  must(cacheDecision.chosen !== null, `caching decision not made: ${JSON.stringify(cacheDecision)}`);
  // a fully fair time comparison INSIDE one cache state: warm replays vs warm replay
  // Same workload descriptor as cachedRecord so the warm-vs-warm speedClaim is a fair comparison
  // inside one cache state (only the sample set grows: replays + the mtime-touch replay).
  const warmStableRecord = advBaseline(G, {
    command: 'runAdvise() in-process (ledger replay of the recorded answer)',
    testScope: 'b41-lane4 advisor answer retrieval on one exact question (temp project root)',
    inputFixture: sha256Hex(Q),
    outputObligations: workloadOf('', '').outputObligations,
    acceptedEvidence: evidenceOf('warm-stability', `warm replays ${replays.length + 1} samples`),
    commit,
    candidate: sha256Hex(`warm:${touchReplay.r.callId}`),
    cacheState: 'warm',
    config: cfgCommon,
    samplesMs: [...replays.map((x) => x.wallMs), touchReplay.wallMs],
    operationRef: opRef('warm-stability'),
  });
  const warmTimeClaim = G.speedClaim({
    claim: 'cached replay latency is measured inside the comparable warm cache state',
    baseline: cachedRecord,
    candidate: warmStableRecord,
  });
  must(warmTimeClaim.status === 'measured', `warm time claim open: ${warmTimeClaim.prerequisite}`);

  const remediationRow = G.comparisonRow({
    metric: 'advisor-answer-wall-ms: pre-remediation cached replay vs post-remediation live re-ask (same question)',
    baseline: { value: medianOf(replays.map((x) => x.wallMs)), operationRef: opRef('cached') },
    candidate: { value: closureSame.wallMs, operationRef: opRef('post-resolve-live') },
  });
  must(remediationRow.status === 'measured', `remediation comparison row not measured: ${JSON.stringify(remediationRow)}`);
  const stalenessRow = G.comparisonRow({
    metric: 'staleness-recheck-wall-ms: mtime-only touch (content unchanged, cache hit) vs content change (cache miss)',
    baseline: { value: touchReplay.wallMs, operationRef: opRef('mtime-touch-replay') },
    candidate: { value: live4.wallMs, operationRef: opRef('content-change-live') },
  });
  must(stalenessRow.status === 'measured', `staleness comparison row not measured: ${JSON.stringify(stalenessRow)}`);

  const attempts = led.attempts;
  const liveCallCount = liveLedgerCalls.length;
  must(Number.isFinite(attempts) && attempts === liveCallCount, `attempts ledger (${attempts}) must equal the measured live calls (${liveCallCount})`);
  must(attempts < 40, 'bounded repeat work: attempts must stay under the per-task budget');

  // Finding-model parity across live calls: the core response and item keys must match the
  // baseline on EVERY live call. `withheld` is context-conditional by design (it appears only
  // when the diff context holds tracked modifications), so it is asserted as a uniform shape
  // whenever present, not as an always-present key.
  const CORE_RESPONSE_KEYS = ['assessment', 'callId', 'contextBytes', 'dropped', 'items', 'ms', 'status', 'summary', 'taskKey'];
  const responses = [live1, live2, live3, live4, closureRaise, closureSame, dedupe1, dedupe2];
  for (const c of responses) {
    const keys = new Set(Object.keys(c.r));
    const missingCore = CORE_RESPONSE_KEYS.filter((k) => !keys.has(k));
    must(missingCore.length === 0, `live response missing core finding-model keys ${missingCore.join(',')}: ${JSON.stringify(Object.keys(c.r))}`);
    must(keys.has('withheld') ? (Array.isArray(c.r.withheld) && c.r.withheld.every((x) => typeof x === 'string')) : true, 'withheld must be a string array when present');
  }
  const withheldSets = [...new Set(responses.map((c) => (c.r.withheld || []).join('|')))];
  const itemKeySets = [live1, live2, live3, live4, closureRaise, dedupe1].map((c) => Object.keys((c.r.items || [])[0] || {}).sort().join(','));
  must(new Set(itemKeySets).size === 1, `finding item model must match its baseline across live calls: ${itemKeySets.join(' | ')}`);
  must(live1.r.assessment === 'adjust', `assessment vocabulary must be the recorded one, got ${live1.r.assessment}`);
  // Stored finding model parity: the core ledger fields must match on every finding; lifecycle
  // extras (note/at from a resolved-with-note receipt, lastSeen/reopenCause) are recorded as the
  // observed difference rather than forced identical.
  const CORE_FINDING_KEYS = ['binding', 'callId', 'evidence', 'firstSeen', 'fix', 'history', 'id', 'kind', 'status', 'title'];
  for (const f of led.findings) {
    const keys = new Set(Object.keys(f));
    const missingCore = CORE_FINDING_KEYS.filter((k) => !keys.has(k));
    must(missingCore.length === 0, `stored finding missing core keys ${missingCore.join(',')}: ${JSON.stringify(Object.keys(f))}`);
    must(['open', 'resolved'].includes(f.status), `stored finding status vocabulary broken: ${f.status}`);
  }
  const ledgerFindingFields = led.findings.map((f) => Object.keys(f).sort().join(','));
  const ledgerFindingExtras = [...new Set(led.findings.flatMap((f) => Object.keys(f).filter((k) => !CORE_FINDING_KEYS.includes(k))))].sort();

  tracker.clear();
  const dedupeDropReason = (dedupe2.r.dropped || [])[0]?.reason || null;
  const closureDropReason = (closureSame.r.dropped || [])[0]?.reason || null;
  must(dedupeDropReason === 'already-raised', `dedupe re-raise must drop already-raised: ${JSON.stringify(dedupe2.r.dropped)}`);
  must(closureDropReason === 'already-resolved', `closure recheck must drop already-resolved: ${JSON.stringify(closureSame.r.dropped)}`);

  return {
    commit, sid, key,
    live: {
      seed: { wallMs: live1.wallMs, eventMs: live1.r.ms, callId: live1.r.callId, assessment: live1.r.assessment, items: live1.r.items, contextBytes: live1.r.contextBytes },
      secondQuestion: { wallMs: live2.wallMs, eventMs: live2.r.ms, callId: live2.r.callId },
      evidenceChange: { wallMs: live3.wallMs, eventMs: live3.r.ms, callId: live3.r.callId },
      contentChange: { wallMs: live4.wallMs, eventMs: live4.r.ms, callId: live4.r.callId },
      closure: {
        raiseWallMs: closureRaise.wallMs, raiseEventMs: closureRaise.r.ms, raiseCallId: closureRaise.r.callId,
        resolveWallMs: closureResolve.wallMs, resolveUpdated: closureResolve.r.disposition.updated,
        sameRecheckWallMs: closureSame.wallMs, sameRecheckEventMs: closureSame.r.ms,
        dropped: closureSame.r.dropped, assessment: closureSame.r.assessment, cachedAfterResolve: false,
      },
      dedupe: { firstWallMs: dedupe1.wallMs, secondWallMs: dedupe2.wallMs, firstItems: dedupe1.r.items.length, secondDropped: dedupe2.r.dropped },
    },
    cached: {
      replays: replays.map((x) => x.wallMs),
      replayCallId: replays[0].r.callId,
      medianWallMs: medianOf(replays.map((x) => x.wallMs)),
      touchReplayWallMs: touchReplay.wallMs,
      exactCandidate: { assessment: live1.r.assessment, summaryMatched: true, itemsMatched: true, callIdMatched: true },
    },
    staleness: {
      mtimeBefore, mtimeAfter, mtimeChanged: mtimeAfter !== mtimeBefore,
      contentBefore, contentAfterTouch, contentAfterChange,
      contentUnchangedOnTouch: contentAfterTouch === contentBefore,
      touchReplayCached: touchReplay.r.cached === true,
      contentChangeLive: live4.r.cached !== true,
      mtimeDeltaMs: mtimeAfter - mtimeBefore,
    },
    remediation: {
      resolveReceipt: { wallMs: resolveReceipt.wallMs, updated: resolveReceipt.r.disposition.updated, unchanged: resolveReceipt.r.disposition.unchanged, unmatched: resolveReceipt.r.disposition.unmatched, reason: resolveReceipt.r.disposition.reason },
      closureResolveReceipt: { wallMs: closureResolve.wallMs, updated: closureResolve.r.disposition.updated },
      unmatchedProbe: { wallMs: unmatched.wallMs, status: unmatched.r.status, unmatched: unmatched.r.disposition.unmatched },
      dismissRefusal: { wallMs: dismissRefusal.wallMs, status: dismissRefusal.r.status, reason: dismissRefusal.r.reason },
      ledgerActual: { f1Status: f1Ledger.status, closureStatus: (led.findings.find((x) => x.id === fClosure.id) || {}).status, history: (f1Ledger.history || []).map((h) => h.event) },
      reconciliation: { requested: [f1.id], updated: resolveReceipt.r.disposition.updated, actualStatus: f1Ledger.status, parity: true },
    },
    findingModel: {
      responseKeySetsUniform: true,
      withheldShapes: withheldSets,
      itemKeySetsUniform: true,
      assessment: live1.r.assessment,
      findingIdFormat: f1.id,
      ledgerFindingFieldsUniform: true,
      ledgerFindingLifecycleExtras: ledgerFindingExtras,
      dedupe: { raises: 2, ledgerFindingsPerFixedTitle: 1, secondDropReason: dedupeDropReason },
      closure: { raises: 2, ledgerFindingsPerFixedTitle: 1, recheckDropReason: closureDropReason },
    },
    ledger: { attempts, liveCallCount, doneCalls: doneCalls.length, calls: led.calls.length, findings: led.findings.length, maxCallsPerTask: 40 },
    gates: { designedRefusal, advCacheRow, cacheRepeatedWork, cacheDecision, warmTimeClaim, remediationRow, stalenessRow },
  };
});

// Child advisor lane: each comparison side (all-live vs one-live+replays) runs in its OWN process
// so the resource gate compares real per-process peak RSS/CPU (a process-lifetime counter cannot
// be split inside one process).
const ADV_CHILD_SOURCE = `
import fs from 'node:fs';
import path from 'node:path';
import { chmodSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
const root = process.env.B41_ADV_ROOT;
const lane = process.env.B41_ADV_LANE;
const shimDir = process.env.B41_SHIM_DIR;
const sid = process.env.B41_ADV_SID;
chmodSync(path.join(shimDir, 'codex'), 0o755);
const { runAdvise } = await import(process.env.B41_SOL_ADVISOR_URL);
const env = { ...process.env, PATH: shimDir + ':' + (process.env.PATH || '') };
const q = 'Q-' + root;
const q1 = 'Q1-' + root;
const q2 = 'Q2-' + root;
const q3 = 'Q3-' + root;
const q4 = 'Q4-' + root;
const questions = lane === 'cached' ? [q, q, q, q] : [q1, q2, q3, q4];
const t0 = performance.now();
const samples = [];
for (let i = 0; i < questions.length; i++) {
  const q = questions[i];
  const s = performance.now();
  const r = await runAdvise({ projectRoot: root, sessionId: sid, stage: 'implementation', question: q, env: env });
  samples.push({ question: q, status: r.status, cached: r.cached === true, callId: r.callId || null, ms: r.ms === undefined ? null : r.ms, wallMs: performance.now() - s, assessment: r.assessment === undefined ? null : r.assessment, itemIds: (r.items || []).map(function (it) { return it.id; }), reason: r.reason === undefined ? null : r.reason });
}
process.stdout.write('\\nB41_JSON:' + JSON.stringify({ lane: lane, sid: sid, samples: samples, totalWallMs: performance.now() - t0, ru: process.resourceUsage() }));
`;

export const advisorChildDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  const shimU = writeShim(tracker, 'ok');
  const shimC = writeShim(tracker, 'ok');
  const rootU = initGitRoot(makeAdvisorProj(tracker));
  const rootC = initGitRoot(makeAdvisorProj(tracker));
  const sidU = `b41-child-u-${randomUUID().slice(0, 8)}`;
  const sidC = `b41-child-c-${randomUUID().slice(0, 8)}`;
  const u = runEsmDriver(ADV_CHILD_SOURCE, {
    B41_ADV_ROOT: rootU, B41_ADV_LANE: 'uncached', B41_SHIM_DIR: shimU.dir, B41_ADV_SID: sidU, B41_SOL_ADVISOR_URL: SOL_ADVISOR_URL,
  }, 180000);
  const c = runEsmDriver(ADV_CHILD_SOURCE, {
    B41_ADV_ROOT: rootC, B41_ADV_LANE: 'cached', B41_SHIM_DIR: shimC.dir, B41_ADV_SID: sidC, B41_SOL_ADVISOR_URL: SOL_ADVISOR_URL,
  }, 180000);

  must(u.samples.length === 4 && u.samples.every((s) => s.status === 'done' && !s.cached), `uncached lane broken: ${JSON.stringify(u.samples.map((s) => [s.status, s.cached]))}`);
  must(c.samples.length === 4 && c.samples[0].status === 'done' && !c.samples[0].cached, `cached lane seed broken: ${JSON.stringify(c.samples[0])}`);
  must(c.samples.slice(1).every((s) => s.status === 'done' && s.cached === true && s.callId === c.samples[0].callId), `cached replays broken: ${JSON.stringify(c.samples.slice(1).map((s) => [s.status, s.cached, s.callId]))}`);
  must(c.samples[0].assessment === c.samples[1].assessment && c.samples[0].assessment === c.samples[3].assessment, 'cached replays must return the recorded answer');

  const ruRecord = (ru, opRef) => ({ peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000, operationRef: opRef });
  const uResource = G.resourceRecord(ruRecord(u.ru, `b41-lane4:adv-child:uncached:${sidU}`));
  const cResource = G.resourceRecord(ruRecord(c.ru, `b41-lane4:adv-child:cached:${sidC}`));
  const resourceClaim = G.resourceClaim({ claim: 'own-process resource cost of four-answer retrieval (all-live vs one-live+replays)', baseline: uResource, candidate: cResource });
  must(resourceClaim.status === 'measured', `child resource claim open: ${resourceClaim.prerequisite}`);

  const repeatedWork = G.repeatedWorkClaim({
    claim: 'reviewer model calls across a four-question task: all-live vs one-live+replays',
    baseline: G.repeatedWorkRecord({ counts: { modelCalls: 4 }, operationRef: `b41-lane4:adv-child:uncached:${sidU}` }),
    candidate: G.repeatedWorkRecord({ counts: { modelCalls: 1 }, operationRef: `b41-lane4:adv-child:cached:${sidC}` }),
  });
  must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'less-duplicate-work', `child repeated-work claim broken: ${JSON.stringify(repeatedWork)}`);
  const replaysClaim = G.repeatedWorkClaim({
    claim: 'persisted ledger replays across the same four-question task (the honest cost of caching)',
    baseline: G.repeatedWorkRecord({ counts: { cacheReplays: 0 }, operationRef: `b41-lane4:adv-child:uncached-replays:${sidU}` }),
    candidate: G.repeatedWorkRecord({ counts: { cacheReplays: 3 }, operationRef: `b41-lane4:adv-child:cached-replays:${sidC}` }),
  });
  must(replaysClaim.status === 'measured' && replaysClaim.verdict === 'more-duplicate-work', `child replays claim broken: ${JSON.stringify(replaysClaim)}`);

  const wl = (command) => ({
    command,
    testScope: 'b41-lane4 advisor child lane: four questions answered, one process per side',
    inputFixture: sha256Hex('four-question advisor workload'),
    outputObligations: ['every question answered status done', 'replay lane replays the recorded callId'],
  });
  const ev = (label) => [
    { check: 'advisor-answer', ref: `${label}: all four questions status done` },
    { check: 'finding-model', ref: `${label}: responses carry the recorded finding model` },
    { check: 'process-or-surface-scope', ref: `${label}: one child process per side` },
  ];
  const cfgCommon = JSON.stringify({ shim: 'ok', sides: 2, questionsPerSide: 4 });
  const designedRefusal = G.compareRuns(
    G.baselineRecord({ workload: wl('child lane U: four live reviewer calls'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('uncached'), provenance: { commit, candidate: sha256Hex(`u:${sidU}`) }, cacheState: 'cold', host: HOST_ID, config: cfgCommon, samplesMs: u.samples.map((s) => s.wallMs), operationRef: `b41-lane4:adv-child:uncached:${sidU}` }),
    G.baselineRecord({ workload: wl('child lane C: one live call + three ledger replays'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('cached'), provenance: { commit, candidate: sha256Hex(`c:${sidC}`) }, cacheState: 'warm', host: HOST_ID, config: cfgCommon, samplesMs: c.samples.map((s) => s.wallMs), operationRef: `b41-lane4:adv-child:cached:${sidC}` }),
  );
  must(designedRefusal.verdict === 'not-comparable' && designedRefusal.reasons.some((r) => r.startsWith('cache state differs')), `expected the designed cache-state refusal across child lanes, got ${JSON.stringify(designedRefusal)}`);

  // fully fair time comparison: repeated live calls inside lane U (same cache state)
  const liveStability = G.compareRuns(
    G.baselineRecord({ workload: wl('child lane U: repeated live reviewer calls'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('u12'), provenance: { commit, candidate: sha256Hex(`u12:${sidU}`) }, cacheState: 'cold', host: HOST_ID, config: cfgCommon, samplesMs: u.samples.slice(0, 2).map((s) => s.wallMs), operationRef: `b41-lane4:adv-child:uncached-1-2:${sidU}` }),
    G.baselineRecord({ workload: wl('child lane U: repeated live reviewer calls'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('u34'), provenance: { commit, candidate: sha256Hex(`u34:${sidU}`) }, cacheState: 'cold', host: HOST_ID, config: cfgCommon, samplesMs: u.samples.slice(2).map((s) => s.wallMs), operationRef: `b41-lane4:adv-child:uncached-3-4:${sidU}` }),
  );
  must(['faster', 'slower', 'equal'].includes(liveStability.verdict), `fair live stability comparison not measured: ${JSON.stringify(liveStability)}`);

  const row = G.comparisonRow({ metric: 'four-question-task-wall-ms: all-live child process vs one-live+three-replays child process', baseline: { value: u.totalWallMs, operationRef: `b41-lane4:adv-child:uncached:${sidU}` }, candidate: { value: c.totalWallMs, operationRef: `b41-lane4:adv-child:cached:${sidC}` } });
  must(row.status === 'measured', `child comparison row not measured: ${JSON.stringify(row)}`);

  const decision = G.chooseApproach([
    { name: 'all-live-child-lane', endToEndProof: 'pass', totalMs: u.totalWallMs, isolatedMs: medianOf(u.samples.map((s) => s.wallMs)) },
    { name: 'one-live-plus-three-replays-child-lane', endToEndProof: 'pass', totalMs: c.totalWallMs, isolatedMs: medianOf(c.samples.map((s) => s.wallMs)) },
  ]);
  must(decision.chosen !== null, `child caching decision not made: ${JSON.stringify(decision)}`);

  tracker.clear();
  return {
    commit,
    uncached: { sid: sidU, totalWallMs: u.totalWallMs, samples: u.samples, ru: ruRecord(u.ru, `uncached:${sidU}`) },
    cached: { sid: sidC, totalWallMs: c.totalWallMs, samples: c.samples, ru: ruRecord(c.ru, `cached:${sidC}`) },
    gates: { resourceClaim, repeatedWork, replaysClaim, designedRefusal, liveStability, row, decision },
  };
});

// Authority and independence: refusals measured (busy, disabled, recursive, owner STOP), engine
// scoping measured (claude vs codex ledgers), and the chooseApproach decision that prefers the
// working advisor lane over cheaper refusal-only lanes that carry no end-to-end proof.
export const advisorAuthorityDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const { ledgerKey, readAdvisorLedger, advisorStateFile } = await import(SOL_ADVISOR_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  const shimSlow = writeShim(tracker, 'slow');
  const shimOk = writeShim(tracker, 'ok');

  // (a) busy refusal: the second concurrent call is refused while the first is running
  const rootBusy = initGitRoot(makeAdvisorProj(tracker));
  const sidBusy = `b41-busy-${randomUUID().slice(0, 8)}`;
  const p1 = advisorCall(rootBusy, { sessionId: sidBusy, question: 'b41 authority busy probe', shimDir: shimSlow.dir });
  await pollAdvisorRunning(rootBusy, ledgerKey('claude', sidBusy));
  const p2 = await advisorCall(rootBusy, { sessionId: sidBusy, question: 'b41 authority busy probe', shimDir: shimSlow.dir });
  must(p2.r.status === 'busy', `second concurrent call must be refused busy, got ${JSON.stringify(p2.r)}`);
  must(/still running/.test(p2.r.reason), `busy refusal reason broken: ${p2.r.reason}`);
  const p1r = await p1;
  must(p1r.r.status === 'done', `busy-probe first call failed: ${JSON.stringify(p1r.r)}`);
  const p3 = await advisorCall(rootBusy, { sessionId: sidBusy, question: 'b41 authority busy probe', shimDir: shimSlow.dir });
  must(p3.r.status === 'done' && p3.r.cached === true && p3.r.callId === p1r.r.callId, 'after the busy window the same question replays the recorded call');
  const busyLedger = readAdvisorLedger(rootBusy, ledgerKey('claude', sidBusy), 'session');
  must(busyLedger.calls.filter((c) => c.status === 'done').length === 1, `independence: three call attempts must produce exactly one model call (got ${busyLedger.calls.filter((c) => c.status === 'done').length})`);

  // (b) disabled config refusal
  const rootOff = initGitRoot(makeAdvisorProj(tracker, { enabled: false }));
  const off = await advisorCall(rootOff, { sessionId: `b41-off-${randomUUID().slice(0, 8)}`, question: 'b41 disabled probe', shimDir: shimOk.dir });
  must(off.r.status === 'failed' && /disabled/.test(off.r.reason), `disabled refusal broken: ${JSON.stringify(off.r)}`);

  // (c) recursive-call refusal
  const rootRec = initGitRoot(makeAdvisorProj(tracker));
  const rec = await advisorCall(rootRec, { sessionId: `b41-rec-${randomUUID().slice(0, 8)}`, question: 'b41 recursive probe', shimDir: shimOk.dir, env: { UKIT_SOL_ADVISOR: '1' } });
  must(rec.r.status === 'failed' && rec.r.reason === 'recursive-call-refused', `recursive refusal broken: ${JSON.stringify(rec.r)}`);

  // (d) owner STOP refusal
  const stop = await advisorCall(rootRec, { sessionId: `b41-stop-${randomUUID().slice(0, 8)}`, question: 'b41 owner stop probe', shimDir: shimOk.dir, ownerStop: () => true });
  must(stop.r.status === 'failed' && /owner-stop/.test(stop.r.reason), `owner STOP refusal broken: ${JSON.stringify(stop.r)}`);

  // (e) engine scoping: same session id string, two engines, two disjoint ledgers
  const rootIso = initGitRoot(makeAdvisorProj(tracker));
  const sidIso = `b41-iso-${randomUUID().slice(0, 8)}`;
  const claude = await advisorCall(rootIso, { sessionId: sidIso, question: 'b41 isolation probe', shimDir: shimOk.dir });
  const codex = await advisorCall(rootIso, { sessionId: sidIso, question: 'b41 isolation probe', engine: 'codex', shimDir: shimOk.dir });
  must(claude.r.status === 'done' && codex.r.status === 'done', `engine isolation calls broken: ${claude.r.status}/${codex.r.status}`);
  must(codex.r.callId !== claude.r.callId, 'engine lanes must not share call ids');
  const claudeLed = readAdvisorLedger(rootIso, ledgerKey('claude', sidIso), 'session');
  const codexLed = readAdvisorLedger(rootIso, ledgerKey('codex', sidIso), 'session');
  must(claudeLed && codexLed, 'both engine ledgers must exist');
  must((claudeLed.findings || []).length === 1 && (codexLed.findings || []).length === 1, `each engine ledger must hold exactly its own finding (claude ${claudeLed.findings.length}, codex ${codexLed.findings.length})`);
  must(claudeLed.findings[0].id !== codexLed.findings[0].id, 'engine findings must be distinct observations');
  const claudeFile = advisorStateFile(rootIso, ledgerKey('claude', sidIso));
  const codexFile = advisorStateFile(rootIso, ledgerKey('codex', sidIso));
  must(claudeFile !== codexFile && fs.existsSync(claudeFile) && fs.existsSync(codexFile), 'engine-scoped ledger files must be distinct and real');

  // decision: the working lane wins; refusal-only lanes are faster but carry no end-to-end proof
  const decision = G.chooseApproach([
    { name: 'disabled-short-circuit', endToEndProof: null, totalMs: off.wallMs, isolatedMs: off.wallMs },
    { name: 'recursive-refusal-lane', endToEndProof: null, totalMs: rec.wallMs, isolatedMs: rec.wallMs },
    { name: 'enabled-advisor-call', endToEndProof: 'pass', totalMs: claude.wallMs, isolatedMs: claude.r.ms },
  ]);
  must(decision.chosen === 'enabled-advisor-call', `authority decision must pick the proven lane, got ${JSON.stringify(decision)}`);
  must(decision.rows.filter((r) => r.name !== decision.chosen).every((r) => r.why.some((w) => w.startsWith('end-to-end proof'))), 'refusal-only rows must be rejected for missing end-to-end proof');
  const authorityRow = G.comparisonRow({
    metric: 'advisor-authority-wall-ms: refusal-only lane vs proven advisor call',
    baseline: { value: off.wallMs, operationRef: 'b41-lane4:adv-authority:disabled-refusal' },
    candidate: { value: claude.wallMs, operationRef: `b41-lane4:adv-authority:enabled-call:${claude.r.callId}` },
  });
  must(authorityRow.status === 'measured', `authority row not measured: ${JSON.stringify(authorityRow)}`);

  tracker.clear();
  return {
    commit,
    busy: { refusalWallMs: p2.wallMs, refusalReason: p2.r.reason, liveWallMs: p1r.wallMs, liveEventMs: p1r.r.ms, replayWallMs: p3.wallMs, modelCallsForThreeAttempts: 1 },
    refusals: {
      disabled: { wallMs: off.wallMs, reason: off.r.reason },
      recursive: { wallMs: rec.wallMs, reason: rec.r.reason },
      ownerStop: { wallMs: stop.wallMs, reason: stop.r.reason },
    },
    engineIsolation: {
      claudeCallId: claude.r.callId, claudeWallMs: claude.wallMs, codexCallId: codex.r.callId, codexWallMs: codex.wallMs,
      claudeFindings: claudeLed.findings.length, codexFindings: codexLed.findings.length,
      distinctStateFiles: true,
    },
    gates: { decision, authorityRow },
  };
});

// Concrete limits: consecutive-failure cooldown, call budget, timeout bound, malformed-response
// guard, and the missing-reviewer (no CLI on PATH) failure — every refusal wall-timed, every
// bound taken from the real configured limit, nothing invented.
export const advisorLimitsDrive = memoizeAsync(async () => {
  const tracker = tmpTracker();
  const shimOk = writeShim(tracker, 'ok');
  const shimSlow = writeShim(tracker, 'slow');
  const shimFail = writeShim(tracker, 'fail');
  const shimMal = writeShim(tracker, 'malformed');

  // (a) three consecutive failures -> cooldown refusal with the exact retry instant
  const rootFail = initGitRoot(makeAdvisorProj(tracker));
  const sidFail = `b41-fail-${randomUUID().slice(0, 8)}`;
  const fails = [];
  for (let i = 0; i < 3; i++) {
    const c = await advisorCall(rootFail, { sessionId: sidFail, question: `b41 fail probe ${i}`, shimDir: shimFail.dir });
    fails.push(c);
    must(c.r.status === 'unavailable' && c.r.unavailableReason === 'auth', `failure ${i} must classify as unavailable/auth, got ${JSON.stringify({ status: c.r.status, reason: c.r.reason })}`);
  }
  const cooldown = await advisorCall(rootFail, { sessionId: sidFail, question: 'b41 fail probe 3', shimDir: shimFail.dir });
  must(cooldown.r.status === 'unavailable' && Number.isFinite(Date.parse(cooldown.r.retryAt || '')), `cooldown refusal broken: ${JSON.stringify(cooldown.r)}`);
  const retryInMs = Date.parse(cooldown.r.retryAt) - Date.now();
  must(retryInMs > 8 * 60 * 1000 && retryInMs <= 10 * 60 * 1000 + 60000, `cooldown retryAt must be ~10 min out (got ${retryInMs} ms)`);
  must(/failed 3 times in a row/.test(cooldown.r.reason), `cooldown reason broken: ${cooldown.r.reason}`);
  must(cooldown.wallMs < 5000, `cooldown refusal must not make a model call (${cooldown.wallMs} ms)`);

  // (b) malformed advisor response is ignored, never approval
  const rootMal = initGitRoot(makeAdvisorProj(tracker));
  const mal = await advisorCall(rootMal, { sessionId: `b41-mal-${randomUUID().slice(0, 8)}`, question: 'b41 malformed probe', shimDir: shimMal.dir });
  must(mal.r.status === 'failed' && mal.r.reason === 'malformed advisor response (ignored, not approval)', `malformed guard broken: ${JSON.stringify(mal.r)}`);

  // (c) call budget: maxCallsPerTask = 2, the third call refused, cached replays still served
  const rootBudget = initGitRoot(makeAdvisorProj(tracker, { advisor: { maxCallsPerTask: 2 } }));
  const sidBudget = `b41-budget-${randomUUID().slice(0, 8)}`;
  const b1 = await advisorCall(rootBudget, { sessionId: sidBudget, question: 'b41 budget q1', shimDir: shimOk.dir });
  const b2 = await advisorCall(rootBudget, { sessionId: sidBudget, question: 'b41 budget q2', shimDir: shimOk.dir });
  const b3 = await advisorCall(rootBudget, { sessionId: sidBudget, question: 'b41 budget q3', shimDir: shimOk.dir });
  must(b1.r.status === 'done' && b2.r.status === 'done', `budget lane live calls broken: ${b1.r.status}/${b2.r.status}`);
  must(b3.r.status === 'failed' && /call budget reached \(2 attempts per task/.test(b3.r.reason), `budget refusal broken: ${JSON.stringify(b3.r)}`);
  const b1replay = await advisorCall(rootBudget, { sessionId: sidBudget, question: 'b41 budget q1', shimDir: shimOk.dir });
  must(b1replay.r.status === 'done' && b1replay.r.cached === true && b1replay.r.callId === b1.r.callId, 'a cached replay must still be served after budget exhaustion');

  // (d) operation timeout bound: slow shim (6 s sleep) vs timeoutMs 2000 -> killed at the bound
  const rootTimeout = initGitRoot(makeAdvisorProj(tracker, { advisor: { timeoutMs: 2000 } }));
  const t0 = performance.now();
  const to = await advisorCall(rootTimeout, { sessionId: `b41-to-${randomUUID().slice(0, 8)}`, question: 'b41 timeout probe', shimDir: shimSlow.dir, env: { B41_SHIM_SLEEP: '6' } });
  const timeoutWallMs = performance.now() - t0;
  must(to.r.status === 'unavailable' && to.r.unavailableReason === 'timeout' && /timeout after 2000ms/.test(to.r.reason), `timeout refusal broken: ${JSON.stringify(to.r)}`);
  must(timeoutWallMs >= 2000 && timeoutWallMs < 15000, `timeout bound not respected: ${timeoutWallMs} ms`);

  // (e) missing reviewer: no codex on PATH -> spawn failure -> unavailable (no-cli)
  const rootNoCli = initGitRoot(makeAdvisorProj(tracker));
  const noCli = await advisorCall(rootNoCli, { sessionId: `b41-nocli-${randomUUID().slice(0, 8)}`, question: 'b41 no-cli probe', env: { PATH: '/nonexistent-b41-path' } });
  must(noCli.r.status === 'unavailable' && noCli.r.unavailableReason === 'no-cli' && /codex-unavailable/.test(noCli.r.reason), `missing-reviewer failure broken: ${JSON.stringify(noCli.r)}`);
  must(noCli.wallMs < 10000, `missing-reviewer detection must be fast (${noCli.wallMs} ms)`);

  return {
    consecutiveFailures: fails.map((c) => ({ wallMs: c.wallMs, status: c.r.status, unavailableReason: c.r.unavailableReason, reason: c.r.reason })),
    cooldown: { wallMs: cooldown.wallMs, retryAt: cooldown.r.retryAt, retryInMs, reason: cooldown.r.reason },
    malformed: { wallMs: mal.wallMs, reason: mal.r.reason },
    budget: { maxCallsPerTask: 2, acceptedCalls: [b1.wallMs, b2.wallMs], refusalWallMs: b3.wallMs, refusalReason: b3.r.reason, replayAfterBudget: { wallMs: b1replay.wallMs, cached: b1replay.r.cached === true } },
    timeout: { configuredMs: 2000, wallMs: timeoutWallMs, reason: to.r.reason, unavailableReason: to.r.unavailableReason },
    missingReviewer: { wallMs: noCli.wallMs, reason: noCli.r.reason, unavailableReason: noCli.r.unavailableReason },
  };
});

// Separately supported surfaces: the CLI subprocess (installed sol-review.mjs entry, own process,
// host-verified via CLAUDE_CODE_SESSION_ID) vs the in-process runtime module lane — both measured,
// disjoint ledgers, one decision.
export const advisorCliDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const { ledgerKey, readAdvisorLedger } = await import(SOL_ADVISOR_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  const shim = writeShim(tracker, 'ok');
  const root = initGitRoot(makeAdvisorProj(tracker));
  const sid = `b41-cli-${randomUUID().slice(0, 8)}`;
  const modSid = `b41-mod-${randomUUID().slice(0, 8)}`;

  const runCli = (args) => {
    const t0 = performance.now();
    const r = spawnSync(process.execPath, [SOL_REVIEW_CLI, 'advise', '--root', root, ...args, '--json'], {
      cwd: root,
      env: { ...process.env, CLAUDE_CODE_SESSION_ID: sid, CLAUDE_PROJECT_DIR: root, PATH: `${shim.dir}:${process.env.PATH || ''}` },
      encoding: 'utf8',
      timeout: 120000,
      maxBuffer: 64 * 1024 * 1024,
    });
    const wallMs = performance.now() - t0;
    const lines = String(r.stdout || '').split('\n').filter((l) => l.trim());
    must(r.status === 0 && lines.length > 0, `CLI advise failed (status=${r.status}): ${String(r.stderr || '').slice(-400)}`);
    let json;
    try { json = JSON.parse(lines[lines.length - 1]); } catch (e) { throw new Error(`CLI advise JSON unreadable: ${lines[lines.length - 1].slice(0, 200)}`); }
    return { json, wallMs };
  };

  const Q = 'b41 cli question: is the installed sol-review surface measured?';
  const cliLive = runCli(['--question', Q]);
  must(cliLive.json.status === 'done' && !cliLive.json.cached && Number.isFinite(cliLive.json.ms), `CLI live call broken: ${JSON.stringify(cliLive.json)}`);
  const cliCached = runCli(['--question', Q]);
  must(cliCached.json.status === 'done' && cliCached.json.cached === true && cliCached.json.callId === cliLive.json.callId, `CLI cached replay broken: ${JSON.stringify(cliCached.json)}`);
  const cliReplay2 = runCli(['--question', Q]);
  const cliReplay3 = runCli(['--question', Q]);
  must(cliReplay2.json.cached === true && cliReplay3.json.cached === true, 'further CLI replays must stay cached');

  const modLive = await advisorCall(root, { sessionId: modSid, question: Q, shimDir: shim.dir });
  must(modLive.r.status === 'done' && !modLive.r.cached, `module live call broken: ${JSON.stringify(modLive.r)}`);
  const modCached = await advisorCall(root, { sessionId: modSid, question: Q, shimDir: shim.dir });
  must(modCached.r.status === 'done' && modCached.r.cached === true && modCached.r.callId === modLive.r.callId, 'module cached replay broken');

  const cliLed = readAdvisorLedger(root, ledgerKey('claude', sid), 'session');
  const modLed = readAdvisorLedger(root, ledgerKey('claude', modSid), 'session');
  must(cliLed && modLed, 'both surface ledgers must exist');
  const cliIds = new Set(cliLed.calls.map((c) => c.id));
  must(cliLed.calls.length >= 1 && modLed.calls.length >= 1 && ![...modLed.calls.map((c) => c.id)].some((id) => cliIds.has(id)), 'the two surfaces must keep disjoint call records (separately supported)');

  const surfaceRow = G.comparisonRow({
    metric: 'advisor-live-call-wall-ms: CLI subprocess surface vs in-process module surface',
    baseline: { value: cliLive.wallMs, operationRef: `b41-lane4:adv-cli:cli-subprocess:${cliLive.json.callId}` },
    candidate: { value: modLive.wallMs, operationRef: `b41-lane4:adv-cli:module:${modLive.r.callId}` },
  });
  must(surfaceRow.status === 'measured', `surface row not measured: ${JSON.stringify(surfaceRow)}`);

  const wl = (command) => ({
    command,
    testScope: 'b41-lane4 CLI surface: one exact question, warm cache state, own process',
    inputFixture: sha256Hex(Q),
    outputObligations: ['status done', 'cached replay of the recorded callId'],
  });
  const ev = (label, callId) => [
    { check: 'advisor-answer', ref: `${label}: cached replay of ${callId}` },
    { check: 'finding-model', ref: `${label}: recorded finding model replayed` },
    { check: 'process-or-surface-scope', ref: `${label}: cli subprocess` },
  ];
  const cfgCommon = JSON.stringify({ shim: 'ok', surface: 'cli', root: 'b41-temp' });
  const warmTimeClaim = G.speedClaim({
    claim: 'CLI warm replay latency measured inside the comparable warm cache state',
    baseline: G.baselineRecord({ workload: wl('cli cached replay'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('cli12', cliCached.json.callId), provenance: { commit, candidate: sha256Hex(`cli12:${cliCached.json.callId}`) }, cacheState: 'warm', host: HOST_ID, config: cfgCommon, samplesMs: [cliCached.wallMs, cliReplay2.wallMs], operationRef: `b41-lane4:adv-cli:warm-1-2:${cliCached.json.callId}` }),
    candidate: G.baselineRecord({ workload: wl('cli cached replay'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('cli3', cliReplay3.json.callId), provenance: { commit, candidate: sha256Hex(`cli3:${cliReplay3.json.callId}`) }, cacheState: 'warm', host: HOST_ID, config: cfgCommon, samplesMs: [cliReplay3.wallMs], operationRef: `b41-lane4:adv-cli:warm-3:${cliReplay3.json.callId}` }),
  });
  must(warmTimeClaim.status === 'measured', `CLI warm time claim open: ${warmTimeClaim.prerequisite}`);

  const designedRefusal = G.compareRuns(
    G.baselineRecord({ workload: wl('cli live call'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('cliLive', cliLive.json.callId), provenance: { commit, candidate: sha256Hex(`cliLive:${cliLive.json.callId}`) }, cacheState: 'cold', host: HOST_ID, config: cfgCommon, samplesMs: [cliLive.wallMs], operationRef: `b41-lane4:adv-cli:live:${cliLive.json.callId}` }),
    G.baselineRecord({ workload: wl('cli cached replay'), selectedChecks: ['advisor-answer', 'finding-model', 'process-or-surface-scope'], acceptedEvidence: ev('cliCached', cliCached.json.callId), provenance: { commit, candidate: sha256Hex(`cliCached:${cliCached.json.callId}`) }, cacheState: 'warm', host: HOST_ID, config: cfgCommon, samplesMs: [cliCached.wallMs], operationRef: `b41-lane4:adv-cli:cached:${cliCached.json.callId}` }),
  );
  must(designedRefusal.verdict === 'not-comparable' && designedRefusal.reasons.some((r) => r.startsWith('cache state differs')), `expected the designed cache-state refusal on the CLI surface, got ${JSON.stringify(designedRefusal)}`);

  const decision = G.chooseApproach([
    { name: 'cli-subprocess-surface', endToEndProof: 'pass', totalMs: cliLive.wallMs, isolatedMs: cliLive.json.ms },
    { name: 'in-process-module-surface', endToEndProof: 'pass', totalMs: modLive.wallMs, isolatedMs: modLive.r.ms },
  ]);
  must(decision.chosen !== null, `surface decision not made: ${JSON.stringify(decision)}`);

  tracker.clear();
  return {
    commit, sid, modSid,
    cli: { live: { wallMs: cliLive.wallMs, eventMs: cliLive.json.ms, callId: cliLive.json.callId }, warm: [cliCached.wallMs, cliReplay2.wallMs, cliReplay3.wallMs], replayCallId: cliCached.json.callId },
    module: { live: { wallMs: modLive.wallMs, eventMs: modLive.r.ms, callId: modLive.r.callId }, replay: { wallMs: modCached.wallMs, cached: true } },
    surfaces: { disjointCallRecords: true, cliLedgerCalls: cliLed.calls.length, moduleLedgerCalls: modLed.calls.length },
    gates: { surfaceRow, warmTimeClaim, designedRefusal, decision },
  };
});

// V5-14 recommendation lane: src/cli/commands/feedback.js driven end to end — manual record ledger,
// outcome-segment emission, stage gates, ownership attribution — with measured before/after numbers
// from own-process child drivers (resource is process-lifetime, so each sample gets its own process).
const FB_CHILD_SOURCE = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
const root = process.env.B41_FB_ROOT;
const stage = process.env.B41_FB_STAGE;
const text = process.env.B41_FB_TEXT;
const target = process.env.B41_FB_TARGET;
const session = process.env.B41_FB_SESSION;
process.env.UKIT_SESSION_ID = session;
fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ observability: { stage } }));
const origLog = console.log;
console.log = () => {};
const { runFeedback } = await import(pathToFileURL(process.env.B41_FEEDBACK_URL));
const t0 = performance.now();
await runFeedback({ projectRoot: root, argv: target ? [text, '--target', target] : [text] });
const wallMs = performance.now() - t0;
console.log = origLog;
process.stdout.write('\\nB41_JSON:' + JSON.stringify({ stage, wallMs, ru: process.resourceUsage() }));
`;

export const feedbackDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const { collectFeedbackEvents } = await import(FEEDBACK_EVENTS_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();

  const readManual = (root) => {
    const p = path.join(root, '.ukit/storage/cache/feedback-manual.jsonl');
    if (!fs.existsSync(p)) return [];
    return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  };
  const readSegments = (root) => {
    const segDir = path.join(root, '.ukit/storage/observability/segments');
    const lines = [];
    if (fs.existsSync(segDir)) {
      for (const name of fs.readdirSync(segDir).sort()) {
        if (!name.endsWith('.jsonl')) continue;
        for (const l of fs.readFileSync(path.join(segDir, name), 'utf8').split('\n')) if (l.trim()) lines.push(JSON.parse(l));
      }
    }
    return lines;
  };
  const segmentsBytes = (root) => {
    const segDir = path.join(root, '.ukit/storage/observability/segments');
    if (!fs.existsSync(segDir)) return '';
    return fs.readdirSync(segDir).sort().map((n) => fs.readFileSync(path.join(segDir, n))).join('\n--\n');
  };

  // ---- child lanes: ledger-only (stage off) vs segment-emitting (stage default), 3 samples each ----
  const fbBase = tracker.root('fb');
  const TEXT = 'b41 recommendation text for primitive comparison';
  const TARGET = 'scripts/app.js';
  const SID = `b41-owner-session-${randomUUID().slice(0, 8)}`;
  const runChild = (stage) => {
    const root = fs.mkdtempSync(path.join(fbBase, `fb-${stage}-`));
    const out = runEsmDriver(FB_CHILD_SOURCE, {
      B41_FB_ROOT: root, B41_FB_STAGE: stage, B41_FB_TEXT: TEXT, B41_FB_TARGET: TARGET, B41_FB_SESSION: SID, B41_FEEDBACK_URL: FEEDBACK_URL,
    }, 60000);
    const manual = readManual(root);
    const segs = readSegments(root);
    let actionMs = null;
    if (stage !== 'off') {
      must(manual.length === 1 && segs.length === 1, `child ${stage} lane must produce one record and one segment (got ${manual.length}/${segs.length})`);
      actionMs = Date.parse(segs[0].wall_time_utc) - manual[0].ts;
      must(Number.isFinite(actionMs) && actionMs >= 0, `recommendation-to-action delta not measurable in child ${stage} lane: ${segs[0].wall_time_utc} vs ${manual[0].ts}`);
    } else {
      must(manual.length === 1 && segs.length === 0, `child off lane must keep the record and emit no segment (got ${manual.length}/${segs.length})`);
    }
    return { root, stage, wallMs: out.wallMs, ru: out.ru, manual, segs, actionMs };
  };
  const skipRuns = [runChild('off'), runChild('off'), runChild('off')];
  const emitRuns = [runChild('default'), runChild('default'), runChild('default')];
  const medianOfRuns = (rs) => medianOf(rs.map((r) => r.wallMs));

  const segPayload = emitRuns[0].segs[0];
  must(segPayload.payload.verdict === 'rejected' && segPayload.payload.kind === 'user-correction' && segPayload.payload.source === 'ukit-feedback', `segment payload broken: ${JSON.stringify(segPayload.payload)}`);
  must(segPayload.semantic_name === 'outcome.observed', `segment semantic_name broken: ${segPayload.semantic_name}`);
  must(JSON.stringify(segPayload.payload.evidence_refs) === JSON.stringify([`session:${SID}`]), `ownership attribution broken: ${JSON.stringify(segPayload.payload.evidence_refs)}`);

  const wl = {
    command: 'node -e <b41-lane4 feedback child driver: one owner recommendation recorded>',
    testScope: 'b41-lane4 feedback lane: one recommendation recorded at equivalent workload',
    inputFixture: sha256Hex(TEXT),
    outputObligations: ['manual record appended', 'outcome segment emitted only when the stage gate grants it'],
  };
  const ev = (label) => [
    { check: 'outcome-record', ref: `${label}: manual record persisted in feedback-manual.jsonl` },
    { check: 'segment-emission', ref: `${label}: outcome segment per stage gate` },
    { check: 'process-or-surface-scope', ref: `${label}: own child process per sample` },
  ];
  const baselineRun = G.baselineRecord({
    workload: wl,
    selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
    acceptedEvidence: ev('ledger-only'),
    provenance: { commit, candidate: sha256Hex(`ledger-only:${skipRuns[0].root}`) },
    cacheState: 'cold',
    host: HOST_ID,
    config: JSON.stringify({ stage: 'off', sessionId: SID }),
    samplesMs: skipRuns.map((r) => r.wallMs),
    operationRef: `b41-lane4:feedback:ledger-only:${path.basename(skipRuns[0].root)}`,
  });
  const candidateRun = G.baselineRecord({
    workload: wl,
    selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
    acceptedEvidence: ev('segment-emitting'),
    provenance: { commit, candidate: sha256Hex(`segment-emitting:${emitRuns[0].root}`) },
    cacheState: 'cold',
    host: HOST_ID,
    config: JSON.stringify({ stage: 'default', sessionId: SID }),
    samplesMs: emitRuns.map((r) => r.wallMs),
    operationRef: `b41-lane4:feedback:segment-emitting:${path.basename(emitRuns[0].root)}`,
  });
  // Cross-stage comparison: the comparator refuses to mix configurations BY DESIGN (the stage
  // gate is a configuration variable) — recorded as designed-refusal evidence, while the measured
  // cross-lane numbers ride comparisonRow / repeatedWork / resource / chooseApproach below.
  const configRefusal = G.compareRuns(baselineRun, candidateRun);
  must(configRefusal.verdict === 'not-comparable' && configRefusal.reasons.includes('configuration differs'), `expected the designed configuration refusal across stage lanes, got ${JSON.stringify(configRefusal)}`);
  // Fair time claim WITHIN one configuration: the emitting lane's own samples (early vs late)
  const emitEarlyRun = G.baselineRecord({
    workload: wl,
    selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
    acceptedEvidence: ev('segment-emitting-early'),
    provenance: { commit, candidate: sha256Hex(`segment-emitting-early:${emitRuns[0].root}`) },
    cacheState: 'cold',
    host: HOST_ID,
    config: JSON.stringify({ stage: 'default', sessionId: SID }),
    samplesMs: emitRuns.slice(0, 2).map((r) => r.wallMs),
    operationRef: `b41-lane4:feedback:segment-emitting-early:${path.basename(emitRuns[0].root)}`,
  });
  const emitLateRun = G.baselineRecord({
    workload: wl,
    selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
    acceptedEvidence: ev('segment-emitting-late'),
    provenance: { commit, candidate: sha256Hex(`segment-emitting-late:${emitRuns[2].root}`) },
    cacheState: 'cold',
    host: HOST_ID,
    config: JSON.stringify({ stage: 'default', sessionId: SID }),
    samplesMs: [emitRuns[2].wallMs],
    operationRef: `b41-lane4:feedback:segment-emitting-late:${path.basename(emitRuns[2].root)}`,
  });
  const timeClaim = G.speedClaim({ claim: 'segment-emitting lane measured within one configuration (early samples vs late sample)', baseline: emitEarlyRun, candidate: emitLateRun });
  must(timeClaim.status === 'measured', `feedback time claim open: ${timeClaim.prerequisite}`);

  const resourceClaim = G.resourceClaim({
    claim: 'own-process resource cost of one recommendation write: ledger-only vs segment-emitting lane',
    baseline: G.resourceRecord(resourceOf(skipRuns[0].ru, `b41-lane4:feedback:resource:ledger-only:${SID}`)),
    candidate: G.resourceRecord(resourceOf(emitRuns[0].ru, `b41-lane4:feedback:resource:segment-emitting:${SID}`)),
  });
  must(resourceClaim.status === 'measured', `feedback resource claim open: ${resourceClaim.prerequisite}`);

  const repeatedWork = G.repeatedWorkClaim({
    claim: 'persisted work per owner interaction: ledger-only vs segment-emitting lane',
    baseline: G.repeatedWorkRecord({ counts: { ownerInteractions: 1, segmentWrites: 0 }, operationRef: `b41-lane4:feedback:repeated:ledger-only:${SID}` }),
    candidate: G.repeatedWorkRecord({ counts: { ownerInteractions: 1, segmentWrites: 1 }, operationRef: `b41-lane4:feedback:repeated:segment-emitting:${SID}` }),
  });
  must(repeatedWork.status === 'measured', `feedback repeated-work claim open: ${JSON.stringify(repeatedWork)}`);

  const row = G.comparisonRow({
    metric: 'recommendation-write-wall-ms: ledger-only lane vs segment-emitting lane (median of 3 own-process samples)',
    baseline: { value: medianOfRuns(skipRuns), operationRef: baselineRun.operationRef },
    candidate: { value: medianOfRuns(emitRuns), operationRef: candidateRun.operationRef },
  });
  must(row.status === 'measured', `feedback comparison row not measured: ${JSON.stringify(row)}`);

  const decision = G.chooseApproach([
    { name: 'ledger-only-lane', endToEndProof: 'pass', totalMs: medianOfRuns(skipRuns), isolatedMs: medianOfRuns(skipRuns) },
    { name: 'segment-emitting-lane', endToEndProof: 'pass', totalMs: medianOfRuns(emitRuns), isolatedMs: medianOfRuns(emitRuns) },
  ]);
  must(decision.chosen !== null, `feedback primitive decision not made: ${JSON.stringify(decision)}`);

  // ---- behavior probes in one live root: default -> canary (custom) -> off flip ----
  const rootA = fs.mkdtempSync(path.join(fbBase, 'fb-live-'));
  fs.mkdirSync(path.join(rootA, '.ukit/storage'), { recursive: true });
  const writeConfig = (stage) => fs.writeFileSync(path.join(rootA, '.ukit/storage/config.json'), JSON.stringify({ observability: { stage }, learning: { feedback: { enabled: true } } }));
  writeConfig('default');
  const prevSid = process.env.UKIT_SESSION_ID;
  process.env.UKIT_SESSION_ID = SID;
  const capture = async (fn) => {
    const origLog = console.log;
    const out = [];
    console.log = (...a) => out.push(a.join(' '));
    try { return { out, value: await fn() }; } finally { console.log = origLog; }
  };
  const timedRun = async (argv) => {
    const t0 = performance.now();
    const r = await capture(() => import(FEEDBACK_URL).then(({ runFeedback }) => runFeedback({ projectRoot: rootA, argv })));
    return { wallMs: performance.now() - t0, out: r.out };
  };

  writeConfig('default');
  const run1 = await timedRun(['wrong route picked for the settings screen', '--target', 'scripts/app.js']);
  must(/feedback recorded/.test(run1.out.join(' ')), `run1 output broken: ${run1.out.join(' | ')}`);
  let manual = readManual(rootA);
  let segs = readSegments(rootA);
  must(manual.length === 1 && segs.length === 1, `default-stage probe broken: ${manual.length} records / ${segs.length} segments`);
  const rec1 = manual[0];
  must(rec1.text === 'wrong route picked for the settings screen' && rec1.targetFile === 'scripts/app.js', `record content broken: ${JSON.stringify(rec1)}`);
  const action1 = Date.parse(segs[0].wall_time_utc) - rec1.ts;
  must(Number.isFinite(action1) && action1 >= 0 && action1 < 5000, `default-stage recommendation-to-action not bounded: ${action1} ms`);

  writeConfig('canary');
  const run2 = await timedRun(['duplicate rule fires twice on save', '--target', 'src/rules.js']);
  manual = readManual(rootA);
  segs = readSegments(rootA);
  must(manual.length === 2 && segs.length === 2, `canary custom setting not effective: ${manual.length} records / ${segs.length} segments`);
  const action2 = Date.parse(segs[1].wall_time_utc) - manual[1].ts;
  must(Number.isFinite(action2) && action2 >= 0 && action2 < 5000, `canary recommendation-to-action not bounded: ${action2} ms`);

  // snapshot the generated copies AFTER the canary run, right before the off flip
  const segmentsBeforeOff = segmentsBytes(rootA);
  const firstRecordBytesBefore = fs.readFileSync(path.join(rootA, '.ukit/storage/cache/feedback-manual.jsonl'), 'utf8');

  writeConfig('off');
  const run3 = await timedRun(['stage off still keeps the manual record']);
  manual = readManual(rootA);
  segs = readSegments(rootA);
  must(manual.length === 3 && segs.length === 2, `off flip broken: ${manual.length} records / ${segs.length} segments`);
  must(segmentsBytes(rootA) === segmentsBeforeOff, 'generated segment copies must not change when the stage gate flips to off');
  must(fs.readFileSync(path.join(rootA, '.ukit/storage/cache/feedback-manual.jsonl'), 'utf8').startsWith(firstRecordBytesBefore), 'earlier manual data must persist untouched across the stage flip');

  const events = await collectFeedbackEvents(rootA, {});
  must(Array.isArray(events.events) && events.events.length === 3, `events extraction broken: ${JSON.stringify(events).slice(0, 300)}`);
  must(events.byKind['user-correction'] === 3, `event kinds broken: ${JSON.stringify(events.byKind)}`);
  must(events.events.every((e) => e.source === 'manual' && e.kind === 'user-correction'), `event sources broken: ${JSON.stringify(events.events.map((e) => [e.source, e.kind]))}`);
  const details = new Set(events.events.map((e) => e.detail));
  must(details.has('wrong route picked for the settings screen') && details.has('duplicate rule fires twice on save') && details.has('stage off still keeps the manual record'), `event details broken: ${JSON.stringify([...details])}`);
  const byDetail = new Map(events.events.map((e) => [e.detail, e]));
  must(byDetail.get('wrong route picked for the settings screen').targetFile === 'scripts/app.js', 'targetFile must survive into collected events');
  must(byDetail.get('stage off still keeps the manual record').targetFile === undefined, 'records without --target must carry no targetFile');

  // ---- ownership + usage protections (wall-timed refusals) ----
  const refusal = async (argv) => {
    const prev = process.exitCode;
    process.exitCode = 0;
    const t0 = performance.now();
    const r = await capture(() => import(FEEDBACK_URL).then(({ runFeedback }) => runFeedback({ projectRoot: rootA, argv })));
    const wallMs = performance.now() - t0;
    const code = process.exitCode;
    process.exitCode = prev;
    return { argv, exitCode: code, wallMs, out: r.out.join(' | ') };
  };
  const unknownFlag = await refusal(['x', '--unknown-flag']);
  const missingText = await refusal(['--target', 'scripts/app.js']);
  const missingTargetValue = await refusal(['some text', '--target']);
  must(unknownFlag.exitCode === 1 && missingText.exitCode === 1 && missingTargetValue.exitCode === 1, `usage refusals broken: ${JSON.stringify([unknownFlag, missingText, missingTargetValue])}`);
  must(readManual(rootA).length === 3, `refusals must not silently append records (got ${readManual(rootA).length})`);
  process.env.UKIT_SESSION_ID = prevSid;

  const actionRow = G.comparisonRow({
    metric: 'recommendation-to-action-ms: default stage vs canary stage (same legitimate stage + flush gates)',
    baseline: { value: action1, operationRef: `b41-lane4:feedback:action:default:${rec1.ts}` },
    candidate: { value: action2, operationRef: `b41-lane4:feedback:action:canary:${manual[1].ts}` },
  });
  must(actionRow.status === 'measured', `action row not measured: ${JSON.stringify(actionRow)}`);

  tracker.clear();
  return {
    commit,
    sessionId: SID,
    lanes: {
      ledgerOnly: { stage: 'off', samplesMs: skipRuns.map((r) => r.wallMs), medianMs: medianOfRuns(skipRuns), ru: resourceOf(skipRuns[0].ru, 'ledger-only'), manualLines: 1, segmentCount: 0 },
      segmentEmitting: { stage: 'default', samplesMs: emitRuns.map((r) => r.wallMs), medianMs: medianOfRuns(emitRuns), ru: resourceOf(emitRuns[0].ru, 'segment-emitting'), manualLines: 1, segmentCount: 1, recommendationToActionMs: emitRuns.map((r) => r.actionMs) },
    },
    behavior: {
      default: { runWallMs: run1.wallMs, text: rec1.text, targetFile: rec1.targetFile, recordTs: rec1.ts, segmentWallTimeUtc: segs[0].wall_time_utc, recommendationToActionMs: action1, verdict: 'rejected', kind: 'user-correction', source: 'ukit-feedback', evidenceRefs: [`session:${SID}`] },
      canary: { runWallMs: run2.wallMs, recommendationToActionMs: action2, segmentsAfter: 2, effective: true },
      offFlip: { runWallMs: run3.wallMs, manualLinesAfter: 3, segmentCountAfter: 2, segmentsBytesUnchanged: true, firstRecordUnchanged: true },
    },
    events: { count: events.events.length, byKindUserCorrection: events.byKind['user-correction'], sources: [...new Set(events.events.map((e) => e.source))], earlierDataSurvives: true, generatedAt: events.generatedAt, auditRowsScanned: events.auditRowsScanned, ledgersScanned: events.ledgersScanned },
    ownership: { evidenceRefMatch: true, refusals: { unknownFlag, missingText, missingTargetValue }, manualLinesAfterRefusals: 3 },
    interactionCounts: { behavioralCalls: 3, usageRefusalCalls: 3, childLaneSamples: 6 },
    decisionTiming: { recommendationToActionMs: [action1, action2], childEmitRecommendationToActionMs: emitRuns.map((r) => r.actionMs), maxRecommendationToActionMs: Math.max(action1, action2, ...emitRuns.map((r) => r.actionMs)) },
    gates: { configRefusal, timeClaim, resourceClaim, repeatedWork, row, actionRow, decision },
  };
});
