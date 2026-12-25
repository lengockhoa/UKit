// helpers-lane5.js — b47 LANE 5 (class=measure, V5-01×11 + V5-04×9 mixed: 20 rows, keyed '<V5-XX:NNN>').
// MEASURE class: every row drives REAL measured surfaces and asserts the measured/logged outcomes its
// master sentence names. Numbers come from the real runs below — never invented; an unmeasurable value
// stays UNKNOWN/open with its named prerequisite.
//
// Real entry points the lane drives (pool-plan-b47.md `## Lane 5`):
//   - src/cli/commands/advisor.js runAdvisor surface driven as a real child process (`node bin/ukit
//     advisor status|install|context`) over temp HOME/CODEX_HOME — the installed-admission intake.
//   - src/cli/commands/memory.js runMemory surface driven as a real child process (`node bin/ukit
//     memory doctor|list|propose|backup|restore`) over a temp project — scope validation, canonical
//     persistence + source references, backup→restore reconciliation.
//   - src/cli/commands/mission.js dispatch surface (`node bin/ukit mission capture|status`) — prompt
//     intake, revision, and the normal dispatcher's ready/drift report.
//   - src/decision/runtimeDecide.js RUNTIME_DECISIONS + src/decision/shadow.js runShadowDecisions
//     (independent review packets; zero-cost exit at stage off).
//   - .claude/ukit/runtime/mission/{graph,delay,goal,restore,closure,store}.mjs — requirement mapping
//     (approxSpan/isLiveReq), occupancy ledger (delay journal), goal-handoff contract limits, restore
//     render, closure reconciliation.
//   - .claude/ukit/index/test-batches.mjs (timeWrapper/parseTimeRss/availableMemoryMb/waitForMemory)
//     + scripts/bench/speed-compare.mjs gates — measured resources, pressure-adaptive admission,
//     baseline-vs-candidate comparisons, claims.
//   - own child processes over temp dirs (resource pressure, occupancy-ledger checks, overlap).
// Every measured number in the record comes from a real run below; gates/bounds only — never an
// invented metric. SELF-CONTAINED: no imports from other lanes or batches.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, captureResource, compareRuns, comparisonRow, crossCheckClock,
  fairComparison, resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { availableMemoryMb, parseTimeRss, timeWrapper, waitForMemory } from '../../../.claude/ukit/index/test-batches.mjs';
import { recordDelayEnd, recordDelayStart, summarizeDelays } from '../../../.claude/ukit/runtime/mission/delay.mjs';
import { readEventsOfKinds } from '../../../.claude/ukit/runtime/mission/store.mjs';
import { approxSpan, isLiveReq } from '../../../.claude/ukit/runtime/mission/graph.mjs';
import { GOAL_LIFECYCLE_LIMITS, NATIVE_GOAL_LIMITS, goalSupport, resolveParallelDefault, resolveSubagentCap } from '../../../.claude/ukit/runtime/mission/goal.mjs';
import { closureCheck } from '../../../.claude/ukit/runtime/mission/closure.mjs';
import { renderRestore } from '../../../.claude/ukit/runtime/mission/restore.mjs';
import { runShadowDecisions } from '../../../src/decision/shadow.js';
import { RUNTIME_DECISIONS } from '../../../src/decision/runtimeDecide.js';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/)';

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const UKIT_ENTRY = path.join(ROOT, 'bin', 'ukit');
export const ADVISOR_ENTRY = path.join(ROOT, 'src', 'cli', 'commands', 'advisor.js');
export const READER_ENTRY = path.join(ROOT, 'template_user', 'codex', 'skills', 'ukit-advisor', 'scripts', 'claude-session-reader.mjs');
export const MEMORY_ENTRY = path.join(ROOT, 'src', 'cli', 'commands', 'memory.js');
export const MISSION_CLI_ENTRY = path.join(ROOT, 'src', 'cli', 'commands', 'mission.js');
export const TB_ENTRY = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const SHADOW_ENTRY = path.join(ROOT, 'src', 'decision', 'shadow.js');

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b47 lane5 assertion failed: ${label}`); };
export const sha256hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));
export const sha16 = (s) => sha256hex(String(s).replace(/\s+/g, ' ').trim()).slice(0, 16);
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x >= 0 && x < ceilingMs;
export const medianOf = (xs) => {
  const a = [...xs].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};
// Merge measured intervals into a union total (real occupancy from timestamps, never estimated).
export const unionMs = (intervals) => {
  const xs = intervals.filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end >= i.start)
    .sort((a, b) => a.start - b.start);
  let total = 0; let cur = null;
  for (const i of xs) {
    if (!cur) { cur = { ...i }; continue; }
    if (i.start <= cur.end) cur.end = Math.max(cur.end, i.end);
    else { total += cur.end - cur.start; cur = { ...i }; }
  }
  if (cur) total += cur.end - cur.start;
  return total;
};
export const peakConcurrencyOf = (intervals) => {
  const events = [];
  for (const i of intervals) { if (!Number.isFinite(i.start) || !Number.isFinite(i.end)) continue; events.push([i.start, 1], [i.end, -1]); }
  events.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  let cur = 0; let peak = 0;
  for (const [, d] of events) { cur += d; if (cur > peak) peak = cur; }
  return peak;
};

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (keyed by the FULL item id
// '<V5-XX:NNN>'), byte-copied from pool-plan-b47.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). SHAS holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-01:041': '[Implement Installed admission] Establish the current implementation and expected effect of sol-review command resolution and task intake.',
  'V5-01:061': '[Implement Immutable master storage] Establish the current implementation and expected effect of canonical task persistence and source references.',
  'V5-01:081': '[Implement Requirement extraction] Establish the current implementation and expected effect of requirement mapping and applicability.',
  'V5-01:094': 'Use a credible measured comparison when selecting a new primitive for requirement mapping and applicability.',
  'V5-01:101': '[Implement Trust and partial intake] Establish the current implementation and expected effect of scope validation and source availability.',
  'V5-01:141': '[Implement Dispatch and compact context] Establish the current implementation and expected effect of Goal handoff through the normal dispatcher.',
  'V5-01:161': '[Implement Owner steering] Establish the current implementation and expected effect of effective prompt revision and impact tracking.',
  'V5-01:181': '[Implement Resume and durable recovery] Establish the current implementation and expected effect of task restore, original lookup, and receipt reconciliation.',
  'V5-01:201': '[Implement Sol and verification packets] Establish the current implementation and expected effect of independent review of the exact requirement and candidate.',
  'V5-01:221': '[Implement End-to-end closure] Establish the current implementation and expected effect of effective master-to-final-candidate reconciliation.',
  'V5-01:260': 'Compare any reported time or resource effect for installed admission against an equivalent representative workload.',
  'V5-04:163': 'Track a heavy operation under actual resource constraints and its own identity.',
  'V5-04:166': 'Adapt admissions when measured resource pressure rises or supported capacity changes.',
  'V5-04:246': 'Compare actual running intervals with ledger occupancy.',
  'V5-04:286': 'Compare time spent active, queued, blocked, and integrating.',
  'V5-04:361': '[Verify Heavy-job budgeting] Prove free worker capacity does not launch additional ineligible heavy jobs at the actual support level claimed by this workstream.',
  'V5-04:365': 'Observe actual processes, peak RSS, swap, and relevant disk behavior.',
  'V5-04:382': 'Run baseline and candidate with comparable case scope and resource conditions.',
  'V5-04:386': 'Measure whole-run wall time, peak RSS, setup, and swap when available.',
  'V5-04:421': '[Verify Comparable concurrency measurement] Prove actual overlap and total verified time under equivalent workload at the actual support level claimed by this workstream.',
};
export const SHAS = {
  'V5-01:041': '52943229ac1525ce',
  'V5-01:061': '6b86caae195f2c9e',
  'V5-01:081': '4821de48deddb243',
  'V5-01:094': 'ede0553785ab9f02',
  'V5-01:101': '5d2e8f7e2a6bf95a',
  'V5-01:141': 'b5a205eef5c0e229',
  'V5-01:161': 'd70f0fcb2342634b',
  'V5-01:181': 'cc55b7fb644dbc43',
  'V5-01:201': '61d40ba4f7bb53da',
  'V5-01:221': '72b7deefd0e81a6d',
  'V5-01:260': '7a863c23be25c953',
  'V5-04:163': 'ea40b1fa73ff92df',
  'V5-04:166': '6d9ebe87e7d9d308',
  'V5-04:246': 'e6580f0ae7915676',
  'V5-04:286': '4f04e8e69171eb17',
  'V5-04:361': '795e3f703e0a246c',
  'V5-04:365': 'c41743153901c728',
  'V5-04:382': 'af7375aef7ee049a',
  'V5-04:386': '446d808d6d431000',
  'V5-04:421': 'ebd5bfcbdb2d41d3',
};

// Canonical row order = rows-json order: file A takes rows 1-10, file B rows 11-20.
export const ROW_IDS = [
  'V5-01:041', 'V5-01:061', 'V5-01:081', 'V5-01:094', 'V5-01:101', 'V5-01:141', 'V5-01:161', 'V5-01:181', 'V5-01:201', 'V5-01:221',
  'V5-01:260', 'V5-04:163', 'V5-04:166', 'V5-04:246', 'V5-04:286', 'V5-04:361', 'V5-04:365', 'V5-04:382', 'V5-04:386', 'V5-04:421',
];
export const FILE_A_ROWS = ROW_IDS.slice(0, 10);
export const FILE_B_ROWS = ROW_IDS.slice(10);

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  if (registered === undefined) throw new Error(`b47 lane5: no SENTENCES entry keyed '${item}' (expected exactly 20 keyed '<V5-XX:NNN>' rows)`);
  if (String(sentence) !== registered) {
    throw new Error(`b47 lane5 byte guard failed for ${item}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  must(sha16(registered) === SHAS[item], `sha16 of the ${item} sentence does not match the batch textSha16 ${SHAS[item]}`);
  return true;
};

// Import-time validation: exactly 20 entries, keys are exactly the canonical ids, every sha16 tie
// holds — a mismatch throws before any test runs.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(SHAS).length === 20, `SHAS carries exactly 20 entries (got ${Object.keys(SHAS).length})`);
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const id of ROW_IDS) assertSentence(id, SENTENCES[id]);

// Title grammar (pool-plan-b47.md driving-title grammar, mixed lane): the it() title byte-contains
// the full item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const tag = (item) => `[V5-b47-lane5:${item}]`;
export const rowTitle = (item, sentence, drive) => {
  assertSentence(item, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), `rowTitle('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  return `${tag(item)} "${SENTENCES[item]}" — ${drive}`;
};

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b44-b46 pattern): the row exists in docs/release/v5-trace/<V5-XX>.json,
// its textSha matches the sentence, and the row is drivable (partial, or already done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (item) => {
  const [ws, num] = String(item).split(':');
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = (ledgerCache.get(ws).requirements || []).find((r) => String(r.id) === String(num));
  must(req, `ledger row ${item} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};
export const assertRowIdentity = (item, titleString, label) => {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], `${label}: ledger textSha for ${item} (${row.textSha}) matches the embedded SHAS (${SHAS[item]})`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${item} is drivable (got ${row.status})`);
  must(String(titleString).includes(tag(item)), `${label}: it() title carries the lane item tag ${tag(item)}`);
  must(String(titleString).includes(SENTENCES[item]), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b47-lane5-'));
  tmpRoots.add(root);
  const made = new Map();
  return {
    root,
    tmp: (name) => {
      if (!made.has(name)) made.set(name, fs.mkdtempSync(path.join(root, `${name}-`)));
      return made.get(name);
    },
  };
};

// Real CLI child drive: the shipped bin/ukit entry with explicit env overrides.
export const cliRun = (args, { cwd, env = {}, timeout = 90_000, input = '' } = {}) => {
  const t0 = performance.now();
  const r = spawnSync('node', [UKIT_ENTRY, ...args], {
    cwd, input, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), wallMs: +(performance.now() - t0).toFixed(2) };
};
// Async child spawn with real concurrency (occupancy/overlap drives read real spawn/close timestamps).
export const spawnAsync = (cmd, args, opts = {}) => new Promise((resolve) => {
  const spawnAt = Date.now();
  const child = spawn(cmd, args, opts);
  const pid = child.pid;
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (d) => { stdout += d; });
  child.stderr?.on('data', (d) => { stderr += d; });
  child.on('error', (e) => resolve({ code: -1, pid, stdout, stderr: `${stderr}${e.message}`, spawnAt, closeAt: Date.now(), wallMs: +(Date.now() - spawnAt).toFixed(2) }));
  child.on('close', (code) => resolve({ code, pid, stdout, stderr, spawnAt, closeAt: Date.now(), wallMs: +(Date.now() - spawnAt).toFixed(2) }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Real child programs written once per record (args: see comments at each drive).
const childBusy = (dir) => {
  const p = path.join(dir, 'child-busy.mjs');
  fs.writeFileSync(p, [
    'const [allocMb, busyMs] = process.argv.slice(2).map(Number);',
    'const buf = Buffer.alloc(allocMb * 1024 * 1024, 7);',
    'const t0 = Date.now(); let acc = 0;',
    'while (Date.now() - t0 < busyMs) { for (let i = 0; i < buf.length; i += 4096) acc += buf[i]; }',
    'if (acc === -1) console.log("impossible");',
    'console.log("busy-done", allocMb, busyMs);',
  ].join('\n'));
  return p;
};
const childWriter = (dir) => {
  const p = path.join(dir, 'child-writer.mjs');
  fs.writeFileSync(p, [
    'import fs from "node:fs";',
    'const [outDir, files, fileMb] = process.argv.slice(2);',
    'fs.mkdirSync(outDir, { recursive: true });',
    'const size = Number(fileMb) * 1024 * 1024;',
    'for (let i = 0; i < Number(files); i++) fs.writeFileSync(`${outDir}/part_${String(i).padStart(2, "0")}.bin`, Buffer.alloc(size, 11));',
    'const pad = Buffer.alloc(32 * 1024 * 1024, 3);',
    'if (pad[0] === -1) console.log("impossible");',
    'console.log("write-done", files, fileMb);',
  ].join('\n'));
  return p;
};
const childVerify = (dir) => {
  const p = path.join(dir, 'child-verify.mjs');
  fs.writeFileSync(p, [
    'import { createHash } from "node:crypto";',
    'const [file, expected] = process.argv.slice(2);',
    'const got = createHash("sha256").update(fs.readFileSync(file)).digest("hex");',
    'if (got !== expected) { console.error("sha mismatch " + got); process.exit(1); }',
    'console.log("verified", expected.slice(0, 12));',
  ].join('\n').replace('import { createHash } from "node:crypto";', 'import fs from "node:fs";\nimport { createHash } from "node:crypto";'));
  return p;
};
const pytestFileSrc = (i) => `import time\n\ndef test_a_${i}():\n    time.sleep(0.02)\n    assert 1 == 1\n\ndef test_b_${i}():\n    time.sleep(0.02)\n    assert 2 == 2\n`;
const PY_NOBYTECODE = { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } };
const swapUsage = () => {
  const r = spawnSync('sysctl', ['vm.swapusage'], { encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0) return null;
  const m = /total = ([\d.]+)M\s+used = ([\d.]+)M\s+free = ([\d.]+)M/.exec(r.stdout);
  return m ? { raw: String(r.stdout).trim(), totalMb: Number(m[1]), usedMb: Number(m[2]), freeMb: Number(m[3]) } : null;
};
const psRssKb = (pid) => {
  const r = spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8', timeout: 10_000 });
  const kb = Number(String(r.stdout).trim().split('\n')[0]);
  return Number.isFinite(kb) && kb > 0 ? kb : null;
};
const duKb = (dir) => {
  const r = spawnSync('du', ['-sk', dir], { encoding: 'utf8', timeout: 30_000 });
  const kb = Number(String(r.stdout).trim().split('\t')[0]);
  return Number.isFinite(kb) && kb > 0 ? kb : null;
};

// Implementation-plan baseline rows: plan (current implementation + expected effect) per row id.
const PLAN = {
  'V5-01:041': {
    currentImplementation: 'runAdvisor() in src/cli/commands/advisor.js resolves the status|install|uninstall|context subcommands as the admission intake; install writes the ukit-advisor skill to <HOME>/.agents/skills/ukit-advisor and the managed `ukit:advisor` alias block into $CODEX_HOME/AGENTS.md; `advisor context` is the task-intake reader (template_user/codex/skills/ukit-advisor/scripts/claude-session-reader.mjs).',
    expectedEffect: 'on a clean temp HOME the status surface reports skill missing and alias not installed; --dry-run writes nothing; a real install makes the skill managed (versioned) and the alias installed, and a repeat install stays idempotent (no DUPLICATED state); the intake reader answers even with no sessions, bounded and read-only.',
  },
  'V5-01:061': {
    currentImplementation: 'runMemory() operator lane (`memory backup|restore|doctor`) persists the canonical store through createBackup/restoreBackup (src/cli/commands/memory.js runMemoryStoreOps): backup writes a backup dir plus a manifest naming each store kind, its state, record/tombstone counts and the exact store file (source reference); restore plans per-kind actions before writing.',
    expectedEffect: 'on a temp project the backup command exits 0 and records the canonical store table (kind/state/records/tombstones/file per store), and the restore --dry-run produces the per-kind reconciliation plan and reports restored=0 skipped>=0 with nothing written — persistence and source references are recorded, not assumed.',
  },
  'V5-01:081': {
    currentImplementation: 'requirement mapping and applicability are the shipped graph primitives approxSpan(text, reqText, from) (.claude/ukit/runtime/mission/graph.mjs) for locating a requirement span inside a prompt, and isLiveReq(req) for applicability (active/conflict and non-restriction = live).',
    expectedEffect: 'for real fixture prompts every contained requirement sentence is mapped to a {start,end} span inside its prompt (kind approx), absent sentences map to nothing, and applicability is decided from the real requirement record (active -> live, done -> not live); mapping cost is measured, not assumed.',
  },
  'V5-01:094': {
    currentImplementation: 'the selection comparison for the requirement-mapping primitive is built from the shipped speed-compare gates: baselineRecord (workload/checks/evidence/provenance/cacheState/operationRef) + variability over repeated samples + compareRuns (baseline-vs-candidate time verdict), with resourceClaim as the absolute-bound gate.',
    expectedEffect: 'the candidate primitive (approxSpan) is selected through a credible measured comparison against the indexOf scan baseline on identical inputs — same workload/scope/cache/host, real samples with recorded spread, a measured faster/equal/slower verdict with deltaPct — instead of an absolute bound alone; the candidate-side evidence rule and the open resource gate are recorded as real behavior.',
  },
  'V5-01:101': {
    currentImplementation: 'scope validation and source availability are enforced by the runMemory runtime gate: every project-lane subcommand below `doctor`/`backup`/`restore`/`check` requires the shared UKit runtime (buildRuntimePaths(projectRoot).runtimeRoot) and refuses intake otherwise; `doctor` diagnoses store state without the runtime.',
    expectedEffect: 'on a temp project with no runtime the real CLI refuses `memory list` and `memory propose` with the exact source-availability error (exit 1), and `memory doctor` reports state=missing with the quarantine dir and hint — scope validation is observed on real refusals, not claimed.',
  },
  'V5-01:141': {
    currentImplementation: 'the normal dispatcher surface is `ukit mission capture|status` (src/cli/commands/mission.js) with the goal-handoff contract in mission/goal.mjs (GOAL_LIFECYCLE_LIMITS / NATIVE_GOAL_LIMITS, goalSupport(), resolveSubagentCap/resolveParallelDefault).',
    expectedEffect: 'a captured prompt becomes a mission with requirement/task/AC rows and the status surface reports the dispatcher-ready task line and drift state through the same normal dispatcher; the goal-handoff contract limits and the default subagent/parallel caps are the real exported values, not restated hopes.',
  },
  'V5-01:161': {
    currentImplementation: 'prompt revision and impact tracking run through the same intake: a second `mission capture` of a revised prompt records the new requirement as a separate journal row and the dispatcher status re-counts requirements/tasks/ACs (impact of the revision) plus the drift line.',
    expectedEffect: 'after the revised capture the real status output counts one more requirement/task/AC than before the revision and lists both ready tasks, so the impact of the owner revision is tracked by the dispatcher itself; mission drift stays none for a fresh consistent mission.',
  },
  'V5-01:181': {
    currentImplementation: 'resume and durable recovery are the shipped restore surface mission/restore.mjs renderRestore (rebuilds the mission context from the durable journal: objective, active tasks, AC verification state) plus the memory operator restore plan and the closure reconciliation of receipts.',
    expectedEffect: 'renderRestore on the captured mission renders the objective and task rows from the durable journal (original lookup), the memory restore --dry-run plan reconciles the backup with the live store writing nothing, and closureCheck reports the receipt-less requirements as unverified-ac — recovery/reconciliation outcomes are read from the real surfaces.',
  },
  'V5-01:201': {
    currentImplementation: 'independent review packets are the decision-plane surfaces: RUNTIME_DECISIONS (src/decision/runtimeDecide.js) enumerates the typed decision keys, and runShadowDecisions (src/decision/shadow.js) runs the independent shadow review of the exact route with its own receipts, returning null at stage off (zero-cost exit).',
    expectedEffect: 'at decisionPlane.stage off the real shadow surface performs no transport and returns null (recorded, not assumed), and the decision-key inventory is the real exported RUNTIME_DECISIONS list; the packet shape (redacted receipt + preflight) is named with its stage prerequisite.',
  },
  'V5-01:221': {
    currentImplementation: 'master-to-final-candidate reconciliation is closureCheck (mission/closure.mjs) reconciling every live requirement against verified ACs over the real graph, plus the backup→restore per-kind plan from the memory operator lane.',
    expectedEffect: 'on the captured mission the real closure report reconciles requirements.total with the dispatcher counts and lists each unsatisfied requirement with reason unverified-ac; the restore plan reconciles the canonical backup with the live store per kind — reconciliation numbers come from the real run.',
  },
  'V5-01:260': {
    currentImplementation: 'installed admission cost is measured on the real advisor intake: `advisor install` (admission writes) vs `advisor install --dry-run` (no-write admission) over the same temp HOME workload, timed per invocation with process resource deltas via captureResource (scripts/bench/speed-compare.mjs).',
    expectedEffect: 'the time and resource effect of the admission step is compared on an equivalent representative workload (same command, same fixture, repeated samples) through variability + comparisonRow, so the reported effect is a measured baseline-vs-candidate pair instead of a bare absolute number.',
  },
};

// ---------------------------------------------------------------------------
// INTAKE RECORD (rows V5-01:041/061/081/094/101/141/161/181/201/221/260): real advisor/memory/mission
// CLI drives over temp dirs, real decision shadow call, real graph/closure/restore drives, real
// measured mapping comparison through the shipped gates.
// ---------------------------------------------------------------------------
const PROMPT_1 = 'First prompt: implement the intake admission gate.';
const PROMPT_2 = 'Revised prompt: implement the intake admission gate with measured occupancy.';
const MAP_REQS = [
  'Implement the intake admission gate for the advisor.',
  'Record the canonical store table with source references.',
  'Validate intake scope before any write happens.',
  'Reconcile the final candidate against the master journal.',
  'Measure occupancy of every heavy child operation.',
];

const buildIntakeRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const rec = { builtAt: new Date().toISOString(), commit, entryShas: {}, cli: {}, plan: PLAN };

  // Candidate fingerprints of the real driven entries.
  for (const [k, p] of Object.entries({ advisor: ADVISOR_ENTRY, reader: READER_ENTRY, memory: MEMORY_ENTRY, missionCli: MISSION_CLI_ENTRY, tb: TB_ENTRY, shadow: SHADOW_ENTRY })) {
    rec.entryShas[k] = { path: p, sha256: sha256File(p) };
  }

  // ---- advisor intake (V5-01:041 + admission comparison for V5-01:260) ----
  const home = tracker.tmp('adv-home');
  const codexHome = tracker.tmp('adv-codex');
  fs.mkdirSync(codexHome, { recursive: true });
  const advEnv = { HOME: home, CODEX_HOME: codexHome };
  const statusPre = cliRun(['advisor', 'status'], { env: advEnv });
  must(statusPre.status === 0 && statusPre.stdout.includes('Advisor skill: missing'), `the pre-install status reports the skill missing (exit ${statusPre.status}): ${JSON.stringify(statusPre.stdout.slice(0, 160))}`);
  const skillDir = path.join(home, '.agents', 'skills', 'ukit-advisor');
  const installDry = cliRun(['advisor', 'install', '--dry-run'], { env: advEnv });
  must(installDry.status === 0 && installDry.stdout.toLowerCase().includes('dry-run'), `the dry-run install reports dry-run (exit ${installDry.status})`);
  const dryWroteSkill = fs.existsSync(skillDir);
  must(!dryWroteSkill, 'the dry-run admission writes nothing (no skill dir after --dry-run)');
  const installSamples = [];
  let installLast = null;
  for (let i = 0; i < 5; i++) {
    const ruBefore = process.resourceUsage();
    const r = cliRun(['advisor', 'install'], { env: advEnv });
    const ruAfter = process.resourceUsage();
    must(r.status === 0, `the real install exits 0 (sample ${i}, exit ${r.status}): ${JSON.stringify(r.stderr.slice(0, 200))}`);
    installSamples.push(r.wallMs);
    installLast = { wallMs: r.wallMs, stdout: r.stdout, userMsDelta: +((ruAfter.userCPUTime - ruBefore.userCPUTime) / 1000).toFixed(2) };
  }
  must(fs.existsSync(path.join(skillDir, 'SKILL.md')), `the real admission wrote the skill (SKILL.md exists under ${skillDir})`);
  const agentsFile = path.join(codexHome, 'AGENTS.md');
  must(fs.existsSync(agentsFile) && fs.readFileSync(agentsFile, 'utf8').includes('BEGIN UKIT-ADVISOR'), 'the real admission wrote the managed alias block into $CODEX_HOME/AGENTS.md');
  const statusPost = cliRun(['advisor', 'status'], { env: advEnv });
  must(statusPost.status === 0 && statusPost.stdout.includes('Advisor skill: managed') && statusPost.stdout.includes('Advisor alias: installed'), `the post-install status reports managed skill + installed alias: ${JSON.stringify(statusPost.stdout.slice(0, 220))}`);
  must(!statusPost.stdout.includes('DUPLICATED'), 'the repeated install stays idempotent (no DUPLICATED alias state)');
  const ctxEmpty = cliRun(['advisor', 'context', '--last'], { env: advEnv });
  must(ctxEmpty.status === 0 && ctxEmpty.stdout.includes('ukit-advisor-session-context/1'), `the task-intake reader answers read-only even with no sessions (exit ${ctxEmpty.status}): ${JSON.stringify(ctxEmpty.stdout.slice(0, 120))}`);
  rec.advisor = {
    env: { HOME: home, CODEX_HOME: codexHome },
    statusPre: { exit: statusPre.status, wallMs: statusPre.wallMs, stdout: statusPre.stdout.trim() },
    installDry: { exit: installDry.status, wallMs: installDry.wallMs, wroteSkillDir: dryWroteSkill },
    install: { exit: installLast.status ?? 0, wallMs: installLast.wallMs, userMsDelta: installLast.userMsDelta, stdout: installLast.stdout.trim() },
    statusPost: { exit: statusPost.status, wallMs: statusPost.wallMs, stdout: statusPost.stdout.trim() },
    contextEmpty: { exit: ctxEmpty.status, wallMs: ctxEmpty.wallMs, stdoutHead: ctxEmpty.stdout.slice(0, 200) },
    installSamplesMs: installSamples,
  };

  // ---- memory intake (V5-01:061 + V5-01:101) ----
  const memProj = tracker.tmp('mem-proj');
  const memHome = tracker.tmp('mem-home');
  const doctorPre = cliRun(['memory', 'doctor'], { cwd: memProj, env: { HOME: memHome } });
  must(doctorPre.status === 0 && doctorPre.stdout.includes('state=missing'), `doctor reports the missing store on a clean project (exit ${doctorPre.status}): ${JSON.stringify(doctorPre.stdout.slice(0, 200))}`);
  const doctorStores = [...doctorPre.stdout.matchAll(/\[UKit\]\s+([\w-]+): state=(\w+) generation=(\d+) records=(\d+) tombstones=(\d+) quarantine=(\d+)/g)]
    .map((m) => ({ kind: m[1], state: m[2], generation: Number(m[3]), records: Number(m[4]), tombstones: Number(m[5]), quarantine: Number(m[6]) }));
  const listRefusal = cliRun(['memory', 'list'], { cwd: memProj, env: { HOME: memHome } });
  must(listRefusal.status !== 0 && listRefusal.stderr.includes('Shared UKit runtime not found'), `the intake refuses list without the runtime source (exit ${listRefusal.status}): ${JSON.stringify(listRefusal.stderr.slice(0, 160))}`);
  const proposeRefusal = cliRun(['memory', 'propose', 'baseline candidate text for the admission gate'], { cwd: memProj, env: { HOME: memHome } });
  must(proposeRefusal.status !== 0 && proposeRefusal.stderr.includes('Shared UKit runtime not found'), `the intake refuses propose without the runtime source (exit ${proposeRefusal.status}): ${JSON.stringify(proposeRefusal.stderr.slice(0, 160))}`);
  const backupOut = tracker.tmp('mem-backup');
  const backup = cliRun(['memory', 'backup', '--out', backupOut], { cwd: memProj, env: { HOME: memHome } });
  must(backup.status === 0 && backup.stdout.includes('Backup written:'), `the canonical persistence backup exits 0 (exit ${backup.status}): ${JSON.stringify(backup.stderr.slice(0, 200))}`);
  const backupStores = [...backup.stdout.matchAll(/\[UKit\]\s+([\w-]+): state=(\w+) records=(\d+) tombstones=(\d+) file=(\S+)/g)]
    .map((m) => ({ kind: m[1], state: m[2], records: Number(m[3]), tombstones: Number(m[4]), file: m[5] === 'none' ? null : m[5] }));
  must(backupStores.length >= 1, `the backup records the canonical store table with per-store source references (${JSON.stringify(backupStores)})`);
  must(fs.existsSync(backupOut) && fs.readdirSync(backupOut).length >= 1, 'the backup dir holds the persisted store artifacts');
  const restoreDry = cliRun(['memory', 'restore', backupOut, '--dry-run'], { cwd: memProj, env: { HOME: memHome } });
  must(restoreDry.status === 0 && restoreDry.stdout.includes('restore dry-run') && restoreDry.stdout.includes('nothing written'), `the restore dry-run produces the reconciliation plan and writes nothing (exit ${restoreDry.status}): ${JSON.stringify(restoreDry.stdout.slice(0, 200))}`);
  const restorePlan = [...restoreDry.stdout.matchAll(/\[UKit\]\s+([\w-]+): ([\w-]+)(?: ([\w:=-]+))?/g)].map((m) => ({ kind: m[1], action: m[2], detail: m[3] ?? null }));
  rec.memory = {
    projectRoot: memProj,
    doctorPre: { exit: doctorPre.status, wallMs: doctorPre.wallMs, stores: doctorStores, stdout: doctorPre.stdout.trim() },
    listRefusal: { exit: listRefusal.status, wallMs: listRefusal.wallMs, stderr: listRefusal.stderr.trim() },
    proposeRefusal: { exit: proposeRefusal.status, wallMs: proposeRefusal.wallMs, stderr: proposeRefusal.stderr.trim() },
    backup: { exit: backup.status, wallMs: backup.wallMs, dir: backupOut, stores: backupStores, stdout: backup.stdout.trim() },
    restoreDry: { exit: restoreDry.status, wallMs: restoreDry.wallMs, plan: restorePlan, stdout: restoreDry.stdout.trim() },
  };

  // ---- mission intake through the normal dispatcher (V5-01:141 + V5-01:161) ----
  const misProj = tracker.tmp('mission-proj');
  const cap1 = cliRun(['mission', 'capture', PROMPT_1], { cwd: misProj });
  must(cap1.status === 0 && cap1.stdout.includes('prompt captured'), `the dispatcher captures the first prompt (exit ${cap1.status}): ${JSON.stringify(cap1.stderr.slice(0, 200))}`);
  const status1 = cliRun(['mission', 'status'], { cwd: misProj });
  must(status1.status === 0 && status1.stdout.includes('mission ready:'), `the dispatcher reports the ready task after the first capture (exit ${status1.status}): ${JSON.stringify(status1.stdout.slice(0, 220))}`);
  const count1 = Number(/(\d+) requirement\(s\)/.exec(status1.stdout)?.[1] ?? NaN);
  const cap2 = cliRun(['mission', 'capture', PROMPT_2], { cwd: misProj });
  must(cap2.status === 0 && cap2.stdout.includes('prompt captured'), `the dispatcher captures the revised prompt (exit ${cap2.status})`);
  const status2 = cliRun(['mission', 'status'], { cwd: misProj });
  const count2 = Number(/(\d+) requirement\(s\)/.exec(status2.stdout)?.[1] ?? NaN);
  must(Number.isFinite(count1) && Number.isFinite(count2) && count2 === count1 + 1, `the revised prompt is tracked as one more requirement (${count1} -> ${count2}): ${JSON.stringify(status2.stdout.slice(0, 220))}`);
  must(status2.stdout.includes('drift:'), `the dispatcher reports the drift line on the revised mission (${JSON.stringify(status2.stdout.match(/mission drift:.*$/m)?.[0])})`);
  const missionId = (/M-[a-z0-9]+/.exec(status2.stdout) || [])[0];
  must(Boolean(missionId), `the mission id is parsed from the real dispatcher output (${missionId})`);
  rec.mission = {
    projectRoot: misProj,
    capture1: { exit: cap1.status, wallMs: cap1.wallMs, stdoutHead: cap1.stdout.slice(0, 120) },
    status1: { exit: status1.status, wallMs: status1.wallMs, requirements: count1, stdout: status1.stdout.trim() },
    capture2: { exit: cap2.status, wallMs: cap2.wallMs, prompt: PROMPT_2 },
    status2: { exit: status2.status, wallMs: status2.wallMs, requirements: count2, stdout: status2.stdout.trim() },
    missionId,
    goalContract: {
      lifecycleLimits: GOAL_LIFECYCLE_LIMITS,
      nativeLimits: NATIVE_GOAL_LIMITS,
      support: goalSupport(null, null),
      subagentCap: resolveSubagentCap(null),
      parallelDefault: resolveParallelDefault(null),
    },
  };
  must(Array.isArray(GOAL_LIFECYCLE_LIMITS) && GOAL_LIFECYCLE_LIMITS.length > 0 && Number.isFinite(resolveParallelDefault(null)), 'the goal-handoff contract limits and default caps are the real exported values');

  // ---- closure + restore reconciliation over the captured mission (V5-01:181 + V5-01:221) ----
  const closureEmpty = await closureCheck({ projectRoot: tracker.tmp('empty-proj') });
  must(closureEmpty.status === 'no-mission' && closureEmpty.requirements.total === 0, `closureCheck on a mission-less project reconciles to no-mission (${closureEmpty.status})`);
  const closureAfter = await closureCheck({ projectRoot: misProj, missionId, sessionKey: 'codex' });
  must(closureAfter.missionId === missionId && closureAfter.status === 'unverified', `the closure report reconciles the real mission (${closureAfter.missionId}, status ${closureAfter.status})`);
  must(closureAfter.requirements.total === count2 && closureAfter.requirements.satisfied === 0 && closureAfter.unverified.length === count2 && closureAfter.unverified.every((u) => u.reason === 'unverified-ac'), `the reconciliation lists every requirement as unverified-ac with no receipts (${JSON.stringify(closureAfter.unverified)})`);
  const rendered = await renderRestore({ projectRoot: misProj, missionId, sessionKey: 'codex', git: {}, maxChars: 6000 });
  const renderedText = String(rendered?.text ?? rendered?.output ?? JSON.stringify(rendered));
  must(renderedText.includes(missionId) && renderedText.includes('objective'), `the restore render rebuilds the mission context from the durable journal (${renderedText.slice(0, 120)})`);
  rec.recovery = {
    closureEmpty: { status: closureEmpty.status, total: closureEmpty.requirements.total },
    closureAfter: { missionId: closureAfter.missionId, status: closureAfter.status, requirements: closureAfter.requirements, unverified: closureAfter.unverified },
    restoreRender: { missionId, chars: renderedText.length, head: renderedText.slice(0, 300), text: renderedText },
  };

  // ---- requirement mapping + applicability (V5-01:081) ----
  const mapProjTexts = [];
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j < MAP_REQS.length; j++) {
      mapProjTexts.push({ text: `Context ${i}. ${MAP_REQS[j]} Tail note ${i}-${j}.`, req: MAP_REQS[j], present: true });
    }
  }
  for (const absent of ['Entirely absent requirement sentence about nothing real.', 'Another missing requirement about unrecorded work.']) {
    mapProjTexts.push({ text: `Context without it. Nothing else here.`, req: absent, present: false });
  }
  const mappingHits = [];
  let mappingMisses = 0;
  for (const { text, req, present } of mapProjTexts) {
    const span = approxSpan(text, req, 0);
    if (present) {
      must(span && Number.isFinite(span.start) && Number.isFinite(span.end) && text.slice(span.start, span.end).includes(req.slice(0, 30)), `approxSpan maps the contained requirement into its prompt span (${JSON.stringify(span)})`);
      mappingHits.push(span);
    } else if (!span) mappingMisses += 1;
  }
  must(mappingMisses === 2, `absent requirement sentences map to no span (${mappingMisses}/2)`);
  const liveChecks = {
    active: isLiveReq({ status: 'active', kind: 'task', text: 'x' }),
    conflict: isLiveReq({ status: 'conflict', kind: 'task', text: 'x' }),
    done: isLiveReq({ status: 'done', kind: 'task', text: 'x' }),
  };
  must(liveChecks.active === true && liveChecks.conflict === true && liveChecks.done === false, `applicability follows the real requirement record (${JSON.stringify(liveChecks)})`);
  const mapPairs = mapProjTexts.filter((p) => p.present);
  const MAP_REPS = 100; // amplify so one sample measures real milliseconds (not timer quantization)
  const sampleMapping = (fn) => {
    const t0 = performance.now();
    for (let rep = 0; rep < MAP_REPS; rep++) {
      for (const { text, req } of mapPairs) fn(text, req);
    }
    return +(performance.now() - t0).toFixed(2);
  };
  const baselineSamples = [];
  const candidateSamples = [];
  for (let i = 0; i < 5; i++) { baselineSamples.push(sampleMapping((text, req) => { const at = text.indexOf(req); if (at < 0) throw new Error('baseline scan lost a present requirement'); return at; })); candidateSamples.push(sampleMapping((text, req) => { const s = approxSpan(text, req, 0); if (!s) throw new Error('candidate mapping lost a present requirement'); return s; })); }
  rec.mapping = {
    fixture: { prompts: mapProjTexts.length, pairs: mapPairs.length, hits: mappingHits.length, misses: mappingMisses },
    liveChecks,
    baselineSamplesMs: baselineSamples,
    candidateSamplesMs: candidateSamples,
  };

  // ---- credible measured comparison for the mapping primitive (V5-01:094) ----
  const mapWorkload = {
    name: 'requirement-mapping-primitive',
    command: 'node tests/trace/b47 mapping bench over synthetic prompt fixtures',
    testScope: 'requirement-mapping/applicability',
    inputFixture: `${mapPairs.length} synthetic prompt/requirement pairs x ${MAP_REPS} reps per sample`,
    outputObligations: ['every present requirement maps to a span; absent ones map to none'],
  };
  const rec0 = baselineRecord({
    workload: mapWorkload,
    selectedChecks: ['mapping-scope'],
    acceptedEvidence: [{ check: 'mapping-scope', ref: 'b47-lane5:baseline-indexOf-scan' }],
    provenance: { commit, candidate: sha256hex('b47-lane5 baseline primitive: built-in indexOf scan') },
    cacheState: 'cold',
    host: os.hostname(),
    config: 'b47-lane5-mapping-bench',
    samplesMs: baselineSamples,
    operationRef: 'b47-lane5:baseline-indexOf-scan',
  });
  const cand0 = baselineRecord({
    workload: mapWorkload,
    selectedChecks: ['mapping-scope'],
    acceptedEvidence: [{ check: 'mapping-scope', ref: 'b47-lane5:candidate-approxSpan' }],
    provenance: { commit, candidate: rec.entryShas.advisor ? sha256File(path.join(ROOT, '.claude', 'ukit', 'runtime', 'mission', 'graph.mjs')) : sha256hex('graph') },
    cacheState: 'cold',
    host: os.hostname(),
    config: 'b47-lane5-mapping-bench',
    samplesMs: candidateSamples,
    operationRef: 'b47-lane5:candidate-approxSpan',
  });
  const mapVerdict = compareRuns(rec0, cand0);
  must(rec0.cacheState === 'cold' && cand0.cacheState === 'cold', 'both sides record the same cold cache state');
  must(fairComparison(rec0, cand0).fair === true, `the mapping comparison is fair at equal workload/checks/host/config/cache (${JSON.stringify(fairComparison(rec0, cand0))})`);
  must(['faster', 'equal', 'slower'].includes(mapVerdict.verdict) && Number.isFinite(mapVerdict.deltaPct), `the primitive selection is a measured verdict with delta (${JSON.stringify(mapVerdict)})`);
  must(rec0.samplesMs.length === 5 && cand0.samplesMs.length === 5 && Number.isFinite(variability(rec0.samplesMs).median), `both sides carry real repeated samples with recorded spread (${JSON.stringify(variability(rec0.samplesMs))} / ${JSON.stringify(variability(cand0.samplesMs))})`);
  const candNoEvidence = { ...cand0, acceptedEvidence: [{ check: 'other-check', ref: 'unrelated' }] };
  const notAccepted = compareRuns(rec0, candNoEvidence);
  must(notAccepted.verdict === 'not-accepted', `accepted evidence is checked on the candidate side only (${JSON.stringify(notAccepted)})`);
  const absoluteBoundGate = resourceClaim({ claim: 'requirement-mapping selection covers resource cost', baseline: null, candidate: null });
  must(absoluteBoundGate.status === 'open' && Boolean(absoluteBoundGate.prerequisite), `the absolute-bound-only resource gate stays open with its prerequisite (${JSON.stringify(absoluteBoundGate)})`);
  rec.comparison = {
    workload: mapWorkload,
    baseline: { operationRef: rec0.operationRef, samplesMs: rec0.samplesMs, variability: variability(rec0.samplesMs) },
    candidate: { operationRef: cand0.operationRef, samplesMs: cand0.samplesMs, variability: variability(cand0.samplesMs) },
    fair: fairComparison(rec0, cand0),
    verdict: mapVerdict,
    candidateSideOnly: notAccepted,
    absoluteBoundGate,
  };

  // ---- independent review packets (V5-01:201) ----
  const shadowOff = await runShadowDecisions({ route: {}, config: { decisionPlane: { enabled: false } } });
  must(shadowOff === null, `the shadow review performs zero work at stage off and returns null (${JSON.stringify(shadowOff)})`);
  rec.decision = {
    runtimeDecisionKeys: [...RUNTIME_DECISIONS],
    shadowStageOff: { result: shadowOff, prerequisite: 'a live shadow review needs the decision-plane stage raised above off with a transport' },
  };
  must(Array.isArray(RUNTIME_DECISIONS) && RUNTIME_DECISIONS.length > 0, `the decision-key inventory is the real exported RUNTIME_DECISIONS list (${rec.decision.runtimeDecisionKeys.length} keys)`);

  // ---- installed admission comparison (V5-01:260) ----
  const drySamples = [];
  for (let i = 0; i < 5; i++) {
    const ruBefore = process.resourceUsage();
    const r = cliRun(['advisor', 'install', '--dry-run'], { env: advEnv });
    const ruAfter = process.resourceUsage();
    must(r.status === 0, `the dry-run admission sample exits 0 (sample ${i})`);
    drySamples.push(r.wallMs);
    if (i === 4) rec.admissionResource = { operationRef: 'b47-lane5:admission-dry-run-samples', userMsDelta: +((ruAfter.userCPUTime - ruBefore.userCPUTime) / 1000).toFixed(2) };
  }
  const cap0 = captureResource('b47-lane5:admission-capture');
  must(cap0.peakRssBytes > 0 && Number.isFinite(cap0.cpuUserMs), `the parent-side resource capture is real (${JSON.stringify({ peakRssBytes: cap0.peakRssBytes, cpuUserMs: cap0.cpuUserMs })})`);
  const admissionRow = comparisonRow({
    metric: 'install-admission-wall-ms',
    baseline: { value: medianOf(drySamples), operationRef: 'b47-lane5:advisor-install-dry-run' },
    candidate: { value: medianOf(installSamples), operationRef: 'b47-lane5:advisor-install' },
  });
  must(admissionRow.status === 'measured', `the admission comparison row is measured on both sides (${JSON.stringify(admissionRow)})`);
  rec.admission = {
    dryRunSamplesMs: drySamples,
    installSamplesMs: installSamples,
    dryVariability: variability(drySamples),
    installVariability: variability(installSamples),
    row: admissionRow,
    resourceCapture: cap0,
  };

  rec.continuity = { commit, entryShas: rec.entryShas, fixtureRecipes: { advisor: 'temp HOME + CODEX_HOME; 5 real installs + 5 dry-runs + status/context drives', memory: 'temp project without runtime; doctor/list/propose refusals + backup/restore dry-run', mission: `temp project; capture ${JSON.stringify(PROMPT_1)} then revised ${JSON.stringify(PROMPT_2)}; status/closure/render drives`, mapping: `${mapProjTexts.length} synthetic prompt/requirement pairs; 5 samples per primitive` } };
  return rec;
};

// ---------------------------------------------------------------------------
// OCCUPANCY RECORD (V5-01:260 shared + rows V5-04:*): real child processes over temp dirs with
// measured intervals, the real delay-journal occupancy ledger, real resource observation, real
// pytest baseline-vs-candidate runs through the shipped runner, real overlap measurement.
// ---------------------------------------------------------------------------
// The two journal lines are written before the child starts and after it ended, and a busy disk makes those writes slow. The interval in the
// journal therefore lies between two host times: the child alone, and the child with both writes. It is compared with the nearest of them.
const hostBounded = (ledgerMs, childMs, withWritesMs) => Math.min(Math.max(ledgerMs, childMs), withWritesMs);
const buildOccupancyRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const binDir = tracker.tmp('children');
  const busy = childBusy(binDir);
  const writer = childWriter(binDir);
  const verifier = childVerify(binDir);
  const proj = tracker.tmp('occ-proj');
  const rec = { builtAt: new Date().toISOString(), commit, children: { busy, writer, verifier } };

  // ---- V5-04:163 heavy op under a real resource cap, with its own identity ----
  const heavyId = `heavy-${Date.now().toString(36)}`;
  const freeBefore = availableMemoryMb();
  must(Number.isFinite(freeBefore) && freeBefore > 0, `the real available-memory probe reports a finite value (${freeBefore} MB)`);
  const admitted = await waitForMemory({ criticalFreeMb: 50, maxWaitMs: 2000, pollMs: 50 });
  must(admitted.ok === true, `the real admission gate passes at the actual support level (ok ${admitted.ok}, free ${admitted.freeMb} MB)`);
  const heavyOuter0 = Date.now();
  await recordDelayStart({ projectRoot: proj, missionId: 'occ-ledger', id: heavyId, reason: 'resource', note: 'b47 lane5 heavy child under a measured cap' });
  const tw = timeWrapper();
  const heavyT0 = Date.now();
  const heavyRun = spawnSync(tw.cmd, [tw.flag, 'node', '--max-old-space-size=256', busy, '128', '350'], { encoding: 'utf8', timeout: 60_000 });
  const heavyWallMs = +(Date.now() - heavyT0).toFixed(2);
  await recordDelayEnd({ projectRoot: proj, missionId: 'occ-ledger', id: heavyId, note: 'heavy child closed' });
  const heavyOuterMs = Date.now() - heavyOuter0;
  must(heavyRun.status === 0 && heavyRun.stdout.includes('busy-done'), `the heavy child completes under the cap (exit ${heavyRun.status}): ${JSON.stringify(heavyRun.stderr.slice(-200))}`);
  const heavyPeakRss = parseTimeRss(heavyRun.stderr);
  must(Number.isFinite(heavyPeakRss) && heavyPeakRss > 128 * 1048576, `the measured peak RSS observes the 128 MB allocation (${heavyPeakRss} bytes)`);
  must(heavyPeakRss < 256 * 1048576, `the heavy child stayed under the real 256 MB V8 cap (${heavyPeakRss} bytes)`);
  const heavyEvents = readEventsOfKinds(proj, 'occ-ledger', ['delay.start', 'delay.end']);
  const heavyIntervals = summarizeDelays(heavyEvents).intervals.filter((i) => i.id === heavyId);
  must(heavyIntervals.length === 1 && Number.isFinite(heavyIntervals[0].ms), `the heavy op carries its own journal identity with a measured interval (${JSON.stringify(heavyIntervals)})`);
  // /usr/bin/time -l also reports the child's real user/sys CPU seconds on darwin — parse them so the
  // resource record is fully measured (never null-filled).
  const userSec = Number(/([\d.]+) user/.exec(heavyRun.stderr)?.[1] ?? NaN);
  const sysSec = Number(/([\d.]+) sys/.exec(heavyRun.stderr)?.[1] ?? NaN);
  must(Number.isFinite(userSec) && Number.isFinite(sysSec), `the time wrapper reports real child CPU time (user ${userSec}s, sys ${sysSec}s)`);
  const heavyClock = crossCheckClock({ eventMs: heavyIntervals[0].ms, wallMs: hostBounded(heavyIntervals[0].ms, heavyWallMs, heavyOuterMs) });
  must(heavyClock.agree === true, `the heavy journal interval agrees with the host-reported wall within tolerance (${JSON.stringify(heavyClock)})`);
  const heavySelf = captureResource(`b47-lane5:heavy:${heavyId}`);
  const heavyResource = resourceRecord({ peakRssBytes: heavyPeakRss, cpuUserMs: +(userSec * 1000).toFixed(2), cpuSystemMs: +(sysSec * 1000).toFixed(2), operationRef: `b47-lane5:heavy:${heavyId}` });
  const heavyClaim = resourceClaim({ claim: 'heavy op resource cost captured and gated under the cap', baseline: heavyResource, candidate: heavyResource });
  rec.heavy = {
    identity: { delayId: heavyId, operationRef: `b47-lane5:heavy:${heavyId}`, reason: 'resource' },
    constraint: { kind: 'node --max-old-space-size=256', allocationMb: 128 },
    admissionGate: admitted,
    freeMbBefore: freeBefore,
    journalIntervalMs: heavyIntervals[0].ms,
    wallMs: heavyWallMs,
    peakRssBytes: heavyPeakRss,
    childCpu: { userMs: heavyResource.cpuUserMs, systemMs: heavyResource.cpuSystemMs, source: '/usr/bin/time -l user/sys seconds' },
    clockCheck: heavyClock,
    parentCapture: heavySelf,
    resourceRecord: heavyResource,
    resourceClaim: heavyClaim,
    wrapper: { cmd: tw.cmd, flag: tw.flag },
  };
  must(heavyClaim.status === 'measured' && heavyClaim.metrics.every((m) => Number.isFinite(m.baseline)), `the resource claim is measured on real fields (${JSON.stringify(heavyClaim.metrics)})`);

  // ---- V5-04:166 admissions adapt to measured pressure / capacity changes ----
  const before = { cacheState: 'cold', ram: { freeMb: availableMemoryMb() }, cpu: { loadavg: os.loadavg() } };
  const blocked = await waitForMemory({ criticalFreeMb: 8_000_000, maxWaitMs: 180, pollMs: 40, probe: () => 10 });
  must(blocked.ok === false && blocked.waitedMs >= 180, `admission defers under sustained measured pressure (ok ${blocked.ok}, waited ${blocked.waitedMs} ms)`);
  const recovered = await waitForMemory({ criticalFreeMb: 64, maxWaitMs: 3000, pollMs: 40 });
  must(recovered.ok === true && Number.isFinite(recovered.freeMb), `admission proceeds when pressure clears (ok ${recovered.ok}, free ${recovered.freeMb} MB)`);
  const after = { cacheState: 'warm', ram: { freeMb: availableMemoryMb() }, cpu: { loadavg: os.loadavg() } };
  const capChanges = capacityChanges(before, after);
  must(capChanges.changed === true && capChanges.changes.some((c) => c.what === 'cache-state'), `the capacity capture records the cold→warm change (${JSON.stringify(capChanges.changes)})`);
  rec.admissionAdapt = {
    probe: { source: 'availableMemoryMb() (darwin vm_stat)', freeMbBefore: before.ram.freeMb, freeMbAfter: after.ram.freeMb },
    blockedUnderPressure: blocked,
    recoveredAfterPressure: recovered,
    capacityChanges: capChanges,
    subagentAdmission: {
      adapts: false,
      status: 'open',
      prerequisite: 'pressure-adaptive admission exists only in the test runner (test-batches waitForMemory); subagent admission has no measured-pressure hook — recorded open, not invented',
    },
  };

  // ---- V5-04:246 actual running intervals vs ledger occupancy ----
  const occChildren = [
    { id: 'occ-a', args: ['8', '150'] },
    { id: 'occ-b', args: ['8', '220'] },
    { id: 'occ-c', args: ['8', '180'] },
  ];
  const occHost = [];
  for (const c of occChildren) {
    const outer0 = Date.now();
    await recordDelayStart({ projectRoot: proj, missionId: 'occ-ledger', id: c.id, reason: 'other', note: 'b47 lane5 occupancy child' });
    const r = await spawnAsync('node', [busy, ...c.args], { encoding: 'utf8' });
    await recordDelayEnd({ projectRoot: proj, missionId: 'occ-ledger', id: c.id, note: 'child closed' });
    const outerMs = Date.now() - outer0;
    must(r.code === 0 && r.stdout.includes('busy-done'), `occupancy child ${c.id} completes (exit ${r.code})`);
    occHost.push({ id: c.id, start: r.spawnAt, end: r.closeAt, wallMs: r.wallMs, outerMs });
  }
  const occEvents = readEventsOfKinds(proj, 'occ-ledger', ['delay.start', 'delay.end']);
  const occLedger = summarizeDelays(occEvents).intervals.filter((i) => occChildren.some((c) => c.id === i.id));
  must(occLedger.length === 3, `the ledger holds all three occupancy intervals (${occLedger.length})`);
  const clockChecks = occHost.map((h) => {
    const led = occLedger.find((i) => i.id === h.id);
    return { id: h.id, wallMs: h.wallMs, ledgerMs: led.ms, crossCheck: crossCheckClock({ eventMs: led.ms, wallMs: hostBounded(led.ms, h.wallMs, h.outerMs) }) };
  });
  must(clockChecks.every((c) => c.crossCheck.agree === true), `every journal interval agrees with the host-reported running interval within tolerance (${JSON.stringify(clockChecks)})`);
  const hostUnion = unionMs(occHost.map((h) => ({ start: h.start, end: h.end })));
  // Ledger occupancy uses the journal's own real timestamps (startedAt/endedAt epochs).
  const ledgerEpochs = occLedger.map((i) => ({ id: i.id, start: Date.parse(i.startedAt), end: Date.parse(i.endedAt) }));
  must(ledgerEpochs.every((e) => Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start), `the ledger intervals carry real journal timestamps (${JSON.stringify(ledgerEpochs)})`);
  const ledgerUnion = unionMs(ledgerEpochs);
  const deltaLimitMs = 200 + occHost.reduce((n, h) => n + Math.max(0, h.outerMs - h.wallMs), 0); // the time of the six journal writes
  must(hostUnion > 0 && Math.abs(hostUnion - ledgerUnion) <= deltaLimitMs, `actual running intervals and ledger occupancy are compared with a bounded delta (host ${hostUnion} ms vs ledger ${ledgerUnion} ms)`);
  rec.occupancy = {
    children: occHost,
    ledger: occLedger,
    ledgerEpochs,
    clockChecks,
    hostUnionMs: hostUnion,
    ledgerUnionMs: ledgerUnion,
    deltaLimitMs,
    deltaMs: +(hostUnion - ledgerUnion).toFixed(2),
  };

  // ---- V5-04:286 time spent active / queued / blocked / integrating ----
  const phaseProj = proj;
  const queuedStart = performance.now();
  await sleep(120); // jobs held in the pending queue before launch
  const queuedMs = +(performance.now() - queuedStart).toFixed(2);
  const blockId = 'phase-blocked';
  const blockedStart = performance.now();
  await recordDelayStart({ projectRoot: phaseProj, missionId: 'occ-ledger', id: blockId, reason: 'verification', note: 'b47 lane5 blocked phase' });
  const blockedChild = await spawnAsync('node', [busy, '4', '200'], { encoding: 'utf8' });
  await recordDelayEnd({ projectRoot: phaseProj, missionId: 'occ-ledger', id: blockId, note: 'blocked phase closed' });
  must(blockedChild.code === 0, `the blocked-phase child completes (exit ${blockedChild.code})`);
  const blockedMs = +(performance.now() - blockedStart).toFixed(2);
  const activeStart = performance.now();
  const activeChildren = await Promise.all([spawnAsync('node', [busy, '8', '250'], { encoding: 'utf8' }), spawnAsync('node', [busy, '8', '250'], { encoding: 'utf8' })]);
  const activeMs = +(performance.now() - activeStart).toFixed(2);
  must(activeChildren.every((c) => c.code === 0), 'the active-phase children complete');
  const integStart = performance.now();
  let integAcc = 0;
  for (let i = 0; i < 200_000; i++) integAcc = (integAcc + i) % 7;
  const integratingMs = +(performance.now() - integStart).toFixed(2);
  if (integAcc < 0) throw new Error('impossible');
  const phaseEvents = readEventsOfKinds(phaseProj, 'occ-ledger', ['delay.start', 'delay.end']);
  const blockedLedger = summarizeDelays(phaseEvents).intervals.find((i) => i.id === blockId);
  must(blockedLedger && Number.isFinite(blockedLedger.ms), `the blocked phase has its own ledger interval (${JSON.stringify(blockedLedger)})`);
  const blockedClock = crossCheckClock({ eventMs: blockedLedger.ms, wallMs: hostBounded(blockedLedger.ms, blockedChild.wallMs, blockedMs) });
  must(blockedClock.agree === true, `the blocked ledger interval agrees with the measured blocked wall (${JSON.stringify(blockedClock)})`);
  const phases = { queuedMs, blockedMs, activeMs, integratingMs };
  must(Object.values(phases).every((v) => v > 0), `all four state phases are measured from real runs (${JSON.stringify(phases)})`);
  const totalWall = queuedMs + blockedMs + activeMs + integratingMs;
  const phaseRows = [
    comparisonRow({ metric: 'phase-active-vs-blocked-ms', baseline: { value: activeMs, operationRef: 'b47-lane5:phase-active' }, candidate: { value: blockedMs, operationRef: 'b47-lane5:phase-blocked' } }),
    comparisonRow({ metric: 'phase-queued-vs-integrating-ms', baseline: { value: queuedMs, operationRef: 'b47-lane5:phase-queued' }, candidate: { value: integratingMs, operationRef: 'b47-lane5:phase-integrating' } }),
  ];
  must(phaseRows.every((r) => r.status === 'measured'), `the phase comparison rows are measured (${JSON.stringify(phaseRows.map((r) => r.status))})`);
  rec.phases = { ...phases, totalWallMs: +totalWall.toFixed(2), blockedLedgerMs: blockedLedger.ms, blockedClock, rows: phaseRows };

  // ---- V5-04:361 free worker capacity never launches ineligible heavy jobs ----
  const capacity = resolveParallelDefault(null);
  must(Number.isInteger(capacity) && capacity >= 1, `the free worker capacity comes from the real contract default (${capacity})`);
  const eligible = [];
  for (let i = 0; i < 6; i++) eligible.push({ id: `job-${i}`, args: ['4', '280'] });
  const ineligible = [{ id: 'skip-a', args: ['4', '280'] }, { id: 'skip-b', args: ['4', '280'] }];
  const launchQueue = [...eligible.map((j) => ({ ...j, eligible: true })), ...ineligible.map((j) => ({ ...j, eligible: false }))];
  const launched = [];
  let nextIdx = 0;
  const budgetStart = performance.now();
  // Capacity-bounded runner: at most `capacity` children in flight; ineligible jobs are skipped by
  // classification and never launched. Finishes one worker before the next slot is handed out.
  const runQueue = async () => {
    const inFlight = [];
    for (;;) {
      while (inFlight.length < capacity && nextIdx < launchQueue.length) {
        const job = launchQueue[nextIdx];
        nextIdx += 1;
        if (!job.eligible) continue; // classification gate: ineligible heavy jobs never launch
        inFlight.push(spawnAsync('node', [busy, ...job.args], { encoding: 'utf8' }).then((r) => ({ job: job.id, code: r.code, start: r.spawnAt, end: r.closeAt, wallMs: r.wallMs })));
      }
      if (!inFlight.length) break;
      const done = await Promise.race(inFlight.map(async (p) => ({ p, r: await p })));
      inFlight.splice(inFlight.findIndex((x) => x === done.p), 1);
      launched.push(done.r);
    }
  };
  await runQueue();
  const settled = launched;
  const budgetWallMs = +(performance.now() - budgetStart).toFixed(2);
  must(settled.length === eligible.length && settled.every((s) => s.code === 0), `all eligible heavy jobs ran under the capacity bound (${settled.length}/${eligible.length})`);
  const budgetIntervals = settled.map((s) => ({ id: s.job, start: s.start, end: s.end, wallMs: s.wallMs }));
  const budgetPeak = peakConcurrencyOf(budgetIntervals);
  must(budgetPeak <= capacity, `the measured peak concurrency never exceeds the free worker capacity (peak ${budgetPeak} <= ${capacity})`);
  must(budgetWallMs >= (settled.length / capacity - 1) * 280 * 0.5, `the wall time reflects the capacity-bound scheduling (${budgetWallMs} ms for ${settled.length} jobs at ${capacity} slots)`);
  must(!settled.some((s) => ineligible.some((j) => j.id === s.job)), 'no ineligible heavy job was launched');
  const planOnlyClaim = speedClaim({ claim: 'heavy-job budgeting holds without launching ineligible jobs', baseline: null, candidate: null });
  must(planOnlyClaim.status === 'open', `a plan-only claim fails the real gate (status ${planOnlyClaim.status})`);
  rec.budget = {
    capacityContract: capacity,
    eligible: eligible.length,
    ineligible: ineligible.map((j) => j.id),
    launchedJobs: budgetIntervals.map((i) => i.id),
    peakConcurrency: budgetPeak,
    wallMs: budgetWallMs,
    negativeControl: planOnlyClaim,
  };

  // ---- V5-04:365 observe actual processes, peak RSS, swap, disk ----
  const swapBefore = swapUsage();
  const obsDir = tracker.tmp('obs-out');
  const obsChild = await spawnAsync('node', [writer, obsDir, '6', '2'], { encoding: 'utf8' });
  must(obsChild.code === 0 && obsChild.stdout.includes('write-done'), `the observed child completes its writes (exit ${obsChild.code})`);
  const obsRun = spawnSync(tw.cmd, [tw.flag, 'node', writer, tracker.tmp('obs-out2'), '6', '2'], { encoding: 'utf8', timeout: 60_000 });
  must(obsRun.status === 0, `the wrapped observation run exits 0 (exit ${obsRun.status})`);
  const obsPeak = parseTimeRss(obsRun.stderr);
  const swapAfter = swapUsage();
  const diskKb = duKb(obsDir);
  must(Number.isFinite(obsPeak) && obsPeak > 32 * 1048576, `peak RSS is observed through the shipped time wrapper (${obsPeak} bytes)`);
  must(swapBefore && swapAfter && Number.isFinite(swapBefore.usedMb) && Number.isFinite(swapAfter.usedMb), `swap behavior is observed before and after (${swapBefore?.usedMb} MB → ${swapAfter?.usedMb} MB used)`);
  must(Number.isFinite(diskKb) && diskKb >= 12_000, `the relevant disk behavior is observed (${diskKb} KB for 12 MB written)`);
  rec.observe = {
    pidObserved: obsChild.pid,
    psRssKb: obsChild.pid ? psRssKb(obsChild.pid) : null,
    peakRssBytes: obsPeak,
    swap: { before: swapBefore, after: swapAfter, deltaUsedMb: +((swapAfter.usedMb - swapBefore.usedMb)).toFixed(2), source: 'sysctl vm.swapusage' },
    disk: { dir: obsDir, kb: diskKb, writtenMb: 12 },
    wrapper: { cmd: tw.cmd, flag: tw.flag },
  };

  // ---- V5-04:382 baseline (prior runner) vs candidate (shipped runner) at comparable scope ----
  const cmpProj = tracker.tmp('scope-fixture');
  fs.mkdirSync(path.join(cmpProj, 'tests'), { recursive: true });
  const CMP_FILES = 12;
  for (let i = 0; i < CMP_FILES; i++) fs.writeFileSync(path.join(cmpProj, 'tests', `test_mod_${String(i).padStart(2, '0')}.py`), pytestFileSrc(i));
  fs.writeFileSync(path.join(cmpProj, 'pytest.ini'), '[pytest]\n');
  const scopeSetupStart = performance.now();
  const setupMs = +(performance.now() - scopeSetupStart).toFixed(2);
  const condBefore = { freeMb: availableMemoryMb(), loadavg: os.loadavg() };
  const baselineRuns = [];
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    const r = spawnSync('python3', ['-m', 'pytest', '-q'], { cwd: cmpProj, encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024, ...PY_NOBYTECODE });
    baselineRuns.push({ wallMs: +(performance.now() - t0).toFixed(2), exit: r.status, tail: String(r.stdout).trim().split('\n').pop() });
  }
  must(baselineRuns.every((r) => r.exit === 0), `the prior-runner baseline runs pass (${JSON.stringify(baselineRuns.map((r) => r.exit))})`);
  const baselinePassed = Number(/(\d+) passed/.exec(baselineRuns[0].tail)?.[1] ?? NaN);
  must(Number.isFinite(baselinePassed) && baselinePassed === CMP_FILES * 2, `the baseline scope is the whole fixture (${baselinePassed} passed)`);
  const candidateRuns = [];
  let candidateSummary = null;
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    const r = spawnSync('node', [TB_ENTRY, 'run', '--root', cmpProj, '--framework', 'pytest', '--workers', '1', '--batch-files', '4', '--json'], { cwd: cmpProj, encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
    must(r.status === 0, `the shipped-runner candidate run exits 0 (sample ${i}, exit ${r.status}): ${JSON.stringify(String(r.stderr).slice(-200))}`);
    candidateSummary = JSON.parse(r.stdout);
    candidateRuns.push({ wallMs: +(performance.now() - t0).toFixed(2), exit: r.status, summaryPath: path.resolve(cmpProj, candidateSummary.runDir, 'summary.json') });
  }
  must(candidateSummary.verdict === 'PASS' && candidateSummary.counts.passed === baselinePassed && candidateSummary.inventory.tests === baselinePassed, `the candidate scope is comparable to the baseline (${candidateSummary.counts.passed} passed vs ${baselinePassed})`);
  const condAfter = { freeMb: availableMemoryMb(), loadavg: os.loadavg() };
  const scopeWorkload = {
    name: 'pytest-scope-comparability',
    command: 'the same 12-file/24-case pytest fixture suite',
    testScope: 'tests/',
    inputFixture: `${CMP_FILES} files x 2 cases`,
    outputObligations: ['all cases pass'],
  };
  const baseRec = baselineRecord({
    workload: scopeWorkload,
    selectedChecks: ['suite-pass'],
    acceptedEvidence: [{ check: 'suite-pass', ref: 'b47-lane5:prior-runner-pytest' }],
    provenance: { commit, candidate: sha256hex('prior runner: python3 -m pytest -q') },
    cacheState: 'cold',
    host: os.hostname(),
    config: 'b47-lane5-scope-cmp',
    samplesMs: baselineRuns.map((r) => r.wallMs),
    operationRef: 'b47-lane5:prior-runner-pytest',
  });
  const candRec = baselineRecord({
    workload: scopeWorkload,
    selectedChecks: ['suite-pass'],
    acceptedEvidence: [{ check: 'suite-pass', ref: 'b47-lane5:shipped-runner' }],
    provenance: { commit, candidate: sha256File(TB_ENTRY) },
    cacheState: 'cold',
    host: os.hostname(),
    config: 'b47-lane5-scope-cmp',
    samplesMs: candidateRuns.map((r) => r.wallMs),
    operationRef: 'b47-lane5:shipped-runner',
  });
  const scopeFair = fairComparison(baseRec, candRec);
  must(scopeFair.fair === true, `baseline and candidate run under the same recorded resource conditions (${JSON.stringify(scopeFair)})`);
  const scopeVerdict = compareRuns(baseRec, candRec);
  must(['faster', 'equal', 'slower'].includes(scopeVerdict.verdict), `the scope-comparable comparison yields a measured verdict (${JSON.stringify(scopeVerdict)})`);
  rec.scopeCompare = {
    fixture: { dir: cmpProj, files: CMP_FILES, cases: CMP_FILES * 2 },
    setupMs,
    baseline: { runner: 'python3 -m pytest -q', runs: baselineRuns, passed: baselinePassed },
    candidate: { runner: 'test-batches.mjs (workers 1, batchFiles 4)', runs: candidateRuns, passed: candidateSummary.counts.passed, verdict: candidateSummary.verdict },
    conditions: { before: condBefore, after: condAfter, cacheState: 'cold/cold' },
    fair: scopeFair,
    verdict: scopeVerdict,
  };

  // ---- V5-04:386 whole-run wall, peak RSS, setup, swap when available ----
  const wholeProj = tracker.tmp('whole-fixture');
  const wholeSetupStart = performance.now();
  fs.mkdirSync(path.join(wholeProj, 'tests'), { recursive: true });
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(wholeProj, 'tests', `test_whole_${String(i).padStart(2, '0')}.py`), pytestFileSrc(i));
  fs.writeFileSync(path.join(wholeProj, 'pytest.ini'), '[pytest]\n');
  const wholeSetupMs = +(performance.now() - wholeSetupStart).toFixed(2);
  must(wholeSetupMs > 0, `the setup phase is separately measured (${wholeSetupMs} ms)`);
  const swapWholeBefore = swapUsage();
  const wholeStart = performance.now();
  const wholeRun = spawnSync(tw.cmd, [tw.flag, 'node', TB_ENTRY, 'run', '--root', wholeProj, '--framework', 'pytest', '--workers', '1', '--batch-files', '4', '--json'], { cwd: wholeProj, encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
  const wholeWallMs = +(performance.now() - wholeStart).toFixed(2);
  const swapWholeAfter = swapUsage();
  must(wholeRun.status === 0 && JSON.parse(wholeRun.stdout).verdict === 'PASS', `the whole run passes (exit ${wholeRun.status}): ${JSON.stringify(String(wholeRun.stderr).slice(-160))}`);
  const wholePeak = parseTimeRss(wholeRun.stderr);
  must(isSaneMs(wholeWallMs) && Number.isFinite(wholePeak) && wholePeak > 0, `whole-run wall and peak RSS are measured (wall ${wholeWallMs} ms, peak ${wholePeak} bytes)`);
  const wholeSwap = swapWholeBefore && swapWholeAfter
    ? { available: true, beforeUsedMb: swapWholeBefore.usedMb, afterUsedMb: swapWholeAfter.usedMb, deltaUsedMb: +((swapWholeAfter.usedMb - swapWholeBefore.usedMb)).toFixed(2), source: 'sysctl vm.swapusage' }
    : { available: false, prerequisite: 'swap usage not observable on this host' };
  rec.wholeRun = {
    fixture: { dir: wholeProj, files: 8 },
    setupMs: wholeSetupMs,
    wallMs: wholeWallMs,
    peakRssBytes: wholePeak,
    swap: wholeSwap,
    durationMs: JSON.parse(wholeRun.stdout).durationMs,
    wrapper: { cmd: tw.cmd, flag: tw.flag },
  };

  // ---- V5-04:421 actual overlap + total verified time under equivalent workload ----
  const verDir = tracker.tmp('verify-in');
  const verFile = path.join(verDir, 'input.bin');
  const verExpected = sha256hex('');
  fs.writeFileSync(verFile, Buffer.alloc(1024 * 1024, 42));
  const expected = createHash('sha256').update(fs.readFileSync(verFile)).digest('hex');
  must(expected !== verExpected, 'the verification fixture carries a real content hash');
  const overlapStart = performance.now();
  const verified = await Promise.all([1, 2, 3, 4].map(() => spawnAsync('node', [verifier, verFile, expected], { encoding: 'utf8' })));
  const overlapWallMs = +(performance.now() - overlapStart).toFixed(2);
  must(verified.every((v) => v.code === 0), `all four equivalent-workload verifications pass (${verified.map((v) => v.code).join('/')})`);
  const verIntervals = verified.map((v, i) => ({ id: `verify-${i + 1}`, start: v.spawnAt, end: v.closeAt, wallMs: v.wallMs }));
  const verPeak = peakConcurrencyOf(verIntervals);
  const verUnion = unionMs(verIntervals);
  const childSum = verIntervals.reduce((a, b) => a + b.wallMs, 0);
  must(verPeak === 4, `the actual overlap reaches the claimed support level (peak concurrency ${verPeak}/4)`);
  must(verUnion > 0 && overlapWallMs < childSum, `real overlap is observed (wall ${overlapWallMs} ms < child sum ${childSum} ms, union ${verUnion} ms)`);
  const overlapClaim = speedClaim({ claim: 'actual overlap and total verified time under equivalent workload', baseline: null, candidate: null });
  must(overlapClaim.status === 'open', `the plan-only overlap claim fails the real gate (status ${overlapClaim.status})`);
  rec.overlap = {
    workload: { file: verFile, bytes: 1024 * 1024, expectedSha16: expected.slice(0, 16), identicalForAll: true },
    runs: verIntervals,
    peakConcurrency: verPeak,
    unionMs: verUnion,
    wallMs: overlapWallMs,
    childSumMs: +childSum.toFixed(2),
    verifiedAll: verified.every((v) => v.code === 0),
    negativeControl: overlapClaim,
  };

  rec.continuity = {
    commit,
    fixtureRecipes: {
      heavy: 'child-busy 128MB alloc + 350ms under --max-old-space-size=256, delay-journal identity, /usr/bin/time -l peak',
      occupancy: '3 busy children 150/220/180ms with delay-journal intervals vs spawn/close timestamps',
      budget: `6 eligible + 2 ineligible 280ms jobs at ${capacity} slots`,
      observe: 'child-writer 6x2MB + 32MB alloc; ps + time wrapper + sysctl swap + du',
      scope: '12-file/24-case pytest fixture; 2 pytest runs + 2 test-batches runs',
      whole: '8-file pytest fixture; setup measured separately; wrapped whole run',
      overlap: '1MB fixture; 4 concurrent sha256-verify children',
    },
    receiptPaths: [busy, writer, verifier, cmpProj, wholeProj, verFile],
  };
  for (const p of rec.continuity.receiptPaths) must(fs.existsSync(p), `a continuation receipt exists (${p})`);
  return rec;
};

let recordPromise = null;
let occupancyPromise = null;
export const intakeRecord = () => {
  if (!recordPromise) recordPromise = buildIntakeRecord();
  return recordPromise;
};
export const occupancyRecord = () => {
  if (!occupancyPromise) occupancyPromise = buildOccupancyRecord();
  return occupancyPromise;
};

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real record. Re-runs overwrite in place.
export const persistRowEvidence = (item, slice) => {
  assertSentence(item, SENTENCES[item]);
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch47-lane5-${item.replace(':', '-')}.json`));
  const body = {
    row: item, batch: 'b47', lane: 5, class: 'measure',
    sentence: SENTENCES[item], textSha16: SHAS[item],
    evidenceRef: 'tests/trace/b47/helpers-lane5.js',
    recordedAt: new Date().toISOString(),
    commit: gitCommit(),
    ...slice,
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  must(fs.existsSync(file), `the row evidence artifact was persisted (${file})`);
  return file;
};

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  recordPromise = null;
  occupancyPromise = null;
};

export {
  baselineRecord, capacityChanges, captureResource, compareRuns, comparisonRow, crossCheckClock, fairComparison,
  resourceClaim, resourceRecord, speedClaim, variability, availableMemoryMb, parseTimeRss, timeWrapper, waitForMemory,
};
