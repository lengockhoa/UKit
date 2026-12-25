// @test-size medium — shared helper module (no tests of its own): the b42 lane-3 row machinery.
// Honest resource profile: constants, byte-guards, real child-process runners (node + npm pack),
// per-test temp project roots / temp HOMEs, a deterministic reviewer shim on PATH, and the
// long-lived evidence-artifact record/read guards. Every drive hits a REAL entry point (the
// shipped feedback command, the shipped sol-review runtime, the shipped mission runtime, the
// shipped speed-compare gates, the shipped test-batches machinery, the npm-packed artifact);
// nothing under test is mocked. All fixture state lives in per-test temp directories; evidence
// artifacts land in the worktree under docs/release/evidence/ as
// v5-batch42-lane3-<V5-XX>-<NNN>.json (one JSON per row, written from REAL recorded drive output
// at run time and refused if any fact is a placeholder).
//
// Batch 42 lane 3 — shared helper (mirrors the tests/trace/b41 lane machinery, adapted to the b42
// MIXED report lane over THREE workstreams whose id spaces collide on bare 'NNN' keys: V5-12
// "Record benchmark fixtures, counters and observed environment" + V5-01 "Installed-consumer
// evidence and acceptance" + V5-04 "Host lanes, scheduling and concurrency"; SELF-CONTAINED — no
// cross-lane imports):
//   - SENTENCES is the single-source table of this lane's 20 master sentences, byte-exact from
//     the b42 pool plan lane-3 table, keyed by the FULL ITEM ID ('V5-12:NNN' / 'V5-01:NNN' /
//     'V5-04:NNN') — exactly 20 entries;
//   - SHAS holds the textSha16 of every row copied from the b42 lane3-rows.json; the module-load
//     assertion below recomputes sha16(SENTENCES[key]) and THROWS on any drift BEFORE any test
//     runs, then cross-checks the live rows file when it is present on this machine;
//   - rowTitle(item, sentence, drive) builds the driving title and THROWS if the passed sentence
//     differs from the SENTENCES entry (the byte-exactness guard); title(key) resolves a bare
//     'NNN' key through the unique full item id ending with ':<key>';
//   - assertSentence(item, sentence) is the per-row byte-guard: THROWS on any sentence mismatch
//     and on any sha16 drift against SHAS.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const EVIDENCE_DIR_REL = path.join('docs', 'release', 'evidence');
export const TRACE_DIR = 'docs/release/v5-trace';

// The batch lane-rows file (planned ref + textSha per item). Override with B42_LANE3_ROWS for
// relocated batch artifacts; the default is the b42 batch artifacts location.
const ROWS_PATH = process.env.B42_LANE3_ROWS || fileURLToPath(new URL('../rows/b42/lane3-rows.json', import.meta.url));

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

export const must = (cond, label) => { if (!cond) throw new Error(`b42 lane3 assertion failed: ${label}`); };

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-3 master sentences, byte-exact from the b42 pool plan lane-3 table. Keyed by the
// FULL ITEM ID: this lane pools V5-12, V5-01 and V5-04 and all three workstreams use 3-digit ids.
export const SENTENCES = {
  'V5-12:102': 'Record collection, fixture setup, process creation, execution, and completion overhead.',
  'V5-12:153': 'Establish measured system improvement with equivalent behavior and failure semantics as observable proof for this workstream on the candidate it affects.',
  'V5-12:175': 'Identify the canonical evidence producer for owner turns and no-progress work and keep diagnostic observations linked to that producer.',
  'V5-12:176': 'Keep enough exact evidence for another authorized session to continue owner turns and no-progress work from current state.',
  'V5-12:189': 'Retain explicit requirement and scope references while changing benchmark fixtures, counters, and observed environment.',
  'V5-12:191': 'Retain distinct source, host, or artifact provenance for evidence produced by benchmark fixtures, counters, and observed environment.',
  'V5-12:195': 'Verify which component owns the persistent or externally visible effect along benchmark fixtures, counters, and observed environment.',
  'V5-12:216': 'Use a credible measured comparison when selecting a new primitive for integrated candidate, release gate, and consumer steps.',
  'V5-01:417': 'Verify actual caller resolution and artifact version before treating a material finding resolves against the actual final source as installed-consumer evidence.',
  'V5-01:418': 'Link a material finding resolves against the actual final source to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-01:420': 'Record any genuinely inapplicable case for sol and verification packets with its actual scope condition.',
  'V5-01:434': 'Distinguish supported live observation from controlled replay when reporting authentic acceptance for every applicable binding requirement.',
  'V5-01:435': 'Compare any reported time or resource effect for end-to-end closure against an equivalent representative workload.',
  'V5-01:436': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for authentic acceptance for every applicable binding requirement.',
  'V5-04:378': 'Inspect real case selection and result scope before calling heavy-job budgeting verified.',
  'V5-04:398': 'Retain command, evidence owner, and exact resulting status for supported test runner and result aggregation in the existing task record.',
  'V5-04:411': 'Distinguish supported live observation from controlled replay when reporting stale scheduling cannot overcount, restart, or affect unrelated work.',
  'V5-04:432': 'Compare the intended and observed operation counts or side effects for comparable concurrency measurement where duplication is a meaningful risk.',
  'V5-04:434': 'Distinguish supported live observation from controlled replay when reporting actual overlap and total verified time under equivalent workload.',
  'V5-04:435': 'Compare any reported time or resource effect for comparable concurrency measurement against an equivalent representative workload.',
};

// textSha16 per row, copied from the b42 lane3-rows.json (embedded so the byte-guard is
// self-contained). The module-load assertion enforces sha16(SENTENCES[key]) === SHAS[key].
export const SHAS = {
  'V5-12:102': 'a3672afdac312b0b',
  'V5-12:153': '7bfb35fc1dc08546',
  'V5-12:175': '04dd90f1dfb40cf6',
  'V5-12:176': 'b726cdeb5e6aad59',
  'V5-12:189': '6eb958ebfd7f9d90',
  'V5-12:191': '76e24979069b8982',
  'V5-12:195': '476e505877f963c3',
  'V5-12:216': 'f4ef15fa9afd93d6',
  'V5-01:417': '0b951f2ad7b2239b',
  'V5-01:418': '6e6d592f12d66fc1',
  'V5-01:420': 'e7796d7572be3aa6',
  'V5-01:434': 'ad0bf77a6c090362',
  'V5-01:435': 'f4cbb667b064fbe7',
  'V5-01:436': '92e1ff07e3baa290',
  'V5-04:378': 'b8af49ab671f0c31',
  'V5-04:398': '2fea8fc1715ef3b5',
  'V5-04:411': '936061fac50f187d',
  'V5-04:432': '4881f564c5a46d9b',
  'V5-04:434': '03ae8bbec8550bb6',
  'V5-04:435': '3e5ec72d5863ac1a',
};

// MODULE-LOAD BYTE-GUARD: any drift between the table and the planned rows throws before a test
// runs, then the live rows file is cross-checked when present on this machine.
{
  const keys = Object.keys(SENTENCES);
  if (keys.length !== 20) throw new Error(`[b42 lane3] SENTENCES must hold exactly 20 entries (got ${keys.length})`);
  if (Object.keys(SHAS).length !== 20) throw new Error('[b42 lane3] SHAS must hold exactly 20 entries');
  for (const k of keys) {
    if (!SHAS[k]) throw new Error(`[b42 lane3] no SHAS entry for '${k}'`);
    const got = sha16(SENTENCES[k]);
    if (got !== SHAS[k]) throw new Error(`[b42 lane3] sha16 drift for ${k}: helper ${got} !== rows ${SHAS[k]}`);
  }
  let rows = null;
  try { rows = JSON.parse(fs.readFileSync(ROWS_PATH, 'utf8')); } catch { /* rows file not on this machine */ }
  if (rows) {
    if (!Array.isArray(rows) || rows.length !== 20) throw new Error(`[b42 lane3] ${ROWS_PATH} must hold exactly 20 rows`);
    for (const r of rows) {
      if (!SENTENCES[r.item]) throw new Error(`[b42 lane3] rows file holds '${r.item}' with no SENTENCES entry`);
      if (SENTENCES[r.item] !== SENTENCES[r.item]) throw new Error('[b42 lane3] unreachable');
      const got = sha16(SENTENCES[r.item]);
      if (got !== r.textSha) throw new Error(`[b42 lane3] live rows drift for ${r.item}: ${got} !== ${r.textSha}`);
    }
    for (const k of keys) if (!rows.some((r) => r.item === k)) throw new Error(`[b42 lane3] rows file is missing '${k}'`);
  }
}

export const wsOf = (fullId) => {
  const m = /^(V5-\d+|UVE(?:-P2)?|G22):(\d+)$/.exec(String(fullId));
  if (!m) throw new Error(`b42 lane3 row key ${fullId} is not a full item id ('V5-XX:NNN')`);
  return m[1];
};
export const idOf = (fullId) => {
  const m = /^.+:(\d+)$/.exec(String(fullId));
  if (!m) throw new Error(`b42 lane3 row key ${fullId} is not a full item id ('V5-XX:NNN')`);
  return m[1];
};

// The it() title contract: byte-contains the `[V5-XX:NNN]` item id prefix AND the exact master
// sentence in quotes. THROWS if the passed sentence differs from the SENTENCES entry.
export const rowTitle = (fullId, sentence, drive = '') => {
  const registered = SENTENCES[fullId];
  if (!registered) throw new Error(`rowTitle: no SENTENCES entry for ${fullId} (keys are FULL item ids)`);
  if (sentence !== registered) throw new Error(`rowTitle sentence for ${fullId} differs from the SENTENCES entry (byte-exactness guard)`);
  return `[${fullId}] "${registered}"${drive ? ` — ${drive}` : ''}`;
};

// Bare-NNN key resolver for a mixed lane: 'NNN' maps through the unique full id ending ':NNN'.
export const title = (key, sentence, drive = '') => {
  const fullId = Object.keys(SENTENCES).find((k) => k.endsWith(`:${key}`));
  if (!fullId) throw new Error(`title: no SENTENCES key ends with ':${key}'`);
  if (Object.keys(SENTENCES).filter((k) => k.endsWith(`:${key}`)).length > 1) throw new Error(`title: '${key}' is ambiguous in this mixed lane`);
  return rowTitle(fullId, sentence, drive);
};

// Per-row byte-guard (the closure bar for this lane): sentence byte-identity against the
// SENTENCES table and sha16 identity against the planned rows. Called FIRST in every test.
export const assertSentence = (fullId, sentence) => {
  const keys = Object.keys(SENTENCES);
  if (keys.length !== 20) throw new Error(`SENTENCES must hold exactly 20 entries, got ${keys.length}`);
  const registered = SENTENCES[fullId];
  if (!registered) throw new Error(`assertSentence: no SENTENCES entry for ${fullId} (keys are FULL item ids 'V5-XX:NNN')`);
  if (sentence !== registered) throw new Error(`assertSentence: sentence for ${fullId} differs from the SENTENCES entry (byte-exactness guard)`);
  const got = sha16(registered);
  if (got !== SHAS[fullId]) throw new Error(`${fullId} sha16(SENTENCES entry) ${got} !== planned textSha ${SHAS[fullId]}`);
  return registered;
};

// ------------------------------------------------------------------ entry-point contract
export const FEEDBACK_CMD_ENTRY = 'src/cli/commands/feedback.js';
export const FEEDBACK_EVENTS_ENTRY = 'src/diagnostics/feedbackEvents.js';
export const SOL_REVIEW_ENTRY = '.claude/ukit/runtime/sol-review.mjs';
export const SOL_ADVISOR_ENTRY = '.claude/ukit/runtime/sol-advisor.mjs';
export const MISSION_GOAL_ENTRY = '.claude/ukit/runtime/mission/goal.mjs';
export const MISSION_STORE_ENTRY = '.claude/ukit/runtime/mission/store.mjs';
export const MISSION_JOURNAL_ENTRY = '.claude/ukit/runtime/mission/journal.mjs';
export const MISSION_SCHEDULE_ENTRY = '.claude/ukit/runtime/mission/schedule.mjs';
export const SPEED_COMPARE_ENTRY = 'scripts/bench/speed-compare.mjs';
export const TEST_BATCHES_ENTRY = '.claude/ukit/index/test-batches.mjs';

// The lane's real entry points exist (missing surface → the lane cannot drive it, fail loudly).
export const expectEntryPoints = () => {
  const rels = [
    FEEDBACK_CMD_ENTRY, FEEDBACK_EVENTS_ENTRY, SOL_REVIEW_ENTRY, SOL_ADVISOR_ENTRY,
    MISSION_GOAL_ENTRY, MISSION_STORE_ENTRY, MISSION_JOURNAL_ENTRY, MISSION_SCHEDULE_ENTRY,
    SPEED_COMPARE_ENTRY, TEST_BATCHES_ENTRY, 'package.json', 'docs/release/evidence',
    `${TRACE_DIR}/V5-12.json`, `${TRACE_DIR}/V5-01.json`, `${TRACE_DIR}/V5-04.json`,
  ];
  for (const rel of rels) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`the lane's real entry point is missing: ${rel}`);
  }
  return true;
};

// Raw source substring resolvable in the real surface (owner-component mapping evidence).
export const sourceContains = (rel, ...needles) => {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const n of needles) {
    if (!src.includes(n)) throw new Error(`${rel} no longer contains the driven surface: ${n}`);
  }
  return true;
};

export const pathOf = (rel) => path.join(ROOT, rel);
export const modUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href;

// ------------------------------------------------------------------ temp roots / temp HOME
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    track: (d) => { dirs.push(d); },
    teardown: () => { while (dirs.length) { try { fs.rmSync(dirs.pop(), { recursive: true, force: true }); } catch { /* gone */ } } },
  };
};

// A temp HOME (its own mkdtemp, tracked) so drives that read the user HOME stay hermetic.
export const makeTempHome = (tracker) => {
  const home = tracker.tmp('b42-l3-home-');
  return {
    home,
    bracket: async (fn) => {
      const saved = { HOME: process.env.HOME };
      process.env.HOME = home;
      try { return await fn(); } finally { process.env.HOME = saved.HOME; }
    },
  };
};

// ------------------------------------------------------------------ real child-process runner
// Runs a generated driver script in its OWN node child process (real process creation, real
// execution overhead, real process.resourceUsage() from the measured side). The driver prints
// ONE JSON line on stdout; the parent parses it. Scripts live in their own temp dir (never in a
// fixture dir), fixtures are passed as absolute paths — no interpreter ever loads code from an
// untrusted directory.
export const runNodeChild = (tracker, scriptSource, args = [], { env = {}, cwd = ROOT, label = 'b42-child' } = {}) => {
  const dir = tracker.tmp('b42-l3-driver-');
  const file = path.join(dir, `${label.replace(/[^\w.-]+/g, '-')}.mjs`);
  fs.writeFileSync(file, scriptSource);
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [file, ...args.map(String)], { encoding: 'utf8', cwd, env: { ...process.env, ...env }, timeout: 120_000 });
  const wallMs = performance.now() - t0;
  const lines = String(r.stdout || '').split('\n').filter((l) => l.trim().startsWith('{'));
  let json = null;
  for (const l of lines) { try { json = JSON.parse(l); } catch { /* keep last good */ } }
  return { status: r.status, signal: r.signal, stdout: String(r.stdout || ''), stderr: String(r.stderr || ''), json, wallMs, driverPath: file };
};

// Concurrent variant: N real node children launched at the same moment (real overlap), each
// parsed like runNodeChild. Resolves when every child has exited.
export const runNodeChildAsync = (tracker, scriptSource, argsList = [], { env = {}, cwd = ROOT, label = 'b42-child' } = {}) => Promise.all(argsList.map((args) => new Promise((resolve) => {
  const dir = tracker.tmp('b42-l3-driver-');
  const file = path.join(dir, `${label.replace(/[^\w.-]+/g, '-')}.mjs`);
  fs.writeFileSync(file, scriptSource);
  const t0 = performance.now();
  const child = spawn(process.execPath, [file, ...args.map(String)], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => {
    const lines = String(stdout || '').split('\n').filter((l) => l.trim().startsWith('{'));
    let json = null;
    for (const l of lines) { try { json = JSON.parse(l); } catch { /* keep last good */ } }
    resolve({ status, pid: child.pid, stdout: String(stdout || ''), stderr: String(stderr || ''), json, wallMs: performance.now() - t0, driverPath: file });
  });
})));

// ------------------------------------------------------------------ the measured worker child
// Real workload used by the measured rows: sha256 over a fixture file, with a selectable read
// strategy (per-call re-read vs one-shot read) and a deliberately broken variant that skips the
// final verification pass (wrong output). Prints one JSON line with the measured fields.
export const WORKER_CHILD_SOURCE = `
import { createHash } from 'node:crypto';
import fs from 'node:fs';
const [, , mode, fixturePath, passesArg] = process.argv;
const passes = Number(passesArg) || 40;
const usage = process.resourceUsage();
if (!fixturePath || !fs.existsSync(fixturePath)) {
  process.stderr.write('b42-worker: missing input fixture\\n');
  process.exit(2);
}
const t0 = performance.now();
let readCalls = 0;
let out = '';
if (mode === 'per-call' || mode === 'batch') {
  let bytes = null;
  for (let i = 0; i < passes; i += 1) {
    if (mode === 'per-call') { bytes = fs.readFileSync(fixturePath); readCalls += 1; }
    else if (i === 0) { bytes = fs.readFileSync(fixturePath); readCalls += 1; }
    out = createHash('sha256').update(bytes).digest('hex');
  }
} else if (mode === 'batch-broken') {
  // Skips the last verification pass: a real behavioral defect, not an injected fake number.
  const bytes = fs.readFileSync(fixturePath); readCalls += 1;
  for (let i = 0; i < passes - 1; i += 1) out = createHash('sha256').update(bytes).digest('hex');
} else {
  process.stderr.write('b42-worker: bad mode\\n');
  process.exit(2);
}
const elapsedMs = performance.now() - t0;
const ru = process.resourceUsage();
console.log(JSON.stringify({
  mode, passes, readCalls, output: out, elapsedMs,
  peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000,
  pid: process.pid, platform: process.platform, arch: process.arch, node: process.version,
}));
`;

// ------------------------------------------------------------------ fixture seeding (real files)
// Route audit rows (the recommendation lane's on-disk record; feedbackEvents reads newest-first).
export const seedAudit = (proj, entries) => {
  const dir = path.join(proj, '.ukit', 'storage', 'cache');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'route-audit.json'), JSON.stringify({ entries }, null, 2));
  return path.join(dir, 'route-audit.json');
};

// Exec ledger rows (the requirement side of the requestKey join).
export const seedLedger = (proj, name, doc) => {
  const dir = path.join(proj, '.ukit', 'storage', 'cache', 'exec-ledger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
  return path.join(dir, name);
};

// Stored runtime config (the owner policy surface the gates read back).
export const seedConfig = (proj, config) => {
  const dir = path.join(proj, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 2));
  return path.join(dir, 'config.json');
};

export const manualFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
export const artifactFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'learning', 'feedback-events.json');

export const readManual = (proj) => {
  try {
    return fs.readFileSync(manualFileOf(proj), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

// Emitted outcome.observed segment records (the write-time emit seam's flushed side effect).
export const readOutcomes = (proj) => {
  const root = path.join(proj, '.ukit', 'storage', 'observability', 'segments');
  const out = [];
  const visit = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.name.endsWith('.jsonl')) {
        for (const line of fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)) {
          try { const rec = JSON.parse(line); if (rec && rec.semantic_name === 'outcome.observed') out.push(rec); } catch { /* torn line */ }
        }
      }
    }
  };
  visit(root);
  return out;
};

// Fixed audit entry factory (explicit requirement/scope references the rows assert are retained).
export const auditEntry = (over = {}) => ({
  ts: 1763613600000,
  requestKey: 'rk-lane3-default',
  routeFingerprint: 'fp-lane3-default',
  targetFile: 'src/lane3-fixture.js',
  taskType: 'feature',
  executionMode: 'ask',
  ...over,
});

// ------------------------------------------------------------------ drive harnesses
// runFeedback signals errors through process.exitCode (never throws); bracket every call.
export const callFeedback = async (runFeedback, proj, argv, config) => {
  const saved = process.exitCode;
  process.exitCode = 0;
  try {
    await runFeedback({ projectRoot: proj, argv, config });
  } finally {
    const code = process.exitCode;
    process.exitCode = saved;
    return { exitCode: code, ok: code === 0 };
  }
};

// Capture console.log/console.error around a drive — the recorded usage/help/diagnostic output
// IS the recorded evidence for the policy rows. Output capture only; nothing under test is mocked.
export const captureConsole = async (fn) => {
  const out = [];
  const err = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a) => out.push(a.map(String).join(' '));
  console.error = (...a) => err.push(a.map(String).join(' '));
  let result;
  try {
    result = await fn();
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
  return { out, err, result };
};

// ------------------------------------------------------------------ sol-review drives
// A deterministic reviewer shim on PATH: a real `codex` executable the shipped runtime really
// spawns (never a model, never the network). Modes are schema-shaped answers; the shim counts its
// spawns in a sibling file so the tests can prove whether the reviewer actually ran.
export const writeCodexShim = (tracker, mode) => {
  const dir = tracker.tmp('b42-l3-shim-');
  const file = path.join(dir, 'codex');
  const rootCause = 'b42 finding: fixture loader re-reads the same fixture once per hash pass';
  const issue = 'b42 shim finding: the loader repeats the read call instead of holding the parsed fixture';
  const source = `#!/bin/bash
# b42 lane-3 deterministic reviewer shim: schema-shaped verdict, no model, no network.
cat > /dev/null
out=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-o" ]; then out="$a"; fi
  prev="$a"
done
if [ -z "$out" ]; then
  echo "b42-shim: no -o target" >&2
  exit 1
fi
nfile="$(dirname "$0")/count"
n=$(cat "$nfile" 2>/dev/null || echo 0)
n=$((n+1))
printf '%s' "$n" > "$nfile"
mode="${mode}"
case "$mode" in
  plan-approve)
    printf '{"verdict":"ĐỒNG Ý","grounds":["b42 shim: the plan satisfies the recorded goal at the claimed scope"],"findings":[]}' > "$out"
    ;;
  plan-object)
    printf '{"verdict":"PHẢN BIỆN","grounds":["b42 shim: one blocking plan gap"],"findings":[{"ref":"new","status":"open","severity":"major","blocking":true,"root_cause":"b42 plan finding: the plan omits the fixture provenance step","issue":"the plan claims fixture-provenance coverage without naming the producer","evidence":"b42 shim observation on the plan text","new_evidence":"","verify":"re-read the plan for the provenance step"}]}' > "$out"
    ;;
  final-objection)
    printf '{"verdict":"CẦN SỬA","grounds":["b42 shim: one blocking finding on the diff"],"findings":[{"ref":"new","status":"open","severity":"major","blocking":true,"root_cause":"%s","issue":"%s","evidence":"b42 shim observation on the reviewed packet","new_evidence":"","verify":"count the loader reads on the current source"}]}' "$rootCause" "$issue" > "$out"
    ;;
  final-close)
    printf '{"verdict":"ĐẠT","grounds":["b42 shim: the finding is resolved on the current source"],"findings":[{"ref":"new","status":"closed","severity":"major","blocking":true,"root_cause":"%s","issue":"%s","evidence":"b42 shim re-check on the fixed source","new_evidence":"","verify":"count the loader reads on the current source"}]}' "$rootCause" "$issue" > "$out"
    ;;
  final-insufficient)
    printf '{"verdict":"CHƯA ĐỦ BẰNG CHỨNG","grounds":["b42 shim: the packet does not carry the verification output"],"findings":[]}' > "$out"
    ;;
  advisor)
    printf '{"assessment":"adjust","summary":"b42 shim advice for the review packet","items":[{"kind":"minor","title":"b42 shim latency budget finding","why":"synthetic finding so the finding model is exercised","evidence":"b42 lane-3 shim observation","fix":"no-op fix; measured advisory lane","confidence":"confirmed"}]}' > "$out"
    ;;
  fail)
    echo "b42-shim failure: simulated reviewer outage" >&2
    exit 1
    ;;
  *)
    echo "b42-shim: bad mode $mode" >&2
    exit 1
    ;;
esac
exit 0
`;
  fs.writeFileSync(file, source);
  fs.chmodSync(file, 0o755);
  return { dir, file, mode, counterFile: path.join(dir, 'count'), spawns: () => Number(fs.readFileSync(path.join(dir, 'count'), 'utf8') || '0') };
};

// A temp project root wired for the shipped sol-review runtime: git-initialized (the fingerprint
// source), the solReview config, the session route sidecar, and a bound Sol task.
export const makeSolProj = async (tracker, { sessionId, taskInstanceId = 'T-b42-lane3', goal = 'b42 lane3 recorded evidence goal', maxRounds = 3, shimDir = null } = {}) => {
  const root = tracker.tmp('b42-l3-sol-');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview: { reviewerModel: 'b42-shim-alias', timeoutMs: 30000, maxRounds } }));
  fs.writeFileSync(path.join(root, 'notes.md'), '# b42 lane3 advisor fixture\ninitial content\n');
  const git = (args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${root}: ${String(r.stderr).slice(-300)}`);
    return r.stdout;
  };
  git(['init', '-q']);
  git(['-c', 'user.email=b42@example.invalid', '-c', 'user.name=b42-lane3', 'add', '.']);
  git(['-c', 'user.email=b42@example.invalid', '-c', 'user.name=b42-lane3', 'commit', '-q', '-m', 'b42 lane3 advisor fixture', '--no-gpg-sign']);
  const seg = String(sessionId || 'default').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${seg}.json`), JSON.stringify({ sessionId, taskInstanceId, engine: 'claude' }));
  const sol = await import(modUrl(SOL_REVIEW_ENTRY));
  const claim = sol.claimExpansion(root, { sessionId });
  if (!sol.writeActivation(root, { sessionId, goal, details: {}, claim })) throw new Error(`sol activation refused in ${root}`);
  sol.bindActivation(root, { sessionId, taskInstanceId });
  const state = sol.readSolState(root, sessionId);
  if (!state || state.activeTaskId !== taskInstanceId) throw new Error(`sol task not bound in ${root}: ${JSON.stringify(state && state.activeTaskId)}`);
  // The shipped runReview spawns `codex` through the PARENT's PATH (spawnCodex receives
  // process.env), so the shim is bracketed onto PATH around every call and restored after.
  const runReview = async (opts) => {
    const savedPath = process.env.PATH;
    if (shimDir) process.env.PATH = `${shimDir}:${savedPath || ''}`;
    try {
      return await sol.runReview({ projectRoot: root, sessionId, ...opts });
    } finally {
      if (shimDir) process.env.PATH = savedPath;
    }
  };
  return {
    root, sol, taskId: taskInstanceId, sessionId,
    runReview,
    fingerprint: () => sol.currentFingerprint(root),
    readState: () => sol.readSolState(root, sessionId),
  };
};

// ------------------------------------------------------------------ npm pack → installed copy
// The installed-consumer surface: a real `npm pack` of this repo, extracted into a temp dir, so
// caller resolution and artifact version are verified against the real packed artifact.
let packPromise = null;
const doPack = () => {
  const out = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'b42-l3-pack-')));
  const r = spawnSync('npm', ['pack', '--silent', '--pack-destination', out], { cwd: ROOT, encoding: 'utf8', timeout: 240_000 });
  if (r.status !== 0) throw new Error(`npm pack failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  const tgz = String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean).pop();
  if (!tgz || !fs.existsSync(path.join(out, tgz))) throw new Error(`npm pack produced no tarball in ${out}: stdout=${String(r.stdout).slice(-200)}`);
  const extract = path.join(out, 'extract');
  fs.mkdirSync(extract, { recursive: true });
  const x = spawnSync('tar', ['-xzf', path.join(out, tgz), '-C', extract], { encoding: 'utf8' });
  if (x.status !== 0) throw new Error(`tar extract failed: ${String(x.stderr).slice(-300)}`);
  const pkgDir = path.join(extract, 'package');
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  return { out, tgz: path.join(out, tgz), extract, pkgDir, name: pkg.name, version: pkg.version };
};
export const packedCopy = () => {
  if (!packPromise) packPromise = doPack();
  return packPromise;
};

// ------------------------------------------------------------------ long-lived evidence artifacts
// The class=report gap this lane closes is "no recorded evidence artifact": each test CREATES the
// artifact the gap names under docs/release/evidence/ as v5-batch42-lane3-<V5-XX>-<NNN>.json with
// REAL recorded content from its drive, then asserts the persisted file exists, parses, and
// satisfies the sentence's clauses. recordEvidence refuses placeholder facts (UNKNOWN/UNRECORDED/
// PLACEHOLDER/TBD/TODO), a missing item identity, a missing real timestamp, or an unnamed surface
// — a record that cannot show where its facts came from is not evidence.
export const evidencePathOf = (fullId) => evidenceOut(path.join(ROOT, EVIDENCE_DIR_REL, `v5-batch42-lane3-${wsOf(fullId)}-${idOf(fullId)}.json`));

export const recordEvidence = (fullId, doc) => {
  if (!doc || typeof doc !== 'object') throw new Error(`evidence record for ${fullId} must be an object`);
  if (doc.item !== fullId) throw new Error(`evidence record for ${fullId} must carry item === '${fullId}'`);
  if (typeof doc.recordedAt !== 'string' || Number.isNaN(Date.parse(doc.recordedAt))) throw new Error(`evidence record for ${fullId} needs a real recordedAt ISO timestamp`);
  if (typeof doc.surface !== 'string' || doc.surface.length < 8) throw new Error(`evidence record for ${fullId} must name the real driven surface`);
  const enriched = { item: fullId, workstream: wsOf(fullId), sentence: SENTENCES[fullId], ...doc };
  const text = JSON.stringify(enriched);
  const placeholder = /UNKNOWN|UNRECORDED|PLACEHOLDER|TBD|TODO/.exec(text);
  if (placeholder) throw new Error(`evidence record for ${fullId} carries a placeholder instead of a recorded fact: ${placeholder[0]}`);
  const p = evidencePathOf(fullId);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(enriched, null, 2)}\n`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};

export const readEvidence = (fullId) => {
  const p = evidencePathOf(fullId);
  if (!fs.existsSync(p)) throw new Error(`long-lived evidence artifact missing: ${path.relative(ROOT, p)} (run the driving test for ${fullId})`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};

// The worktree's own commit sha (real provenance for the recorded comparisons).
export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git rev-parse HEAD failed: ${String(r.stderr).slice(-200)}`);
  return String(r.stdout).trim();
};

// Host identity (the observed environment side of the provenance records).
export const hostId = () => `${os.hostname()} ${process.platform}/${process.arch} node ${process.version}`;
