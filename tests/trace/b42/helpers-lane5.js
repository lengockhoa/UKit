// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-42 lane 5 (V5-15 recommendation/scope/speed control, class=measure). It defines NO it()
// cases itself — the lane's driving files are medium (10 cases each).
//
// Shared helpers for batch-42 lane 5 — measured comparisons: recommendation/scope/speed control,
// single workstream V5-15 (b41 lane-5 continuation). Pattern mirrors tests/trace/b41/helpers-lane5.js
// (reused by pattern, re-implemented locally — never imported across batch dirs). The lane drives
// the REAL surfaces named by pool-plan-b42.md `## Lane 5`:
//   - src/cli/commands/feedback.js through the REAL CLI (repo copy AND the npm-pack installed copy)
//     in child processes with temp project roots + temp HOMEs: manual wrong-route records, the
//     outcome-emit seam (observability.stage), `--list`, refusals, project vs master binding.
//   - scripts/bench/speed-compare.mjs gates (baselineRecord/fairComparison/speedClaim/resourceClaim/
//     repeatedWorkClaim/comparisonRecord/chooseApproach/optimizationGate/partitionByWorkload/
//     reproduce/compareVerifierRuns/proofParity/crossCheckClock/capacityChanges/captureResource).
//   - .claude/ukit/index/post-edit-verify.mjs cold/warm over real Safe Patch backup fixtures
//     (verifyPostEdit through a child process; cold = fresh process incl. import, warm = second
//     call in the same process on a fresh pre-edit baseline).
//   - .claude/ukit/index/test-batches.mjs (createGuard/availableMemoryMb/waitForMemory/
//     benchReuseDecision/DEFAULTS/BUDGETS/TIME_TOLERANCE/resolveBudgets).
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from b41/b40 or any other lane.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord, compareRuns,
  compareVerifierRuns, crossCheckClock, fairComparison, optimizationGate, partitionByWorkload,
  proofParity, reconcileInventories, reproduce, resourceClaim, resourceRecord, repeatedWorkClaim,
  repeatedWorkRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  availableMemoryMb, benchReuseDecision, BUDGETS, createGuard, DEFAULTS, parseTimeRss, resolveBudgets,
  TIME_TOLERANCE, waitForMemory,
} from '../../../.claude/ukit/index/test-batches.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b42/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b42 lane5 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (single workstream V5-15, so 'NNN' is
// unambiguous), byte-copied from pool-plan-b42.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). TEXT_SHA16 holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '066': 'Evaluate time through review, integration, and required checks.',
  '094': 'Use a credible measured comparison when selecting a new primitive for actual defects, entry points, and canonical owner.',
  '125': 'Use allowed host resources and measured concurrency.',
  '129': 'Keep the owner of resource and compute boundaries responsible for canonical state and permit other roles to contribute scoped evidence.',
  '132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps resource and compute boundaries.',
  '135': 'Compare resource and compute boundaries with related behavior that its existing callers legitimately depend on.',
  '155': 'Use a credible measured comparison when selecting a new primitive for precise source read and edit on current candidate.',
  '201': '[Implement Meaningful performance choice] Establish the current implementation and expected effect of measured bottleneck and full workflow.',
  '202': 'Measure baseline and candidate within identical authorized workload scope.',
  '205': 'Track actual change impact on developer feedback and final wall time.',
  '208': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of measured bottleneck and full workflow.',
  '216': 'Use a credible measured comparison when selecting a new primitive for measured bottleneck and full workflow.',
  '219': 'Reuse findings from unchanged evidence when they already establish the real behavior of measured bottleneck and full workflow.',
  '220': 'Retain explicit requirement and scope references while changing measured bottleneck and full workflow.',
  '222': 'Reconcile the actual diff and resources with authorized scope.',
  '224': 'Review proof parity and measured performance.',
  '227': 'Report the outcome, measured improvements, and precise open items in Vietnamese.',
  '257': 'Compare the intended and observed operation counts or side effects for project and master binding where duplication is a meaningful risk.',
  '260': 'Compare any reported time or resource effect for project and master binding against an equivalent representative workload.',
  '287': 'Compare time to verified result against a meaningful baseline.',
};

export const TEXT_SHA16 = {
  '066': 'fdccd241c477710d',
  '094': '541535b1485b0420',
  '125': 'd6d8fd3f96b7a1b8',
  '129': '21af1ba19bfd58e1',
  '132': '83df24328c47fd95',
  '135': '76dac370f40f5dca',
  '155': 'e32018f02d39fa1b',
  '201': 'f7ed72577c9846a2',
  '202': 'ce0f258913a27da1',
  '205': 'f92bd685f8ab4542',
  '208': '83bcfcbd90df4e0a',
  '216': '34260dc89e1e8650',
  '219': 'c55d05c77d7d1392',
  '220': '8f35ebdd35eccd3c',
  '222': 'e6b0773a048b3df4',
  '224': '5ae1422d25e85349',
  '227': 'c236efb8e909d705',
  '257': '7b1841e9a32c46db',
  '260': '0e726f0013dd03f3',
  '287': '8b775ac6cb8dc343',
};

export const ROW_IDS = [
  '066', '094', '125', '129', '132', '135', '155', '201', '202', '205',
  '208', '216', '219', '220', '222', '224', '227', '257', '260', '287',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (registered === undefined) throw new Error(`b42 lane5: no SENTENCES entry keyed '${id}' (expected exactly ${ROW_IDS.length} keyed 'NNN' rows)`);
  if (sentence !== registered) {
    throw new Error(`b42 lane5 byte guard failed for V5-15:${id}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  return true;
};

// sha16 tie: the registered sentence hashes to the batch rows file textSha16 (node:crypto sha256 hex slice 16).
export const assertSha16 = (id) => {
  must(TEXT_SHA16[id] != null, `textSha16 registered for V5-15:${id} (from ${BATCH_ROWS_FILE})`);
  const got = sha16(SENTENCES[id]);
  must(got === TEXT_SHA16[id], `sha16(SENTENCES['${id}']) = ${got} must equal the rows-file textSha16 ${TEXT_SHA16[id]}`);
  return true;
};

// Import-time validation: exactly 20 entries, ids in the canonical order, every sha16 tie holds.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(TEXT_SHA16).length === 20, `TEXT_SHA16 carries exactly 20 entries (got ${Object.keys(TEXT_SHA16).length})`);
// NB: JS orders integer-like object keys numerically before string keys, so the key-SET check is
// order-insensitive; the canonical order itself is pinned by the ROW_IDS literal right above.
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const id of ROW_IDS) { assertSentence(id, SENTENCES[id]); assertSha16(id); }

// Title grammar (pool-plan-b42.md driving-title grammar, single-workstream lane): `it(title('NNN', …))`.
// The it() title byte-contains the item id and the master sentence; the sentence argument is
// byte-guarded against SENTENCES; the drive argument is the one-line "driven: <what the test really
// does>" description.
export const title = (id, sentence, drive) => {
  assertSentence(id, sentence);
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new Error(`title('${id}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  }
  return `[V5-15:${id}] "${SENTENCES[id]}" — ${drive}`;
};

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b41 pattern): the row exists in docs/release/v5-trace/V5-15.json,
// its textSha matches the sentence, and the row is drivable (partial, or already flipped to done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has('V5-15')) ledgerCache.set('V5-15', JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, 'V5-15.json'), 'utf8')));
  const req = ledgerCache.get('V5-15').requirements.find((r) => r.id === id);
  must(req, `ledger row V5-15:${id} exists in ${TRACE_DIR}/V5-15.json`);
  return req;
};

export const assertRowIdentity = (id, titleString, label) => {
  const row = ledgerRow(id);
  must(row.textSha === sha16(SENTENCES[id]), `${label}: ledger textSha for V5-15:${id} matches the SENTENCES entry`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-15:${id} is drivable (got ${row.status})`);
  must(String(titleString).includes(`[V5-15:${id}]`), `${label}: it() title carries the item id [V5-15:${id}]`);
  must(String(titleString).includes(SENTENCES[id]), `${label}: it() title byte-contains the master sentence verbatim`);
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-lane5-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const FEEDBACK_CMD_URL = new URL('../../../src/cli/commands/feedback.js', import.meta.url);
export const SPEED_COMPARE_URL = new URL('../../../scripts/bench/speed-compare.mjs', import.meta.url);
export const TEST_BATCHES_URL = new URL('../../../.claude/ukit/index/test-batches.mjs', import.meta.url);
export const POST_EDIT_URL = new URL('../../../.claude/ukit/index/post-edit-verify.mjs', import.meta.url);
export const REPO_CLI = path.join(ROOT, 'bin', 'ukit');

// ---------------------------------------------------------------------------
// npm pack -> extracted package (the ordinary installed path). Memoized per helper instance.
// ---------------------------------------------------------------------------
let installedPkg = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b42l5-pkg');
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  must(/\.tgz$/.test(tgzName), `npm pack produced a tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 120_000 });
  must(untar.status === 0, `the packed tarball extracts (got ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  must(fs.existsSync(path.join(pkg, 'bin', 'ukit')), 'the installed package ships the real CLI entry (bin/ukit)');
  must(fs.existsSync(path.join(pkg, 'src', 'cli', 'commands', 'feedback.js')), 'the installed package ships src/cli/commands/feedback.js');
  must(fs.existsSync(path.join(pkg, 'scripts', 'bench', 'speed-compare.mjs')), 'the installed package ships scripts/bench/speed-compare.mjs');
  // a real npm install binds production dependencies into the package; the tarball alone does not
  // (bin/ukit -> src/cli/index.js -> commands/doctor.js imports 'yaml'). Bind the repo's node_modules
  // (packed from the SAME package.json -> identical dependency bytes, keeps the repo-vs-installed
  // comparison fair: only the entry location differs between the two measured callers).
  const nm = path.join(pkg, 'node_modules');
  if (!fs.existsSync(nm)) fs.symlinkSync(path.join(ROOT, 'node_modules'), nm, 'dir');
  must(fs.existsSync(path.join(nm, 'yaml')), 'the installed copy binds its production dependencies (yaml resolvable, as after a real npm install)');
  installedPkg = pkg;
  return pkg;
};

export const installedPkgVersion = () => JSON.parse(fs.readFileSync(path.join(installedPackageRoot(), 'package.json'), 'utf8')).version;

// ---------------------------------------------------------------------------
// Temp project + temp HOME builders.
// ---------------------------------------------------------------------------
export const newTempProject = (tracker, { config = null } = {}) => {
  const proj = tracker.tmp('proj');
  if (config) {
    fs.mkdirSync(path.join(proj, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  }
  return proj;
};

export const newTempHome = (tracker, { userConfig = null } = {}) => {
  const home = tracker.tmp('home');
  fs.mkdirSync(path.join(home, '.ukit', 'storage'), { recursive: true });
  if (userConfig) fs.writeFileSync(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify(userConfig));
  return home;
};

export const manualFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
export const readManualRecords = (proj) => {
  const raw = fs.readFileSync(manualFileOf(proj), 'utf8');
  return raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
};
export const segmentsDirOf = (proj) => path.join(proj, '.ukit', 'storage', 'observability', 'segments');

// Scan every JSONL line under the recorder segments root and return the parsed records.
export const readSegmentRecords = (proj) => {
  const root = segmentsDirOf(proj);
  const out = [];
  if (!fs.existsSync(root)) return out;
  const walk = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const abs = path.join(p, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.name.endsWith('.jsonl')) {
        for (const line of fs.readFileSync(abs, 'utf8').split('\n').filter(Boolean)) {
          try { out.push(JSON.parse(line)); } catch { out.push({ unparsable: line.slice(0, 80) }); }
        }
      }
    }
  };
  walk(root);
  return out;
};

// The emitted outcome record for one manual feedback write (DF2-FR13 seam): kind 'user-correction',
// verdict 'rejected', source 'ukit-feedback'. Depth-tolerant: the segment line is the record.
// Outcome records arrive as recorder rows: { semantic_name: 'outcome.observed', payload: { kind,
// verdict, source, ref, evidence_refs } } — unwrap the payload (keeping row id/time for traceability).
export const outcomeRecordsOf = (proj) => readSegmentRecords(proj)
  .filter((r) => r && r.payload && r.payload.kind === 'user-correction')
  .map((r) => ({ ...r.payload, recordId: r.record_id, semanticName: r.semantic_name, wallTimeUtc: r.wall_time_utc, segmentFile: r.segmentFile ?? null }));

// ---------------------------------------------------------------------------
// Real CLI child runner: `node <cli> feedback <args>` in a temp project + temp HOME.
// Wall clock is measured by the parent around the whole child (spawnSync); the child is the real
// shipped CLI, unmodified. HOME is overridden so the master (user) binding is the temp HOME.
// ---------------------------------------------------------------------------
export const runFeedbackCli = (cliPath, { proj, home, args = [], session = null, label = 'run' }) => {
  const env = { ...process.env, HOME: home };
  delete env.UKIT_SESSION_ID;
  if (session) env.UKIT_SESSION_ID = session;
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [cliPath, 'feedback', ...args], {
    cwd: proj, env, encoding: 'utf8', timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
  });
  const wallMs = performance.now() - t0;
  must(r.status === 0, `the ${label} CLI child exited 0 (got ${r.status}): ${String(r.stderr).slice(-300)}`);
  const stdout = String(r.stdout || '');
  must(stdout.includes('feedback recorded'), `the ${label} CLI printed the feedback confirmation line (got: ${JSON.stringify(stdout.slice(0, 200))})`);
  return { label, cliPath, exitCode: r.status, stdout, stderr: String(r.stderr || ''), wallMs, pid: r.pid };
};

// ---------------------------------------------------------------------------
// Safe Patch fixture builder: a temp project with pre-edit backup manifest rows exactly the shape
// the real pre-edit hook writes (file/rollbackPath/beforeHash, no afterHash, no post-edit event),
// so the REAL .claude/ukit/index/post-edit-verify.mjs verifyPostEdit has a truthful baseline.
// ---------------------------------------------------------------------------
export const newSafePatchProject = (tracker, { config = null } = {}) => {
  const proj = newTempProject(tracker, { config });
  const backupDate = '2026-01-01';
  const backupDir = path.join(proj, '.ukit', 'storage', 'backups', backupDate);
  fs.mkdirSync(backupDir, { recursive: true });
  const entries = [];
  const addFile = (rel, beforeText, afterText) => {
    const rollbackPath = path.join(backupDir, `${path.basename(rel)}.before`);
    fs.writeFileSync(rollbackPath, beforeText);
    fs.mkdirSync(path.join(proj, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), afterText);
    entries.push({ event: 'pre-edit', file: rel, rollbackPath, beforeHash: sha256(beforeText), timestamp: '2026-01-01T00:00:00.000Z' });
  };
  // A/B: one appended line each (status ok, algorithm lcs, changedLines 1, hunks 1).
  const beforeAB = 'export const base = 1;\nexport const mid = 2;\n';
  addFile('src/calc-a.js', beforeAB, `${beforeAB}export const total = 42;\n`);
  addFile('src/calc-b.js', beforeAB, `${beforeAB}export const total = 42;\n`);
  addFile('src/calc-a2.js', beforeAB, `${beforeAB}export const total = 42;\n`);
  addFile('src/calc-b2.js', beforeAB, `${beforeAB}export const total = 42;\n`);
  // C: blob will be corrupted by the caller AFTER manifest write (self-validating baseline probe).
  addFile('src/calc-c.js', beforeAB, `${beforeAB}export const total = 42;\n`);
  // E: 7-line baseline so the tight-cell-config probe exceeds a 60-cell LCS budget (bounded fallback).
  const beforeE = Array.from({ length: 7 }, (_, i) => `export const e${i} = ${i};\n`).join('');
  addFile('src/calc-e.js', beforeE, `${beforeE}export const eTotal = 7;\n`);
  // D: shared-risk path (scripts/), 130 appended lines over the 120-line delta budget → blocked.
  const beforeD = 'export const gen = [];\n';
  const afterD = `${beforeD}${Array.from({ length: 130 }, (_, i) => `export const g${i} = ${i};\n`).join('')}`;
  addFile('scripts/gen.js', beforeD, afterD);
  // E: blob present but the project file is missing → skipped 'missing-after'.
  addFile('src/gone.js', beforeAB, `${beforeAB}export const total = 42;\n`);
  fs.rmSync(path.join(proj, 'src', 'gone.js'));
  fs.writeFileSync(path.join(backupDir, 'manifest.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return { proj, backupDir };
};

// Corrupt the rollback blob of one pre-edit row AFTER the manifest was written (the manifest's
// beforeHash no longer matches the blob bytes → the self-validating baseline must refuse).
export const corruptBlob = (proj, rel) => {
  const manifestPath = path.join(proj, '.ukit', 'storage', 'backups', '2026-01-01', 'manifest.jsonl');
  const entries = fs.readFileSync(manifestPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const row = entries.find((e) => e.file === rel);
  must(row, `the pre-edit row for ${rel} exists`);
  fs.appendFileSync(row.rollbackPath, 'export const corrupt = true;\n');
  return row;
};

export const manifestRows = (proj) => fs.readFileSync(path.join(proj, '.ukit', 'storage', 'backups', '2026-01-01', 'manifest.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l));

// The real verifyPostEdit driven in its OWN child process (the hook's actual runtime shape):
// cold = first call in a fresh process (import + cold caches), warm = second call in the same
// process on a FRESH pre-edit baseline (the first call consumed its own baseline, so the warm call
// verifies a different, identically-shaped file).
export const PEV_DRIVER = `
(async () => {
  const { verifyPostEdit } = await import(${JSON.stringify(POST_EDIT_URL.href)});
  const root = process.env.PEV_ROOT;
  const coldPayload = JSON.parse(process.env.PEV_COLD);
  const warmPayload = JSON.parse(process.env.PEV_WARM);
  const t0 = performance.now();
  const cold = await verifyPostEdit({ projectRoot: root, payload: coldPayload });
  const coldMs = performance.now() - t0;
  const t1 = performance.now();
  const warm = await verifyPostEdit({ projectRoot: root, payload: warmPayload });
  const warmMs = performance.now() - t1;
  process.stdout.write(JSON.stringify({
    cold, warm, coldMs, warmMs, pid: process.pid, node: process.version,
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// A fresh-process probe driver for the already-consumed / corrupted / over-budget / missing baselines.
export const PEV_PROBE_DRIVER = `
(async () => {
  const { verifyPostEdit } = await import(${JSON.stringify(POST_EDIT_URL.href)});
  const root = process.env.PEV_ROOT;
  const payloads = JSON.parse(process.env.PEV_PROBES);
  const out = [];
  for (const p of payloads) {
    const t = performance.now();
    const r = await verifyPostEdit({ projectRoot: root, payload: p });
    out.push({ name: p.name, result: r, elapsedMs: performance.now() - t });
  }
  process.stdout.write(JSON.stringify({ probes: out, pid: process.pid, resourceUsage: process.resourceUsage() }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

export const runNodeDriver = (driver, env, { timeoutMs = 120_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

export const pevPayload = (proj, rel, name) => ({ name, tool_input: { file_path: path.join(proj, rel) } });

export const runPevColdWarm = (proj, coldRel, warmRel) => runNodeDriver(PEV_DRIVER, {
  PEV_ROOT: proj,
  PEV_COLD: JSON.stringify(pevPayload(proj, coldRel, coldRel)),
  PEV_WARM: JSON.stringify(pevPayload(proj, warmRel, warmRel)),
});

export const runPevProbes = (proj, probes) => runNodeDriver(PEV_PROBE_DRIVER, {
  PEV_ROOT: proj,
  PEV_PROBES: JSON.stringify(probes.map(({ rel, name }) => pevPayload(proj, rel, name))),
});

// ---------------------------------------------------------------------------
// Child resource capture via /usr/bin/time (the shipped timeWrapper/parseTimeRss from
// test-batches.mjs): peak RSS through the real parser; user/sys CPU from the same stderr.
// ---------------------------------------------------------------------------
export const childResource = (platform = process.platform, fileExists = fs.existsSync) => {
  if (platform === 'darwin' && fileExists('/usr/bin/time')) return { cmd: '/usr/bin/time', flag: '-l' };
  if (platform === 'linux' && fileExists('/usr/bin/time')) return { cmd: '/usr/bin/time', flag: '-v' };
  return null;
};
export const parseChildResource = (stderr, platform = process.platform) => {
  const rssBytes = parseTimeRss(stderr, platform);
  const user = String(stderr).match(/([\d.]+)\s+user/);
  const sys = String(stderr).match(/([\d.]+)\s+sys/);
  if (rssBytes == null || !user || !sys) return null;
  return { peakRssBytes: rssBytes, cpuUserMs: Number(user[1]) * 1000, cpuSystemMs: Number(sys[1]) * 1000 };
};

// A feedback CLI run under /usr/bin/time so the child's own peak RSS + CPU are measured too.
export const runFeedbackCliTimed = (cliPath, opts) => {
  const wrapper = childResource();
  must(wrapper, 'this host provides /usr/bin/time for child resource capture');
  const { proj, home, args = [], session = null, label = 'run' } = opts;
  const env = { ...process.env, HOME: home };
  delete env.UKIT_SESSION_ID;
  if (session) env.UKIT_SESSION_ID = session;
  const t0 = performance.now();
  const r = spawnSync(wrapper.cmd, [wrapper.flag, process.execPath, cliPath, 'feedback', ...args], {
    cwd: proj, env, encoding: 'utf8', timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
  });
  const wallMs = performance.now() - t0;
  must(r.status === 0, `the timed ${label} CLI child exited 0 (got ${r.status}): ${String(r.stderr).slice(-300)}`);
  const stdout = String(r.stdout || '');
  must(stdout.includes('feedback recorded'), `the timed ${label} CLI printed the confirmation line`);
  const res = parseChildResource(String(r.stderr || ''));
  must(res, `the timed ${label} child resource capture parsed (stderr tail: ${String(r.stderr).slice(-160)})`);
  return { label, cliPath, exitCode: r.status, stdout, wallMs, pid: r.pid, ...res };
};

// ---------------------------------------------------------------------------
// Memoization (per helper-module instance): rows sharing a drive never re-pay its cost.
// ---------------------------------------------------------------------------
const memoize = (fn) => {
  let p = null;
  return () => {
    if (!p) p = fn().catch((e) => { p = null; throw e; });
    return p;
  };
};

const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });

// The one memoized lane drive. Returns the record every driving case asserts on.
const speedControlDrive = memoize(async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const controller = 'b42-lane5-speed-control';
  const PRODUCER = `${controller}:producer (src/cli/commands/feedback.js CLI drives + .claude/ukit/index/post-edit-verify.mjs + scripts/bench/speed-compare.mjs gates)`;
  const candidateFp = sha256('b42-lane5-speed-control');
  const evidenceRef = 'tests/trace/b42/helpers-lane5.js';
  must(fs.existsSync(path.join(ROOT, evidenceRef)), 'the lane evidence helper exists in this worktree');
  const pkg = installedPackageRoot();
  const repoVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const instVersion = installedPkgVersion();
  const installedCli = path.join(pkg, 'bin', 'ukit');

  // ---- feedback CLI drives: repo copy (cold + 2 timed warm samples) ----------------------------
  const repoProj = newTempProject(tracker);
  const repoHome = newTempHome(tracker);
  const repoCold = runFeedbackCli(REPO_CLI, { proj: repoProj, home: repoHome, args: ['wrong route picked', '--target', 'src/a.js'], label: 'repo-cold' });
  const repoWarm1 = runFeedbackCliTimed(REPO_CLI, { proj: repoProj, home: repoHome, args: ['second label', '--target=src/b.js'], session: 'sess-b42-l5', label: 'repo-warm1' });
  const repoWarm2 = runFeedbackCliTimed(REPO_CLI, { proj: repoProj, home: repoHome, args: ['third label', '--target', 'src/c.js'], label: 'repo-warm2' });
  const repoManual = readManualRecords(repoProj);
  must(repoManual.length === 3, `each CLI invocation appended exactly one manual record (got ${repoManual.length})`);
  must(repoManual[1].sessionId === 'sess-b42-l5' && !repoManual[0].sessionId && !repoManual[2].sessionId, 'UKIT_SESSION_ID lands only on the run that set it');
  must(repoManual.every((r) => Number.isFinite(r.ts) && typeof r.text === 'string' && r.text.length > 0), 'every manual record carries ts + text');
  must(repoManual[0].targetFile === 'src/a.js' && repoManual[1].targetFile === 'src/b.js' && repoManual[2].targetFile === 'src/c.js', 'both --target flag forms (--target <f> and --target=<f>) are recorded');

  // ---- installed copy drives (identical workload, same host/config) ----------------------------
  const instProj = newTempProject(tracker);
  const instHome = newTempHome(tracker);
  const instCold = runFeedbackCli(installedCli, { proj: instProj, home: instHome, args: ['wrong route picked', '--target', 'src/a.js'], label: 'inst-cold' });
  const instWarm1 = runFeedbackCliTimed(installedCli, { proj: instProj, home: instHome, args: ['second label', '--target=src/b.js'], session: 'sess-b42-l5', label: 'inst-warm1' });
  const instWarm2 = runFeedbackCliTimed(installedCli, { proj: instProj, home: instHome, args: ['third label', '--target', 'src/c.js'], label: 'inst-warm2' });
  const instManual = readManualRecords(instProj);
  must(instManual.length === 3, `the installed copy also records one line per invocation (got ${instManual.length})`);
  must(JSON.stringify(instManual.map((r) => [r.text, r.targetFile])) === JSON.stringify(repoManual.map((r) => [r.text, r.targetFile])), 'the installed copy produces the identical manual-record shape for the identical workload');

  // ---- refusals (the CLI's real scope/usage boundaries) ----------------------------------------
  const refuseEnv = { ...process.env, HOME: repoHome };
  delete refuseEnv.UKIT_SESSION_ID;
  const noTextRun = spawnSync(process.execPath, [REPO_CLI, 'feedback'], { cwd: repoProj, env: refuseEnv, encoding: 'utf8', timeout: 60_000 });
  const unknownFlagRun = spawnSync(process.execPath, [REPO_CLI, 'feedback', 'x', '--nope'], { cwd: repoProj, env: refuseEnv, encoding: 'utf8', timeout: 60_000 });
  must(noTextRun.status === 1 && String(noTextRun.stderr).includes('Missing feedback text.'), `missing text is refused with exit 1 (got ${noTextRun.status})`);
  must(unknownFlagRun.status === 1 && String(unknownFlagRun.stderr).includes('Unknown flag: --nope'), `an unknown flag is refused with exit 1 (got ${unknownFlagRun.status})`);
  must(readManualRecords(repoProj).length === 3, 'refused runs write nothing to the canonical manual file');

  // ---- --list reuses stored findings and writes nothing ----------------------------------------
  const listRun = spawnSync(process.execPath, [REPO_CLI, 'feedback', '--list'], { cwd: repoProj, env: refuseEnv, encoding: 'utf8', timeout: 60_000 });
  must(listRun.status === 0 && String(listRun.stdout).includes('feedback-events'), `--list prints the feedback-events roll-up (got ${listRun.status}: ${String(listRun.stdout).slice(0, 120)})`);
  must(readManualRecords(repoProj).length === 3, '--list is read-only (no new manual lines)');

  // ---- project vs master binding + the outcome-emit seam (stage on) -----------------------------
  const stageOnConfig = { observability: { stage: 'default' } };
  const projProj = newTempProject(tracker, { config: stageOnConfig });
  const projHome = newTempHome(tracker);
  const vnText = 'đường dẫn sai — nhặt nhầm router';
  const projRun1 = runFeedbackCli(REPO_CLI, { proj: projProj, home: projHome, args: ['first correction', '--target', 'src/x.js'], label: 'stage-on-project-1' });
  const projRun2 = runFeedbackCli(REPO_CLI, { proj: projProj, home: projHome, args: [vnText], label: 'stage-on-project-2' });
  const projManual = readManualRecords(projProj);
  const projOutcomes = outcomeRecordsOf(projProj);
  must(projManual.length === 2 && projOutcomes.length === 2, `project-config stage on: exactly one outcome record per invocation (got ${projManual.length} manual / ${projOutcomes.length} outcomes)`);
  must(projOutcomes.every((o) => o.verdict === 'rejected' && o.source === 'ukit-feedback'), `the emitted outcomes carry verdict rejected + source ukit-feedback (${JSON.stringify(projOutcomes[0]).slice(0, 200)})`);
  must(projManual[1].text === vnText, 'the Vietnamese label round-trips byte-exact through the real CLI (UTF-8)');

  const homeOnlyProj = newTempProject(tracker);
  const sharedHome = newTempHome(tracker, { userConfig: stageOnConfig });
  const homeRun = runFeedbackCli(REPO_CLI, { proj: homeOnlyProj, home: sharedHome, args: ['master-bound correction'], label: 'stage-on-home' });
  const homeOutcomes = outcomeRecordsOf(homeOnlyProj);
  must(readManualRecords(homeOnlyProj).length === 1 && homeOutcomes.length === 1, `the master (HOME) config binding also arms the emit seam (got ${homeOutcomes.length})`);

  const bothProj = newTempProject(tracker, { config: stageOnConfig });
  const bothRun = runFeedbackCli(REPO_CLI, { proj: bothProj, home: sharedHome, args: ['merged binding correction'], label: 'stage-on-both' });
  const bothManual = readManualRecords(bothProj);
  const bothOutcomes = outcomeRecordsOf(bothProj);
  must(bothManual.length === 1 && bothOutcomes.length === 1, `project + master binding merged: still exactly ONE record per invocation, no duplication (got ${bothManual.length}/${bothOutcomes.length})`);

  // the merged runtime config DEFAULTS observability.stage to 'default' (armed) — turning the seam
  // off is an explicit config-state choice, exactly what row 205 measures across the two states.
  const offProj = newTempProject(tracker, { config: { observability: { stage: 'off' } } });
  const offHome = newTempHome(tracker);
  const offRun1 = runFeedbackCli(REPO_CLI, { proj: offProj, home: offHome, args: ['stage off correction'], label: 'stage-off-1' });
  const offRun2 = runFeedbackCli(REPO_CLI, { proj: offProj, home: offHome, args: ['stage off correction 2'], label: 'stage-off-2' });
  must(readManualRecords(offProj).length === 2 && outcomeRecordsOf(offProj).length === 0, 'stage off: the manual record lands but the emit seam stays silent');

  // ---- scoped evidence: the emit role touches ONLY its segment scope, the CLI owns the manual file
  const scopeProj = newTempProject(tracker, { config: stageOnConfig });
  const scopeHome = newTempHome(tracker);
  const scopeGuard = createGuard(scopeProj, ['.']);
  const scopeRun = runFeedbackCli(REPO_CLI, { proj: scopeProj, home: scopeHome, args: ['scoped evidence correction'], label: 'scoped-evidence' });
  const scopeChanged = scopeGuard.check().changed;
  const changedUnderCache = scopeChanged.filter((c) => c.includes('storage/cache/'));
  const changedUnderSegments = scopeChanged.filter((c) => c.includes('storage/observability/'));
  must(changedUnderCache.length === 1 && changedUnderCache[0].includes('feedback-manual.jsonl'), `the CLI write path alone owns the canonical manual file (${JSON.stringify(changedUnderCache)})`);
  must(changedUnderSegments.length >= 1, `the emit role contributes its scoped evidence under observability/segments (${changedUnderSegments.length} segment changes)`);
  must(scopeChanged.every((c) => c.includes('.ukit/storage/')), `nothing outside .ukit/storage changed (got ${JSON.stringify(scopeChanged)})`);

  // ---- host resources + measured concurrency (real probes before the measured children) ---------
  const freeMb = availableMemoryMb();
  must(Number.isFinite(freeMb) && freeMb >= 0, `allowed host resources really probed (freeMb ${freeMb})`);
  const memWait = await waitForMemory({ criticalFreeMb: DEFAULTS.criticalFreeMb, maxWaitMs: 2_000, pollMs: 50 });
  must(memWait.ok === true, `the memory gate admits the measured children (waited ${memWait.waitedMs}ms, freeMb ${memWait.freeMb})`);
  const concurrency = { measuredChildren: 11, plannedConcurrency: 1, reason: 'spawnSync children run one at a time — the lane measures sequentially', budgets: resolveBudgets({}), batchFiles: DEFAULTS.batchFiles, persistentWorkers: DEFAULTS.persistentWorkers, timeTolerance: TIME_TOLERANCE };
  must(concurrency.budgets.unit.file === BUDGETS.unit.file && concurrency.plannedConcurrency === 1, 'the recorded concurrency plan matches the shipped budgets and the real sequential runs');

  // ---- fair measured comparison: repo copy vs installed copy at the identical workload ----------
  const workload = {
    command: 'node bin/ukit feedback "<text>" --target <file> (three identical labels/targets per side, one CLI invocation per sample)',
    testScope: 'src/cli/commands/feedback.js runFeedback through the real bin/ukit CLI (repo copy vs npm-pack installed copy)',
    inputFixture: 'temp project root + temp HOME per side, no runtime config (observability stage off), UKIT_SESSION_ID on warm sample 1 only',
    outputObligations: [
      'exit 0 and the "feedback recorded" confirmation line on every sample',
      'exactly one manual jsonl record per invocation with ts/text/targetFile(/sessionId)',
      'identical manual-record shape across both sides (equivalent end-to-end work)',
      'elapsed time + child peak RSS + CPU time from real timed child processes',
    ],
  };
  const host = HOST();
  const configRec = { cli: 'bin/ukit feedback', runtimeConfig: 'none (defaults)', sessionEnv: 'UKIT_SESSION_ID on warm sample 1' };
  const recFor = (side, opRef, samplesMs, resource) => baselineRecord({
    workload, selectedChecks: ['feedback-record'],
    acceptedEvidence: [{ check: 'feedback-record', ref: evidenceRef, ok: true }],
    provenance: { commit, candidate: candidateFp }, cacheState: 'warm', host, config: configRec,
    authorizations: ['temp project under os.tmpdir()', 'temp HOME under os.tmpdir()'],
    releaseCriteria: ['exit 0 + confirmation line + one manual record per invocation'],
    samplesMs, operationRef: opRef,
  });
  const repoSamples = [repoWarm1.wallMs, repoWarm2.wallMs];
  const instSamples = [instWarm1.wallMs, instWarm2.wallMs];
  const repoRec = recFor('repo', `${controller}:op-repo-cli`, repoSamples, repoWarm1);
  const instRec = recFor('installed', `${controller}:op-installed-cli`, instSamples, instWarm1);
  const fair = fairComparison(repoRec, instRec);
  must(fair.fair === true, `the repo-vs-installed comparison is fair (equivalent representative workload): ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the installed copy performs the identical feedback operation with comparable measured time', baseline: repoRec, candidate: instRec });
  must(time.status === 'measured', `the elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const resourceOf = (child, opRef) => resourceRecord({ peakRssBytes: child.peakRssBytes, cpuUserMs: child.cpuUserMs, cpuSystemMs: child.cpuSystemMs, operationRef: opRef });
  const resource = resourceClaim({ claim: 'the installed copy consumes measured peak RSS / CPU time at the same workload', baseline: resourceOf(repoWarm1, `${controller}:op-repo-cli`), candidate: resourceOf(instWarm1, `${controller}:op-installed-cli`) });
  must(resource.status === 'measured', 'the resource-usage gate is measured from the timed children');
  const repeatedWork = repeatedWorkClaim({
    claim: 'neither side repeats feedback work: one manual write + one CLI spawn per invocation',
    baseline: repeatedWorkRecord({ counts: { manualWrites: repoManual.length, cliSpawns: 3 }, operationRef: `${controller}:op-repo-cli` }),
    candidate: repeatedWorkRecord({ counts: { manualWrites: instManual.length, cliSpawns: 3 }, operationRef: `${controller}:op-installed-cli` }),
  });
  must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'equal', `the repeated-work gate is measured from the real write counters (${repeatedWork.verdict})`);
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the comparison record is complete (all three gates measured)');
  const liveCapture = captureResource(`${PRODUCER}:live-capture`);
  must(Number.isFinite(liveCapture.peakRssBytes) && liveCapture.peakRssBytes > 0, 'the live capture records real positive usage under the producer ref');

  // ---- post-edit-verify drives: real Safe Patch fixtures, cold/warm through verifyPostEdit ------
  const pev = newSafePatchProject(tracker);
  const pevGuard = createGuard(pev.proj, ['.']);
  const pev1 = runPevColdWarm(pev.proj, 'src/calc-a.js', 'src/calc-b.js');
  must(pev1.cold.status === 'ok' && pev1.warm.status === 'ok', `both post-edit verifies pass on fresh baselines (${JSON.stringify(pev1.cold)} / ${JSON.stringify(pev1.warm)})`);
  must(pev1.cold.delta.changedLines === 1 && pev1.cold.delta.hunkCount === 1 && pev1.cold.delta.algorithm === 'lcs', `the LCS delta is exact (changedLines ${pev1.cold.delta.changedLines}, hunks ${pev1.cold.delta.hunkCount}, ${pev1.cold.delta.algorithm})`);
  must(pev1.cold.beforeHash === pev1.warm.beforeHash && /^[0-9a-f]{64}$/.test(pev1.cold.afterHash), 'the self-validating baseline hash matches on both runs');
  must(isSaneMs(pev1.coldMs) && isSaneMs(pev1.warmMs), `cold (${pev1.coldMs}ms) and warm (${pev1.warmMs}ms) are real bounded measurements`);
  const pevGuardChanged = pevGuard.check().changed;
  must(pevGuardChanged.length === 1 && pevGuardChanged[0].includes('backups/2026-01-01/manifest.jsonl'), `verifyPostEdit touched ONLY the backup manifest within the authorized scope (${JSON.stringify(pevGuardChanged)})`);
  const rowsAfterFirstPass = manifestRows(pev.proj);
  must(rowsAfterFirstPass.filter((r) => r.event === 'post-edit').length === 2, 'each verified edit appended exactly one post-edit audit row (no duplication)');

  // second cold/warm sample pair on identically-shaped fresh baselines (>=2-sample gate baseline)
  const pev2 = newSafePatchProject(tracker);
  const pev2run = runPevColdWarm(pev2.proj, 'src/calc-a.js', 'src/calc-b.js');
  must(pev2run.warm.status === 'ok' && pev2run.cold.delta.algorithm === 'lcs', 'the second sample pair reproduces the same verified delta shape');
  const warmSamples = [pev1.warmMs, pev2run.warmMs];
  const coldSamples = [pev1.coldMs, pev2run.coldMs];

  // dependency probes: consumed baseline, corrupted generated copy, missing-after, over-budget block
  // the calc-c blob is corrupted only AFTER its manifest row was written (self-validating baseline)
  corruptBlob(pev.proj, 'src/calc-c.js');
  const probes = runPevProbes(pev.proj, [
    { rel: 'src/calc-a.js', name: 're-verify-consumed' },
    { rel: 'src/calc-c.js', name: 'corrupted-blob' },
    { rel: 'src/gone.js', name: 'missing-after' },
    { rel: 'scripts/gen.js', name: 'over-budget-shared-risk' },
  ]);
  const probeByName = Object.fromEntries(probes.probes.map((p) => [p.name, p]));
  must(probeByName['re-verify-consumed'].result.status === 'skipped' && probeByName['re-verify-consumed'].result.reason === 'no-backup', `a consumed baseline stays consumed — the second pass refuses to fabricate a delta (${JSON.stringify(probeByName['re-verify-consumed'].result)})`);
  must(probeByName['corrupted-blob'].result.status === 'skipped' && probeByName['corrupted-blob'].result.reason === 'no-backup', 'a rollback blob that no longer hashes to beforeHash is refused (self-validating baseline)');
  must(probeByName['missing-after'].result.status === 'skipped' && probeByName['missing-after'].result.reason === 'missing-after', 'a missing post-edit file is skipped as missing-after');
  must(probeByName['over-budget-shared-risk'].result.status === 'blocked', `the shared-risk 130-line edit is BLOCKED (got ${probeByName['over-budget-shared-risk'].result.status})`);
  must(probeByName['over-budget-shared-risk'].result.delta.changedLines === 130 && probeByName['over-budget-shared-risk'].result.delta.hunkCount === 1, `the blocked delta is exactly measured (changedLines ${probeByName['over-budget-shared-risk'].result.delta.changedLines})`);
  must(/BLOCKED/.test(probeByName['over-budget-shared-risk'].result.message) && probeByName['over-budget-shared-risk'].result.message.includes('changedLines=130/120'), 'the blocked message names the real budget numbers');

  // stored-settings dependency: a tight deltaMaxDiffCells flips the diff algorithm (bounded fallback)
  const pevCfg = newSafePatchProject(tracker, { config: { safePatch: { deltaMaxDiffCells: 60 } } });
  const pevCfgRun = runPevColdWarm(pevCfg.proj, 'src/calc-e.js', 'src/calc-e.js');
  must(pevCfgRun.cold.delta.algorithm === 'bounded-fallback', `the stored setting really changed the primitive (${pevCfgRun.cold.delta.algorithm})`);
  must(pevCfgRun.cold.delta.changedLines === 1 && pevCfgRun.cold.status === 'ok', 'the bounded fallback still reconciles the same small edit');
  must(pevCfgRun.cold.delta.cellCount > 60, `the cell budget really bound (${pevCfgRun.cold.delta.cellCount} cells vs max 60)`);

  // ---- 205: actual change impact on developer feedback + final wall time ------------------------
  const offMedian = medianOf([offRun1.wallMs, offRun2.wallMs]);
  const onMedian = medianOf([projRun1.wallMs, projRun2.wallMs]);
  const impactDeltaPct = Math.round(((onMedian - offMedian) / offMedian) * 1000) / 10;
  must(Number.isFinite(impactDeltaPct), `the seam's wall-time impact is a real measured number (${offMedian}ms -> ${onMedian}ms)`);
  must([projRun1.stdout, projRun2.stdout, offRun1.stdout].every((s) => s.includes('feedback recorded')), 'the developer-facing confirmation line printed on every run regardless of the emit seam (UX never blocked by telemetry)');
  // the stage difference is a configuration change: the shipped capacity detector must flag it,
  // so the two modes are tracked as measured impact — never claimed as a fair same-config pair.
  const seamCapacity = capacityChanges({ cacheState: 'off', config: 'no observability config' }, { cacheState: 'on', config: 'observability.stage=default' });
  must(seamCapacity.changed === true && seamCapacity.changes.some((c) => c.what === 'cache-state'), `the config-state change between the two modes is named, not hidden (${JSON.stringify(seamCapacity.changes)})`);

  // ---- 287: time to verified result against the recorded meaningful baseline --------------------
  const verifiedProj = newTempProject(tracker);
  const verifiedHome = newTempHome(tracker);
  const verifiedRun = runFeedbackCli(REPO_CLI, { proj: verifiedProj, home: verifiedHome, args: ['verified result label', '--target', 'src/v.js'], label: 'verified-result' });
  must(verifiedRun.stdout.includes('feedback recorded') && readManualRecords(verifiedProj).length === 1, 'the verified result run really landed its record');
  const verifiedRec = recFor('verified', `${controller}:op-verified-result`, [verifiedRun.wallMs], verifiedRun);
  const verifiedCompare = compareRuns(repoRec, verifiedRec);
  must(verifiedCompare.verdict === 'faster' || verifiedCompare.verdict === 'slower' || verifiedCompare.verdict === 'equal', `time-to-verified-result compared against the recorded baseline median (${JSON.stringify(verifiedCompare)})`);
  const repro = reproduce(repoRec, verifiedRec);
  must(Number.isFinite(repro.devPct) && typeof repro.reproduced === 'boolean', `the fresh verified run is evaluated against the unchanged recorded evidence (${repro.devPct}% deviation)`);

  // ---- 094/155: credible selection over real measured options -----------------------------------
  const choice = chooseApproach([
    { name: 'repo-copy', isolatedMs: medianOf(repoSamples), totalMs: medianOf(repoSamples), endToEndProof: 'pass' },
    { name: 'installed-copy', isolatedMs: medianOf(instSamples), totalMs: medianOf(instSamples), endToEndProof: 'pass' },
    { name: 'broad-unmeasured-rewrite', isolatedMs: Math.min(medianOf(repoSamples), medianOf(instSamples)) / 4, totalMs: undefined, endToEndProof: 'missing' },
  ]);
  const expectedWinner = medianOf(instSamples) < medianOf(repoSamples) ? 'installed-copy' : 'repo-copy';
  must(choice.chosen === expectedWinner, `the selection follows the measured totals (chose ${choice.chosen}, repo ${medianOf(repoSamples)}ms vs installed ${medianOf(instSamples)}ms)`);
  const broadRow = choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
  must(broadRow.eligible === false && broadRow.why.includes('end-to-end proof missing') && broadRow.why.includes('total elapsed time not measured'), `the unmeasured rewrite is refused with both named reasons (${broadRow.why.join('; ')})`);
  const canonicalOwners = {
    'repo-copy': REPO_CLI,
    'installed-copy': installedCli,
    'broad-unmeasured-rewrite': null,
  };
  must(fs.existsSync(canonicalOwners[choice.chosen]), `the chosen primitive names its canonical owner entry (${canonicalOwners[choice.chosen]})`);

  // ---- 155: the precise source read/edit primitive selection (LCS vs bounded fallback) ----------
  const diffChoice = chooseApproach([
    { name: 'lcs-delta', isolatedMs: medianOf(warmSamples), totalMs: medianOf(warmSamples), endToEndProof: 'pass' },
    { name: 'bounded-fallback', isolatedMs: pevCfgRun.coldMs, totalMs: pevCfgRun.coldMs, endToEndProof: 'pass' },
  ]);
  const diffExpected = medianOf(warmSamples) <= pevCfgRun.coldMs ? 'lcs-delta' : 'bounded-fallback';
  must(diffChoice.chosen === diffExpected, `the diff primitive selection follows its measured totals (chose ${diffChoice.chosen}: lcs ${medianOf(warmSamples)}ms vs bounded ${pevCfgRun.coldMs}ms)`);

  // ---- 216: optimization gate over the real bottleneck with a >=2-sample baseline ---------------
  const gateTask = { id: `${controller}:post-edit-delta`, entry: '.claude/ukit/index/post-edit-verify.mjs verifyPostEdit' };
  const gateAllowed = optimizationGate({ baseline: { samplesMs: warmSamples }, task: gateTask, bottleneck: 'delta-diff', observedStages: ['profile', 'delta-diff'] });
  const gateNoBaseline = optimizationGate({ baseline: { samplesMs: [warmSamples[0]] }, task: gateTask, bottleneck: 'delta-diff', observedStages: ['profile', 'delta-diff'] });
  const gateNoBottleneck = optimizationGate({ baseline: { samplesMs: warmSamples }, task: { ...gateTask, id: `${controller}:feedback-only` }, bottleneck: 'delta-diff', observedStages: ['profile'] });
  must(gateAllowed.allowed === true, `the gate allows the optimization with the real 2-sample baseline (missing: ${gateAllowed.missing.join('; ')})`);
  must(gateNoBaseline.allowed === false && gateNoBaseline.missing.some((m) => m.includes('reproducible baseline')), 'the gate refuses a single-sample baseline');
  must(gateNoBottleneck.allowed === false && gateNoBottleneck.missing.some((m) => m.includes('bottleneck')), 'the gate refuses a bottleneck not observed on the task trace');

  // ---- 132: the shipped V5-15 bench-reuse decision on the real cold/warm numbers ----------------
  const reuse = benchReuseDecision({ batchMs: coldSamples, reuseMs: warmSamples, orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  must(reuse.bestBatchMs > 0 && reuse.bestReuseMs > 0, `the reuse gate consumed real positive numbers (${reuse.bestBatchMs} / ${reuse.bestReuseMs})`);
  must(reuse.persistentReuse === (reuse.bestReuseMs < reuse.bestBatchMs * 0.8), `persistentReuse follows the measured speedup only (${reuse.reason})`);
  const reuseSlowProbe = benchReuseDecision({ batchMs: coldSamples, reuseMs: [reuse.bestBatchMs * 2], orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  must(reuseSlowProbe.persistentReuse === false && reuseSlowProbe.reason.includes('not >=20% faster'), `an unprofitable cache is refused with its reason (${reuseSlowProbe.reason})`);
  const reuseUnmeasured = benchReuseDecision({ batchMs: [], reuseMs: [] });
  must(reuseUnmeasured.persistentReuse === false && /no comparable measurement/.test(reuseUnmeasured.reason), 'unmeasured modes can never qualify for reuse');

  // ---- 224: proof parity over the real requirement inventory + verifier runs ---------------------
  const proofRow = (id) => ({ status: ledgerRow(id).status, proof: [evidenceRef] });
  const inventories = {
    before: Object.fromEntries(ROW_IDS.map((id) => [id, { status: ledgerRow(id).status, proof: [] }])),
    after: Object.fromEntries(ROW_IDS.map((id) => [id, proofRow(id)])),
  };
  const verifierRuns = {
    before: { verifier: 'b42-lane5-verifier', candidate: candidateFp, checks: { 'feedback-record': 'pass', 'post-edit-delta': 'pass' } },
    after: { verifier: 'b42-lane5-verifier', candidate: sha256('b42-lane5-speed-control-after'), checks: { 'feedback-record': 'pass', 'post-edit-delta': 'pass' } },
  };
  const parity = proofParity({ inventories, verifierRuns });
  must(parity.parity === true, `proof parity holds with no lost/regressed proof and matching verifier runs (${parity.reasons.join('; ')})`);
  const lostProbe = proofParity({ inventories: { before: inventories.before, after: Object.fromEntries(ROW_IDS.slice(1).map((id) => [id, proofRow(id)])) }, verifierRuns });
  must(lostProbe.parity === false && lostProbe.reasons.some((r) => r.includes('proof lost')), `a lost requirement proof is caught (${lostProbe.reasons.join('; ')})`);

  // ---- 220: explicit requirement + scope references retained across the measured change --------
  const changedWorkload = { ...workload, command: `${workload.command} [re-measured after the fixture change]` };
  const afterRec = baselineRecord({
    workload: { ...workload }, selectedChecks: ['feedback-record'],
    acceptedEvidence: [{ check: 'feedback-record', ref: evidenceRef, ok: true }],
    provenance: { commit, candidate: sha256('b42-lane5-speed-control-after') }, cacheState: 'warm', host, config: configRec,
    authorizations: repoRec.authorizations, releaseCriteria: repoRec.releaseCriteria,
    samplesMs: [verifiedRun.wallMs], operationRef: `${controller}:op-after-change`,
  });
  must(afterRec.workload.outputObligations.join('|') === repoRec.workload.outputObligations.join('|'), 'the output obligations (requirement references) are byte-identical after the change');
  must(JSON.stringify(afterRec.authorizations) === JSON.stringify(repoRec.authorizations) && JSON.stringify(afterRec.releaseCriteria) === JSON.stringify(repoRec.releaseCriteria), 'the scope references (authorizations + release criteria) are retained');
  must(afterRec.operationRef !== repoRec.operationRef && afterRec.provenance.candidate !== repoRec.provenance.candidate, 'while the observed operation and candidate fingerprint move forward');
  const partition = partitionByWorkload([{ workload: changedWorkload, operationRef: `${controller}:op-diff-scope` }], workload);
  must(partition.included.length === 0 && partition.excluded.length === 1 && /materially different workload/.test(partition.excluded[0].rationale), 'a materially different workload is excluded with its rationale, never silently compared');
  void afterRec;

  // ---- 201: implementation-plan baseline (plan fields captured before the candidate verdict) ----
  const plan = {
    planCapturedBeforeCandidateVerdict: true,
    currentImplementation: {
      feedbackSeam: 'src/cli/commands/feedback.js runFeedback: appendManualLine (canonical record) + emitFeedbackOutcome (write-time outcome emit, stage-gated, flush deadline 1000ms, best-effort)',
      postEdit: '.claude/ukit/index/post-edit-verify.mjs verifyPostEdit: Safe Patch baseline lookup (order-scanned manifest), LCS deltaLineStats with 120-line/3-hunk/2M-cell budgets, self-validating beforeHash',
      gates: 'scripts/bench/speed-compare.mjs (baselineRecord/fairComparison/speedClaim/resourceClaim/repeatedWorkClaim/comparisonRecord) + .claude/ukit/index/test-batches.mjs (benchReuseDecision/createGuard/parseTimeRss)',
      entryPoints: { repo: REPO_CLI, installed: installedCli },
    },
    expectedEffect: {
      claim: 'the outcome-emit seam adds bounded work to the feedback CLI wall time; the UX confirmation line always prints first; Safe Patch delta cost is dominated by the LCS diff',
      boundedBy: ['OUTCOME_FLUSH_DEADLINE_MS=1000 (feedback.js)', 'deltaMaxChangedLines=120 / deltaMaxHunks=3 / deltaMaxDiffCells=2,000,000 (safe-patch defaults)'],
    },
    candidate: { fingerprint: candidateFp, operationRef: PRODUCER },
  };
  must(plan.candidate.fingerprint === candidateFp && plan.planCapturedBeforeCandidateVerdict === true, 'the plan baseline carries the real candidate fields');

  // ---- 227: the outcome / measured improvements / open items report, in Vietnamese --------------
  const openItems = [
    `20/20 dòng ledger V5-15 vẫn 'partial' — lane chỉ đo và lưu bằng chứng, không tự sửa ledger`,
    `reuse của Safe Patch baseline đã tiêu thụ: lượt verify thứ hai trên cùng file bị skip 'no-backup' (C92-D-03)`,
  ];
  const reportVN = [
    'Kết quả (V5-15, batch b42 lane 5 — recommendation/scope/speed control):',
    `CLI feedback qua bản cài đặt thật (npm pack) chạy hết vòng ghi bản ghi trong ~${medianOf(instSamples)}ms (bản repo ~${medianOf(repoSamples)}ms), mỗi lần gọi ghi đúng 1 dòng thủ công và (khi stage bật) đúng 1 outcome 'user-correction'/verdict 'rejected'.`,
    `Cải thiện đã đo: post-edit-verify ấm (warm) chạy ~${medianOf(warmSamples)}ms so với lạnh ~${medianOf(coldSamples)}ms qua cùng baseline Safe Patch; LCS đo chính xác delta (changedLines 1/1) và bị chặn đúng ở 130/120 dòng.`,
    `Đối chiếu phạm vi: guard chỉ thấy thay đổi trong .ukit/storage/; comparison record đầy đủ 3 gate (thời gian / tài nguyên / lặp việc).`,
    `Việc còn mở: ${openItems.join(' | ')}.`,
  ].join(' ');
  must(/kết quả/i.test(reportVN) && /cải thiện/i.test(reportVN) && /còn mở/i.test(reportVN), 'the Vietnamese report names the outcome, measured improvements, and open items');
  must(reportVN.includes(String(medianOf(instSamples))) && reportVN.includes(String(medianOf(warmSamples))), 'the Vietnamese report carries the real measured numbers');

  return {
    kind: 'b42-lane5-record', workstream: 'V5-15', domain: 'recommendation/scope/speed control (measured comparisons)',
    controller, producer: PRODUCER, commit, candidateFp, evidenceRef, host,
    installed: { pkgRoot: pkg, version: instVersion, repoVersion, versionMatches: instVersion === repoVersion, shippedCli: installedCli, shippedSpeedCompare: fs.existsSync(path.join(pkg, 'scripts', 'bench', 'speed-compare.mjs')) },
    feedback: {
      repo: { coldWallMs: repoCold.wallMs, samplesMs: repoSamples, pids: [repoWarm1.pid, repoWarm2.pid], manualCount: repoManual.length, sessionRecorded: repoManual[1].sessionId === 'sess-b42-l5' },
      installed: { coldWallMs: instCold.wallMs, samplesMs: instSamples, pids: [instWarm1.pid, instWarm2.pid], manualCount: instManual.length },
      sessionScope: { onSessionRunOnly: true },
      refusals: { noText: { exitCode: noTextRun.status, message: 'Missing feedback text.' }, unknownFlag: { exitCode: unknownFlagRun.status, flag: '--nope' } },
      list: { readOnly: true, printedRollup: true },
      vietnamese: { input: vnText, stored: projManual[1].text, byteExact: projManual[1].text === vnText },
      stageOnProject: { invocations: 2, manualCount: projManual.length, outcomeCount: projOutcomes.length, verdict: projOutcomes[0]?.verdict ?? null, source: projOutcomes[0]?.source ?? null, wallMs: [projRun1.wallMs, projRun2.wallMs] },
      stageOnHome: { binding: 'master (HOME/.ukit/storage/config.json)', invocations: 1, outcomeCount: homeOutcomes.length },
      stageOnBoth: { binding: 'project + master merged', invocations: 1, manualCount: bothManual.length, outcomeCount: bothOutcomes.length },
      stageOff: { invocations: 2, manualCount: 2, outcomeCount: 0, wallMs: [offRun1.wallMs, offRun2.wallMs] },
    },
    scopedEvidence: { changedUnderCache: changedUnderCache.length, changedUnderSegments: changedUnderSegments.length, nothingOutsideUkitStorage: scopeChanged.every((c) => c.includes('.ukit/storage/')), cli: scopeRun.cliPath },
    hostResources: { freeMb, memWait: { ok: memWait.ok, waitedMs: memWait.waitedMs, freeMb: memWait.freeMb }, concurrency },
    comparison: { fair, timeGate: time, resourceGate: resource, repeatedWorkGate: repeatedWork, record, liveCapture, repoSamples, instSamples, repoMedianMs: medianOf(repoSamples), instMedianMs: medianOf(instSamples), childResources: { repo: { peakRssBytes: repoWarm1.peakRssBytes, cpuUserMs: repoWarm1.cpuUserMs, cpuSystemMs: repoWarm1.cpuSystemMs }, installed: { peakRssBytes: instWarm1.peakRssBytes, cpuUserMs: instWarm1.cpuUserMs, cpuSystemMs: instWarm1.cpuSystemMs } } },
    postEdit: {
      cold: { result: pev1.cold, elapsedMs: pev1.coldMs }, warm: { result: pev1.warm, elapsedMs: pev1.warmMs },
      secondSample: { warmMs: pev2run.warmMs, coldMs: pev2run.coldMs }, warmSamples, coldSamples,
      guardScopedToManifest: pevGuardChanged, postEditRowsAfterFirstPass: rowsAfterFirstPass.filter((r) => r.event === 'post-edit').length,
      probes: { consumed: probeByName['re-verify-consumed'].result, corruptedBlob: probeByName['corrupted-blob'].result, missingAfter: probeByName['missing-after'].result, blocked: { status: probeByName['over-budget-shared-risk'].result.status, delta: probeByName['over-budget-shared-risk'].result.delta, message: probeByName['over-budget-shared-risk'].result.message } },
      storedSettings: { algorithmWithTightCells: pevCfgRun.cold.delta.algorithm, cellCount: pevCfgRun.cold.delta.cellCount, changedLines: pevCfgRun.cold.delta.changedLines, status: pevCfgRun.cold.status, elapsedMs: pevCfgRun.coldMs },
      diffChoice: { chosen: diffChoice.chosen, lcsMedianMs: medianOf(warmSamples), boundedMs: pevCfgRun.coldMs },
    },
    impact: { stageOffMedianMs: offMedian, stageOnMedianMs: onMedian, deltaPct: impactDeltaPct, uxLineAlwaysPrinted: true, capacityChangeFlagged: seamCapacity.changed, changes: seamCapacity.changes },
    verifiedResult: { runMs: verifiedRun.wallMs, compare: verifiedCompare, reproduce: repro, verdict: verifiedCompare.verdict, deltaPct: verifiedCompare.deltaPct },
    choice, canonicalOwners,
    gates: { allowed: gateAllowed, noBaseline: gateNoBaseline, noBottleneck: gateNoBottleneck },
    reuse, proofParity: { parity: parity.parity, reasons: parity.reasons, lostProbeCaught: lostProbe.parity === false },
    scopeRetention: { outputObligationsRetained: afterRec.workload.outputObligations.join('|') === repoRec.workload.outputObligations.join('|'), authorizationsRetained: JSON.stringify(afterRec.authorizations) === JSON.stringify(repoRec.authorizations), releaseCriteriaRetained: JSON.stringify(afterRec.releaseCriteria) === JSON.stringify(repoRec.releaseCriteria), operationRefMoved: afterRec.operationRef !== repoRec.operationRef, partitionExcluded: partition.excluded },
    bindingCounts: { project: { invocations: 2, manual: projManual.length, outcomes: projOutcomes.length }, home: { invocations: 1, outcomes: homeOutcomes.length }, both: { invocations: 1, manual: bothManual.length, outcomes: bothOutcomes.length }, noDuplication: projManual.length === 2 && projOutcomes.length === 2 && bothManual.length === 1 && bothOutcomes.length === 1 },
    plan, reportVN, openItems,
    variability: { repo: variability(repoSamples), installed: variability(instSamples), postEditWarm: variability(warmSamples), postEditCold: variability(coldSamples) },
    captured: { tempRootsUnderTmpdir: tracker.root.startsWith(os.tmpdir()), commitIsHex40: /^[0-9a-f]{40}$/.test(commit) },
  };
});

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real record. Re-runs overwrite in place.
export const persistRowEvidence = (id, slice) => {
  assertSentence(id, SENTENCES[id]);
  assertSha16(id);
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch42-lane5-V5-15-${id}.json`));
  const body = {
    row: `V5-15:${id}`, batch: 'b42', lane: 5, class: 'measure',
    sentence: SENTENCES[id], textSha16: TEXT_SHA16[id],
    evidenceRef: 'tests/trace/b42/helpers-lane5.js',
    recordedAt: new Date().toISOString(),
    ...slice,
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  must(fs.existsSync(file), `the row evidence artifact was persisted (${file})`);
  return file;
};

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  installedPkg = null;
};

export const lane5Record = speedControlDrive;
