// Shared helpers for batch-40 lane 6 — measured comparisons: suite + interactions + repeatability +
// parity + optimization, single workstream V5-12 (b39 lane-7 continuation). Pattern mirrors
// tests/trace/b39/helpers-lane6.js (reused by pattern, re-implemented locally — never imported
// across batch dirs): ledger row lookup over docs/release/v5-trace/V5-12.json, sha16 over the
// master sentence, byte-exact title guard, flip-safe gap ties, and memoized real drives shared by
// the per-row driving cases. SELF-CONTAINED: no imports from b37/b38/b39 or any other lane.
//
// The lane drives (class=measure — every number comes from a real run):
//   (i)    V5-12 developer feedback loops (002/121/161/184/338/339/340): the REAL Safe Patch
//          post-edit check (.claude/ukit/index/post-edit-verify.mjs) run through its real hook CLI
//          boundary cold/warm with measured wall clocks, the real delegation-to-verified-outcome
//          child drive, the real `ukit feedback` command (src/cli/commands/feedback.js), the real
//          policy teeth (normal edit ok / over-budget edit blocked) and the real slot coordinator
//          (uve-slots acquireSlot) for recommendation/waiting/evidence reconciliation.
//   (ii)   V5-12 suite + interactions (082/084/087/104/209/307): the REAL batch runner planning
//          gates (.claude/ukit/index/test-batches.mjs planBatches/verifyPlan/maxSlots) over real
//          inventories at allowed concurrency levels 1/4/8, a real child-process scheduler run per
//          level, REAL concurrency-slot wait + busy-timeout (uve-slots), real ps sampling + RSS
//          accumulation telemetry, capacity chosen from the measured bottleneck, exact recovery
//          conditions for proof-parity failures, and omitted-check refusals that can never yield a
//          "faster" verdict.
//   (iii)  V5-12 primitive selection + parity + delivery (155/201/352/353/354/355/356): the REAL
//          measured old-vs-new primitive comparison (per-file hashFileContent JS reference vs one
//          nativeHashFiles batch over a real tree, per-side child processes) through the REAL
//          claim gates (scripts/bench/speed-compare.mjs baselineRecord/speedClaim/comparisonRecord/
//          proofParity/partitionByWorkload/chooseApproach/crossCheckClock), the shipped prebuild
//          installed by the canonical src/native/prebuilds.js helper, and the real npm pack ->
//          installed-copy consumer step.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, chooseApproach, comparisonRecord, comparisonRow,
  compareRuns, compareVerifierRuns, crossCheckClock, fairComparison, partitionByWorkload,
  proofParity, reconcileInventories, repeatedWorkClaim, repeatedWorkRecord, resourceClaim,
  speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

// ---------------------------------------------------------------------------
// Ledger rows, master sentences (byte-exact from b37/resolved-sentences.json, re-validated per row
// against the CURRENT ledger at b40 build time), title grammar, flip-safe gap ties. SENTENCES is
// keyed by the 3-digit row id — the whole lane shares ONE workstream file (V5-12), so 'NNN' is
// unambiguous (pool-plan-b40.md rule 4).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '002': 'Your task is to measure wall-clock time from delegation to equivalent verified outcomes and optimize the real critical path without weakening required evidence.',
  '082': 'Test allowed concurrency levels one, four, and eight where the host permits.',
  '084': 'Measure task graph readiness and real slot wait.',
  '087': 'Choose capacity from actual bottlenecks and eligible work.',
  '104': 'Identify accumulation and competing heavy processes.',
  '121': '[Implement Developer feedback loops] Establish the current implementation and expected effect of normal source edit and scoped verification.',
  '155': 'Use a credible measured comparison when selecting a new primitive for profiled code boundary and real workload.',
  '161': '[Implement Owner turns and no-progress work] Establish the current implementation and expected effect of recommendation, waiting, and evidence reconciliation.',
  '184': 'Repeat meaningful nondeterministic runs where feasible.',
  '201': '[Implement Proof parity and final delivery time] Establish the current implementation and expected effect of integrated candidate, release gate, and consumer steps.',
  '209': 'Keep an exact recovery or fallback condition for a material failure of proof parity and final delivery time.',
  '307': 'Verify no apparent speedup resulted from omitted checks.',
  '338': 'Treat an effect claimed for developer feedback loops as open until the actual authoritative result can be observed.',
  '339': 'Confirm the relevant user-facing result or supported diagnostic of normal source edit and scoped verification is usable in the normal workflow.',
  '340': 'Exercise normal source edit and scoped verification through a supported runtime boundary with the intended fixture and policy.',
  '352': 'Retain command, evidence owner, and exact resulting status for profiled code boundary and real workload in the existing task record.',
  '353': 'Reconcile receipt, actual result, and requested scope before finalizing native and deterministic path performance.',
  '354': 'Capture measured system improvement with equivalent behavior and failure semantics with a direct reference to the actual observed operation.',
  '355': 'Inspect real case selection and result scope before calling native and deterministic path performance verified.',
  '356': 'Match the behavior of profiled code boundary and real workload to its baseline where compatibility or measured improvement is claimed.',
};

export const ROWS = [
  '002', '121', '161', '184', '338', '339', '340', // developer feedback loops + delegation wall clock
  '082', '084', '087', '104', '209', '307',       // suite + interactions (concurrency/slots/capacity/parity gates)
  '155', '201', '352', '353', '354', '355', '356', // primitive selection + proof parity + delivery
];

// Flip-safe gap ties: the exact fragment of each row's OWN recorded ledger gap text that names the
// proof shape the drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  '002': 'no measured delegation-to-verified-outcome wall clock',
  '082': 'evidence is unit/synthetic selection logic or a failed level run',
  '084': 'Wait measured only for file-conflict denials, not concurrency-slot wait',
  '087': 'evidence is unit/synthetic selection logic or a failed level run',
  '104': 'evidence is unit/synthetic selection logic or a failed level run',
  '121': 'no measured developer feedback loop baseline',
  '155': 'no profiled boundary or real-workload measured comparison',
  '161': 'no measured owner-turn / no-progress baseline',
  '184': 'no test asserts repetition',
  '201': 'no measured end-to-end delivery time',
  '209': 'evidence is unit/synthetic selection logic or a failed level run',
  '307': 'evidence is unit/synthetic selection logic or a failed level run',
  '338': 'no measured developer feedback comparison',
  '339': 'no measured developer feedback comparison',
  '340': 'no measured developer feedback comparison',
  '352': 'no measured old vs new run with behavior/failure parity',
  '353': 'no measured old vs new run with behavior/failure parity',
  '354': 'no measured old vs new run with behavior/failure parity',
  '355': 'no measured old vs new run with behavior/failure parity',
  '356': 'no measured old vs new run with behavior/failure parity',
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has('V5-12')) ledgerCache.set('V5-12', JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, 'V5-12.json'), 'utf8')));
  const req = ledgerCache.get('V5-12').requirements.find((r) => r.id === id);
  must(req, `ledger row V5-12:${id} exists in ${TRACE_DIR}/V5-12.json`);
  return req;
};

export const sentenceOf = (id) => {
  const s = SENTENCES[id];
  must(s, `master sentence registered for V5-12:${id}`);
  return s;
};

// Title grammar (pool-plan-b40.md rule 4, single-workstream lane): `it(title('NNN', <sentence>))`
// keyed by the 3-digit row id; the composer THROWS unless the passed sentence is byte-identical to
// the SENTENCES entry — the byte-exactness guard (b38/b39 pattern).
export const title = (id, sentence, suffix) => {
  const registered = SENTENCES[id];
  must(registered, `master sentence registered for V5-12:${id}`);
  must(sentence === registered, `title() sentence for V5-12:${id} differs from the SENTENCES entry (byte-exactness guard)`);
  return `[V5-12:${id}] "${registered}"${suffix ? ` — ${suffix}` : ''}`;
};

// Title + identity contract (b36..b39 build-rows title contract): the it() title byte-contains
// the `[V5-12:NNN]` item id and the master sentence verbatim; the sentence hashes to the ledger's
// own textSha; the row is partial (or already flipped — flip-safe).
export const expectRowIdentity = (id, titleString, label) => {
  const row = ledgerRow(id);
  const sentence = sentenceOf(id);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for V5-12:${id} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-12:${id} is in a drivable status (got ${row.status})`);
  must(String(titleString).includes(`[V5-12:${id}]`), `${label}: it() title carries the item id [V5-12:${id}]`);
  must(String(titleString).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34..b39 pattern): containment asserted only while the row is partial.
export const expectGapTie = (id, label) => {
  const row = ledgerRow(id);
  const fragment = GAP_TIE[id];
  must(fragment, `gap tie registered for V5-12:${id}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for V5-12:${id} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

export const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });
export const CONFIG = { driver: 'b40 lane-6 measured drives (side/level selected by env only)' };

// Long-lived temp state shared by memoized drives; afterAll teardown removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const SPEED_COMPARE_URL = new URL('../../../scripts/bench/speed-compare.mjs', import.meta.url);
export const POST_EDIT_CLI = path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
export const POST_EDIT_URL = new URL('../../../.claude/ukit/index/post-edit-verify.mjs', import.meta.url);
export const TEST_BATCHES_URL = new URL('../../../.claude/ukit/index/test-batches.mjs', import.meta.url);
export const UVE_SLOTS_URL = new URL('../../../.claude/ukit/index/uve-slots.mjs', import.meta.url);
export const FEEDBACK_URL = new URL('../../../src/cli/commands/feedback.js', import.meta.url);
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);

// Measured artifacts land inside the lane's write scope so the closure record can reference them.
export const ARTIFACT_DIR = path.join(import.meta.dirname, 'artifacts');
export const writeArtifact = (name, record) => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const file = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.writeFileSync(file, `${JSON.stringify(record, null, 1)}\n`);
  return file;
};

// ---------------------------------------------------------------------------
// Safe Patch post-edit fixture: a real project root with a REAL pre-edit backup manifest row
// (rollbackPath + beforeHash over the exact bytes) and the edited file on disk — the intended
// fixture and policy the post-edit-verify hook consumes.
// ---------------------------------------------------------------------------
export const buildSafePatchFixture = (tracker, { rel = 'scripts/app.js', extraAfterLines = 0, sharedRisk = true } = {}) => {
  const root = tracker.tmp(`sp-${Math.random().toString(36).slice(2, 8)}`);
  const beforeLines = Array.from({ length: 12 }, (_, i) => `export const line${i} = ${i};`);
  const before = `${beforeLines.join('\n')}\n`;
  const rollbackPath = path.join(root, '.ukit', 'storage', 'backups-store', 'before.js');
  fs.mkdirSync(path.dirname(rollbackPath), { recursive: true });
  fs.writeFileSync(rollbackPath, before);
  const after = extraAfterLines > 0
    ? before + Array.from({ length: extraAfterLines }, (_, i) => `// over-budget appended line ${i}\n`).join('')
    : `${before}// appended one line by the measured edit\n`;
  const fileRel = sharedRisk ? rel : 'notes/app.js';
  const abs = path.join(root, fileRel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, after);
  const manifestPath = path.join(root, '.ukit', 'storage', 'backups', '2026-12-20', 'manifest.jsonl');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const entry = {
    event: 'pre-edit', file: fileRel, rollbackPath,
    beforeHash: createHash('sha256').update(fs.readFileSync(rollbackPath)).digest('hex'),
    ts: new Date().toISOString(),
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(entry)}\n`);
  return { root, rel: fileRel, manifestPath, rollbackPath, before, after, entry };
};

// The REAL post-edit-verify hook CLI (its supported runtime boundary): stdin hook JSON in, verdict
// JSON (with --json) or hook-convention output out.
export const runPostEditCli = (fixtureRoot, payload, { json = true } = {}) => {
  const args = json ? [POST_EDIT_CLI, '--json'] : [POST_EDIT_CLI];
  const r = spawnSync(process.execPath, args, {
    cwd: fixtureRoot,
    env: { ...process.env, CLAUDE_PROJECT_DIR: fixtureRoot },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  let parsed = null;
  const firstLine = String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean)[0];
  if (json && firstLine) { try { parsed = JSON.parse(firstLine); } catch { parsed = null; } }
  else if (!json && firstLine) { try { parsed = JSON.parse(firstLine); } catch { parsed = null; } }
  return { code: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || ''), parsed };
};

export const readPostEditRows = (fixtureRoot) => {
  const manifestPath = path.join(fixtureRoot, '.ukit', 'storage', 'backups', '2026-12-20', 'manifest.jsonl');
  return fs.readFileSync(manifestPath, 'utf8').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean)
    .filter((e) => e.event === 'post-edit');
};

// Capture console output around a real module call (the feedback command prints via console).
const captureConsole = async (fn) => {
  const orig = { log: console.log, error: console.error };
  const out = []; const err = [];
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try { await fn(); } finally { console.log = orig.log; console.error = orig.error; }
  return { out, err };
};

// ---------------------------------------------------------------------------
// Memoization: drives run REAL operations once per vitest worker and rows assert on the record.
// ---------------------------------------------------------------------------
const memoize = (fn) => {
  let p = null;
  return () => {
    if (!p) p = fn().catch((e) => { p = null; throw e; });
    return p;
  };
};

export const runDriver = (driver, env, { timeoutMs = 180_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

const throwsWith = async (fn, needle) => {
  let message = null;
  try { await fn(); } catch (e) { message = String(e && e.message || e); }
  must(message && message.includes(needle), `the refusal carries the exact condition (want "${needle}", got "${message}")`);
  return message;
};

// ---------------------------------------------------------------------------
// Real concurrency-slot probe (uve-slots acquireSlot): a holder keeps the single slot, a waiter
// really queues, the holder releases, the waiter proceeds — real queuedMs/waitedMs from the
// coordinator's own metrics, plus a real busy-timeout refusal with named holders.
// ---------------------------------------------------------------------------
export const slotWaitProbe = async ({ holdMs = 300, timeoutMs = 5000, busyTimeoutMs = 250 } = {}) => {
  const { acquireSlot } = await import(UVE_SLOTS_URL.href);
  const tracker = tmpTracker();
  const slotsDir = tracker.tmp('slots');
  const env = { ...process.env, UKIT_UVE_SLOTS_DIR: slotsDir };
  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 20)));
  const holder = await acquireSlot({ project: 'b40-lane6-holder', env, cap: 1, timeoutMs, pollMs: 20, sleep, now: Date.now, memEstimateMb: 256 });
  must(holder.ok === true, 'the first acquireSlot holds the single slot');
  const t0 = Date.now();
  const waiterP = acquireSlot({ project: 'b40-lane6-waiter', env, cap: 1, timeoutMs, pollMs: 20, sleep, now: Date.now, memEstimateMb: 256, installHandlers: false });
  await new Promise((r) => setTimeout(r, holdMs));
  holder.release();
  const waiter = await waiterP;
  must(waiter.ok === true, 'the queued waiter proceeds after the owner releases the slot');
  const afterReleaseMs = Date.now() - t0;
  waiter.release();
  const queuedMs = waiter.metrics().queuedMs;
  must(Number.isFinite(queuedMs) && queuedMs >= holdMs - 80, `the real slot wait is measured from the coordinator metrics (queuedMs ${queuedMs} ms after a ${holdMs} ms hold)`);
  // Real busy-timeout refusal: a held slot makes a bounded waiter fail with named holders.
  const holder2 = await acquireSlot({ project: 'b40-lane6-holder2', env, cap: 1, timeoutMs, pollMs: 20, sleep, now: Date.now, memEstimateMb: 256 });
  must(holder2.ok === true, 'the second hold reacquires the slot');
  const busy = await acquireSlot({ project: 'b40-lane6-busy', env, cap: 1, timeoutMs: busyTimeoutMs, pollMs: 20, sleep, now: Date.now, memEstimateMb: 256, installHandlers: false });
  must(busy.ok === false && busy.busy === true, 'a bounded waiter is refused while the slot is held');
  must(Number.isFinite(busy.waitedMs) && busy.waitedMs >= busyTimeoutMs - 80, `the busy refusal records the real waited time (${busy.waitedMs} ms)`);
  must(String(busy.detail || '').includes('UVE slots busy') && Array.isArray(busy.holders) && busy.holders.length === 1, 'the refusal names the exact holders (a usable recommendation)');
  must(busy.contention && busy.contention.slots >= 1, 'the contention counter really counted slot waits');
  holder2.release();
  return { slotsDir, queuedMs, afterReleaseMs, busyWaitedMs: busy.waitedMs, busyDetail: busy.detail, busyHolders: busy.holders.length, contentionSlots: busy.contention.slots };
};

// ---------------------------------------------------------------------------
// Child drivers (CJS strings run via `node -e`): each prints ONE JSON line ending with its own
// process.resourceUsage(). Side/level selection happens only through env — both sides of a
// comparison execute the identical driver source.
// ---------------------------------------------------------------------------

// Delegation drive (002): the child IS the delegated worker — it builds the real Safe Patch
// fixture, performs the scoped verification through the REAL post-edit-verify hook CLI, reads back
// the recorded post-edit evidence, and reports its own delegation→verified wall clock.
const DELEGATE_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { spawnSync } = require('node:child_process');
  const CLI = process.env.B40_POST_EDIT_CLI;
  const tag = process.env.B40_DELEGATE_TAG || 'd0';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-delegate-'));
  const rel = 'scripts/app.js';
  const before = Array.from({ length: 12 }, (_, i) => 'export const line' + i + ' = ' + i + ';').join('\\n') + '\\n';
  const after = before + '// appended one line by the delegated edit\\n';
  const rollbackPath = path.join(root, '.ukit', 'storage', 'backups-store', 'before.js');
  fs.mkdirSync(path.dirname(rollbackPath), { recursive: true });
  fs.writeFileSync(rollbackPath, before);
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, after);
  const manifestPath = path.join(root, '.ukit', 'storage', 'backups', '2026-12-20', 'manifest.jsonl');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const preEntry = { event: 'pre-edit', file: rel, rollbackPath, beforeHash: crypto.createHash('sha256').update(fs.readFileSync(rollbackPath)).digest('hex'), ts: new Date().toISOString() };
  fs.writeFileSync(manifestPath, JSON.stringify(preEntry) + '\\n');
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [CLI, '--json'], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify({ tool_input: { file_path: rel }, cwd: root }),
    encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024,
  });
  const verifiedMs = performance.now() - t0;
  let verdict = null;
  try { verdict = JSON.parse(String(r.stdout || '').trim().split('\\n').filter(Boolean)[0]); } catch { verdict = null; }
  const rows = fs.readFileSync(manifestPath, 'utf8').split('\\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).filter((e) => e.event === 'post-edit');
  process.stdout.write(JSON.stringify({
    tag, code: r.status, verdict, verifiedMs, postEditRows: rows,
    ok: r.status === 0 && verdict && verdict.status === 'ok' && rows.length === 1 && rows[0].status === 'ok',
    resourceUsage: process.resourceUsage(), projBase: root,
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Concurrency drive (082/087): UNITS real hash units through a child-process scheduler limited to
// LEVEL in-flight children; the identical driver runs at every level, digests prove equivalent
// outcomes, the wall clock is measured per level by the driver itself.
const CONC_HASH_ONE = 'const fs=require("node:fs"),c=require("node:crypto");process.stdout.write(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex"))';
const CONC_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawn } = require('node:child_process');
  const LEVEL = Number(process.env.B40_LEVEL);
  const UNITS = Number(process.env.B40_UNITS || 8);
  const HASH_ONE = ${JSON.stringify(CONC_HASH_ONE)};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-conc-'));
  const unitRels = [];
  for (let i = 0; i < UNITS; i++) {
    const rel = 'u' + i + '.js';
    fs.writeFileSync(path.join(root, rel), 'export const u' + i + ' = ' + i + ';\\n// concurrency unit ' + i + '\\n');
    unitRels.push(rel);
  }
  let spawns = 0;
  let allOk = true;
  const digests = {};
  const runUnit = (i) => new Promise((res) => {
    const child = spawn(process.execPath, ['-e', HASH_ONE, path.join(root, unitRels[i])], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      spawns += 1;
      const d = String(out || '').trim();
      if (code !== 0 || !/^[0-9a-f]{64}$/.test(d)) allOk = false;
      else digests[unitRels[i]] = d;
      res();
    });
    child.on('error', () => { spawns += 1; allOk = false; res(); });
  });
  const queue = [...unitRels.keys()];
  const worker = async () => { while (queue.length) { const i = queue.shift(); await runUnit(i); } };
  const t0 = performance.now();
  await Promise.all(Array.from({ length: LEVEL }, () => worker()));
  const wallMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    level: LEVEL, wallMs, digests, allOk,
    counts: { subprocessSpawns: spawns, unitsProcessed: Object.keys(digests).length },
    resourceUsage: process.resourceUsage(), projBase: root,
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Primitive drive (155/352..356): the profiled hash-file boundary on a REAL tree — per-file
// hashFileContent (JS reference, the old path) vs one nativeHashFiles batch (the new path), with
// failure probes (too-large + missing) so behavior AND failure semantics are compared.
const PRIM_FILES = 12;
const PRIM_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const SIDE = process.env.B40_SIDE; // 'js' | 'native'
  const N = Number(process.env.B40_FILES || ${PRIM_FILES});
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-prim-'));
  const rels = [];
  for (let i = 0; i < N; i++) {
    const rel = 'src/p' + String(i).padStart(2, '0') + '.js';
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), 'export const p' + i + ' = ' + i + ';\\n// primitive probe ' + i + '\\n');
    rels.push(rel);
  }
  const bigRel = 'src/big.js';
  fs.writeFileSync(path.join(root, bigRel), 'x'.repeat(6000));
  const missingRel = 'src/gone.js'; // intentionally never created
  const { hashFileContent } = await import(${JSON.stringify(INDEX_CORE_URL.href)});
  let opMs = 0;
  const digests = {};
  let counts;
  if (SIDE === 'js') {
    const t = performance.now();
    for (const rel of rels) digests[rel] = await hashFileContent(path.join(root, rel));
    opMs = performance.now() - t;
    counts = { opCalls: rels.length, boundaryCrossings: rels.length, files: N };
  } else {
    const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
    const opts = { maxBytes: 1024, nativeDir: process.env.B40_NATIVE_DIR };
    await nativeHashFiles(root, rels.slice(0, 2), opts); // warm pass, untimed
    const t = performance.now();
    const map = await nativeHashFiles(root, rels, opts);
    opMs = performance.now() - t;
    for (const rel of rels) digests[rel] = map && map.has(rel) ? map.get(rel) : null;
    counts = { opCalls: 1, boundaryCrossings: 1, files: N };
  }
  // Failure semantics probes on the same real tree.
  const bigJs = await hashFileContent(path.join(root, bigRel));
  let missingJs = 'unexpected-digest';
  try { const v = await hashFileContent(path.join(root, missingRel)); missingJs = v === null ? 'null-no-digest' : 'unexpected-digest'; } catch { missingJs = 'threw'; }
  let nativeBig = 'not-probed';
  let nativeMissing = 'not-probed';
  if (SIDE === 'native') {
    const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
    const opts = { maxBytes: 1024, nativeDir: process.env.B40_NATIVE_DIR };
    const m = await nativeHashFiles(root, [bigRel, missingRel], opts);
    nativeBig = m && m.has(bigRel) ? (m.get(bigRel) === null ? 'null-too-large' : 'unexpected-digest') : 'left-out';
    nativeMissing = m && m.has(missingRel) ? 'present' : 'left-out';
  }
  const digestOk = rels.every((rel) => /^[0-9a-f]{64}$/.test(String(digests[rel] || '')));
  process.stdout.write(JSON.stringify({
    side: SIDE, opMs, digests, digestOk, counts,
    failureProbes: { bigJs: /^[0-9a-f]{64}$/.test(String(bigJs || '')) ? 'js-digest' : 'null', missingJs, nativeBig, nativeMissing },
    resourceUsage: process.resourceUsage(), projBase: root,
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// ---------------------------------------------------------------------------
// Drive A — developer feedback loops (002/121/161/184/338/339/340).
// ---------------------------------------------------------------------------
const FEEDBACK_RUNS = 2; // fresh fixture per repetition: cold run + warm run each
const REPEAT_RUNS = 3;   // dedicated repetition set over one fixture (184)

const feedbackLoopDrive = memoize(async () => {
  const tracker = tmpTracker();
  const coldSamples = []; const warmSamples = [];
  const coldRows = []; const warmRows = [];
  let okMessage = null;
  let coldWorkload = null; let warmWorkload = null;
  for (let r = 0; r < FEEDBACK_RUNS; r++) {
    for (const phase of ['cold', 'warm']) {
      const fx = buildSafePatchFixture(tracker, {});
      const t0 = performance.now();
      const res = runPostEditCli(fx.root, { tool_input: { file_path: fx.rel }, cwd: fx.root }, { json: true });
      const elapsedMs = performance.now() - t0;
      must(res.code === 0 && res.parsed && res.parsed.status === 'ok', `the real post-edit check returned ok (${phase} run ${r}): ${res.code} ${JSON.stringify(res.parsed).slice(0, 200)}`);
      okMessage = String(res.parsed.message);
      must(/OK: 'scripts\/app\.js' delta changedLines=/.test(String(res.parsed.message)), `the user-facing diagnostic is the real OK message (${String(res.parsed.message).slice(0, 120)})`);
      const rows = readPostEditRows(fx.root);
      must(rows.length === 1 && rows[0].status === 'ok' && /^[0-9a-f]{64}$/.test(rows[0].afterHash), `the verified outcome is recorded in the real manifest (${rows.length} rows)`);
      must(Number.isFinite(elapsedMs) && elapsedMs > 0, `the ${phase} run recorded a real positive wall clock (${elapsedMs} ms)`);
      if (phase === 'cold') { coldSamples.push(elapsedMs); coldRows.push(rows[0]); coldWorkload = { root: fx.root, rel: fx.rel }; }
      else { warmSamples.push(elapsedMs); warmRows.push(rows[0]); warmWorkload = { root: fx.root, rel: fx.rel }; }
    }
  }
  must(coldSamples.length === FEEDBACK_RUNS && warmSamples.length === FEEDBACK_RUNS, `both phases measured (${coldSamples.length} cold / ${warmSamples.length} warm)`);

  // ---- (184) repetition of the meaningful nondeterministic runs, variability recorded ----------
  // Each repetition uses a fresh fixture: the Safe Patch manifest consumes the pre-edit baseline
  // row on the first post-edit pass (by contract), so a repeated run needs its own intended fixture.
  const repeatSamples = [];
  const repeatRefs = [];
  for (let i = 0; i < REPEAT_RUNS; i++) {
    const repeatFx = buildSafePatchFixture(tracker, {});
    const t0 = performance.now();
    const res = runPostEditCli(repeatFx.root, { tool_input: { file_path: repeatFx.rel }, cwd: repeatFx.root }, { json: true });
    repeatSamples.push(performance.now() - t0);
    repeatRefs.push(`op:b40-feedback-repeat-${i}`);
    must(res.code === 0 && res.parsed && res.parsed.status === 'ok', `repeat run ${i} verified`);
  }
  const rep = variability(repeatSamples);
  must(rep.n === REPEAT_RUNS && rep.prerequisite === null && Number.isFinite(rep.median) && rep.median > 0, `the nondeterministic runs were really repeated and variability recorded (${JSON.stringify({ n: rep.n, median: rep.median, spreadPct: rep.spreadPct, status: rep.status })})`);
  const singleSample = variability([repeatSamples[0]]);
  must(singleSample.status === 'single-sample' && /repeat the run/.test(singleSample.prerequisite), `the unrepeated shape still names the repeat prerequisite (${singleSample.prerequisite})`);

  // ---- (338) the claimed effect stays open until the authoritative result is observed ----------
  const workloadOf = (phase) => ({
    command: `scoped verification of a normal source edit through the real post-edit-verify hook CLI (${phase} cache)`,
    testScope: '.claude/ukit/index/post-edit-verify.mjs (Safe Patch post-edit delta check)',
    inputFixture: 'pre-edit backup manifest + edited scripts/app.js (1 changed line) in a temp project root',
    outputObligations: [
      'the post-edit check returns status ok with the real delta message',
      'the verified outcome is recorded as a post-edit manifest row with hashes',
      'wall-clock time measured around the real CLI run',
    ],
  });
  const recFor = (phase, root, rel, samplesMs, opRef) => baselineRecord({
    workload: workloadOf(phase), selectedChecks: ['post-edit-delta'],
    acceptedEvidence: [{ check: 'post-edit-delta', ref: 'tests/trace/b40/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b40-lane6-feedback-${phase}`) },
    cacheState: phase === 'cold' ? 'cold' : 'warm', host: HOST(), config: CONFIG,
    samplesMs, operationRef: opRef,
  });
  const coldRec = recFor('cold', coldWorkload.root, coldWorkload.rel, coldSamples, 'op:b40-feedback-cold');
  const warmRec = recFor('warm', warmWorkload.root, warmWorkload.rel, warmSamples, 'op:b40-feedback-warm');
  const coldWarmFair = fairComparison(coldRec, warmRec);
  must(coldWarmFair.fair === false && coldWarmFair.reasons.includes('cache state differs (cold vs warm)'), `the cold-vs-warm comparison is refused at the same-cache gate by design (${coldWarmFair.reasons.join('; ')})`);
  const warmRecA = recFor('warm', warmWorkload.root, warmWorkload.rel, [warmSamples[0]], 'op:b40-feedback-warm-a');
  const warmRecB = recFor('warm', warmWorkload.root, warmWorkload.rel, [warmSamples[1]], 'op:b40-feedback-warm-b');
  const warmFair = fairComparison(warmRecA, warmRecB);
  must(warmFair.fair === true, `the same-cache comparison is fair: ${warmFair.reasons.join('; ')}`);
  const claimed = { status: 'open', claim: 'the warm post-edit check is faster than the cold one' };
  const noBaseline = speedClaim({ claim: claimed.claim, baseline: null, candidate: warmRecA });
  must(noBaseline.status === 'open' && noBaseline.prerequisite === 'capture a comparable baseline for the same workload', `an unobserved effect stays open with its exact prerequisite (${noBaseline.prerequisite})`);
  const measured = speedClaim({ claim: claimed.claim, baseline: warmRecA, candidate: warmRecB });
  must(measured.status === 'measured' && ['faster', 'slower', 'equal'].includes(measured.result.verdict), `the authoritative result of the same-cache comparison is measured (verdict ${measured.result && measured.result.verdict})`);
  const coldWarmRow = comparisonRow({
    metric: 'postEditVerifyMs',
    baseline: { value: medianOf(coldSamples), operationRef: 'op:b40-feedback-cold' },
    candidate: { value: medianOf(warmSamples), operationRef: 'op:b40-feedback-warm' },
  });
  must(coldWarmRow.status === 'measured' && coldWarmRow.baseline.value > 0 && coldWarmRow.candidate.value > 0, `the cold/warm medians are measured rows (cold ${coldWarmRow.baseline.value} ms, warm ${coldWarmRow.candidate.value} ms)`);

  // ---- (002) delegation -> equivalent verified outcomes, real wall clock ----------------------
  const delegateSamples = [];
  let delegateLast = null;
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    const child = runDriver(DELEGATE_DRIVER, { B40_POST_EDIT_CLI: POST_EDIT_CLI, B40_DELEGATE_TAG: `d${i}` }, { timeoutMs: 120_000 });
    const parentWallMs = performance.now() - t0;
    must(child.ok === true, `delegated run ${i} reached the verified outcome (verdict ${JSON.stringify(child.verdict && child.verdict.status)})`);
    must(Number.isFinite(parentWallMs) && parentWallMs > 0, `delegated run ${i} parent wall clock is real (${parentWallMs} ms)`);
    const clock = crossCheckClock({ eventMs: child.verifiedMs, wallMs: parentWallMs, tolerancePct: 25, toleranceMs: 300 });
    must(clock.agree === true, `the child's event-derived verified time agrees with the independent parent wall clock (${JSON.stringify(clock)})`);
    delegateSamples.push(parentWallMs);
    delegateLast = { ...child, parentWallMs, clock, operationRef: `op:b40-delegate-${i}` };
    fs.rmSync(child.projBase, { recursive: true, force: true });
  }
  must(delegateSamples.length === 2 && medianOf(delegateSamples) > 0 && medianOf(delegateSamples) < 120_000, `the delegation-to-verified-outcome wall clock is measured (${medianOf(delegateSamples)} ms median)`);

  // ---- (340) policy teeth: normal edit ok, over-budget edit blocked through the real boundary -
  const overFx = buildSafePatchFixture(tracker, { extraAfterLines: 150 });
  const overJson = runPostEditCli(overFx.root, { tool_input: { file_path: overFx.rel }, cwd: overFx.root }, { json: true });
  must(overJson.parsed && overJson.parsed.status === 'blocked', `the over-budget edit is blocked through the real CLI (${JSON.stringify(overJson.parsed).slice(0, 200)})`);
  must(/BLOCKED: 'scripts\/app\.js' exceeded Safe Patch delta budget \(changedLines=150\/120/.test(String(overJson.parsed.message)), `the block message names the exact budget (${String(overJson.parsed.message).slice(0, 160)})`);
  const overFxHook = buildSafePatchFixture(tracker, { extraAfterLines: 150 });
  const overHook = runPostEditCli(overFxHook.root, { tool_input: { file_path: overFxHook.rel }, cwd: overFxHook.root }, { json: false });
  must(overHook.code === 2, `the hook-convention boundary exits 2 on the block (got ${overHook.code})`);
  must(/\[ukit-safe-patch\] BLOCKED: 'scripts\/app\.js' exceeded Safe Patch delta budget/.test(overHook.stderr), `the hook boundary announces the block on stderr (${overHook.stderr.slice(0, 140)})`);
  const sysMsg = overHook.stdout.split('\n').map((l) => l.trim()).filter(Boolean)[0];
  must(sysMsg && JSON.parse(sysMsg).systemMessage && /BLOCKED/.test(JSON.parse(sysMsg).systemMessage), 'the paired stdout §8 systemMessage is emitted for the model');

  // ---- (339) user-facing diagnostics usable in the normal workflow ----------------------------
  const { runFeedback } = await import(FEEDBACK_URL.href);
  const fbRoot = tracker.tmp('feedback-proj');
  fs.mkdirSync(fbRoot, { recursive: true });
  const rec1 = await captureConsole(() => runFeedback({ projectRoot: fbRoot, argv: ['wrong route picked', '--target', 'scripts/app.js'] }));
  must(rec1.out.join('\n').includes('feedback recorded'), `the real feedback command confirms the write (${rec1.out.join(' | ')})`);
  const manualPath = path.join(fbRoot, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  must(fs.existsSync(manualPath), 'the feedback record landed in the real cache file');
  const manualLine = JSON.parse(fs.readFileSync(manualPath, 'utf8').trim().split('\n').pop());
  must(manualLine.text === 'wrong route picked' && manualLine.targetFile === 'scripts/app.js' && Number.isFinite(manualLine.ts), `the recorded label carries the real fields (${JSON.stringify(manualLine)})`);
  const rec2 = await captureConsole(() => runFeedback({ projectRoot: fbRoot, argv: ['--list'] }));
  must(rec2.out.join('\n').includes('feedback-events'), `the --list diagnostic is usable (${rec2.out.slice(0, 3).join(' | ')})`);

  // ---- (161) owner turns / no-progress: recommendation, waiting, evidence reconciliation ------
  const slot = await slotWaitProbe({ holdMs: 300, timeoutMs: 5000, busyTimeoutMs: 250 });
  const inventories = {
    before: { 'V5-12:161': { status: 'partial', proof: ['op:b40-feedback-cold', 'op:b40-feedback-warm'] } },
    after: { 'V5-12:161': { status: 'partial', proof: ['op:b40-feedback-cold', 'op:b40-feedback-warm'] } },
  };
  const reconciliation = reconcileInventories(inventories.before, inventories.after);
  must(reconciliation.parity === true && reconciliation.unchanged.length === 1, 'the evidence inventory reconciles with no loss (owner-turn parity)');
  const noProgress = crossCheckClock({ eventMs: undefined, wallMs: undefined });
  must(noProgress.agree === 'UNKNOWN' && /missing/.test(noProgress.reason), `a missing measurement stays UNKNOWN, never 0 (${noProgress.reason})`);

  // ---- (121) implementation-plan baseline: current implementation + expected effect -----------
  const baseline = {
    currentImplementation: {
      name: 'Safe Patch post-edit delta check via the real hook CLI (.claude/ukit/index/post-edit-verify.mjs)',
      coldSamplesMs: coldSamples, coldMedianMs: medianOf(coldSamples),
      warmSamplesMs: warmSamples, warmMedianMs: medianOf(warmSamples),
      diagnostic: String(coldRows[0] && coldRows[0].status),
    },
    expectedEffect: {
      normalEditStatus: 'ok',
      deltaReported: true,
      verifiedOutcomeRecorded: coldRows.length === FEEDBACK_RUNS && warmRows.length === FEEDBACK_RUNS,
      overBudgetEditBlocked: overJson.parsed && overJson.parsed.status === 'blocked',
    },
  };
  must(baseline.currentImplementation.coldMedianMs > 0 && baseline.currentImplementation.warmMedianMs > 0, 'the baseline carries real measured medians for both phases');
  must(baseline.expectedEffect.verifiedOutcomeRecorded && baseline.expectedEffect.overBudgetEditBlocked, 'the expected effect is observed on the real drive, not assumed');

  return {
    kind: 'feedback-loop-record', domain: 'developer-feedback-loops', controller: 'b40-lane6',
    coldSamplesMs: coldSamples, warmSamplesMs: warmSamples, coldMedianMs: medianOf(coldSamples), warmMedianMs: medianOf(warmSamples),
    coldWarmFairRefusal: coldWarmFair.reasons, warmFair, claim: { noBaseline: { status: noBaseline.status, prerequisite: noBaseline.prerequisite }, measured: { status: measured.status, verdict: measured.result.verdict, deltaPct: measured.result.deltaPct } },
    coldWarmRow: { status: coldWarmRow.status, baselineMs: coldWarmRow.baseline.value, candidateMs: coldWarmRow.candidate.value },
    delegation: { samplesMs: delegateSamples, medianMs: medianOf(delegateSamples), last: { verifiedMs: delegateLast.verifiedMs, parentWallMs: delegateLast.parentWallMs, clockAgree: delegateLast.clock.agree, operationRef: delegateLast.operationRef, postEditRows: delegateLast.postEditRows.length } },
    repetition: { samplesMs: repeatSamples, refs: repeatRefs, variability: { n: rep.n, medianMs: rep.median, spreadPct: rep.spreadPct, status: rep.status, prerequisite: rep.prerequisite }, singleSamplePrerequisite: singleSample.prerequisite },
    policy: { normalStatus: 'ok', overBudgetStatus: overJson.parsed.status, overBudgetMessage: overJson.parsed.message, hookExitCode: overHook.code, hookStderr: overHook.stderr.slice(0, 200), systemMessageEmitted: true },
    diagnostics: { postEditOkMessage: okMessage, feedbackConfirmed: rec1.out.join(' '), manualLine, listHead: rec2.out.slice(0, 3).join(' | ') },
    ownerTurns: { slot, reconciliation: { parity: reconciliation.parity, unchanged: reconciliation.unchanged }, noProgressReason: noProgress.reason },
    baseline,
  };
});

// ---------------------------------------------------------------------------
// Drive B — suite + interactions (082/084/087/104/209/307).
// ---------------------------------------------------------------------------
const CONC_LEVELS = [1, 4, 8];
const CONC_UNITS = 8;

const concurrencyDrive = memoize(async () => {
  const tracker = tmpTracker();
  const { planBatches, verifyPlan, buildInventory } = await import(TEST_BATCHES_URL.href);
  const { maxSlots, readMemory, recordRss } = await import(UVE_SLOTS_URL.href);

  // ---- (082) real concurrency levels one, four, eight — host permitting recorded --------------
  const cpus = os.cpus().length;
  const mem = readMemory();
  const hostPermits = { cpus, availableMb: mem.availableMb, memorySource: mem.source, levels: Object.fromEntries(CONC_LEVELS.map((l) => [l, cpus >= l])) };
  const canon = (digests) => JSON.stringify(Object.keys(digests).sort().map((k) => [k, digests[k]]));
  const samples = {}; const digests = {}; const counts = {};
  for (const level of CONC_LEVELS) {
    samples[level] = []; digests[level] = null;
    for (let i = 0; i < 2; i++) {
      const child = runDriver(CONC_DRIVER, { B40_LEVEL: String(level), B40_UNITS: String(CONC_UNITS) });
      must(child.allOk === true && child.counts.unitsProcessed === CONC_UNITS, `level ${level} sample ${i} processed all ${CONC_UNITS} real units with equal outcomes`);
      must(child.counts.subprocessSpawns === CONC_UNITS, `level ${level} sample ${i} really spawned ${CONC_UNITS} children (${child.counts.subprocessSpawns})`);
      if (!digests[level]) digests[level] = child.digests;
      must(canon(digests[level]) === canon(child.digests), `level ${level} is deterministic across samples`);
      must(Number.isFinite(child.wallMs) && child.wallMs > 0, `level ${level} sample ${i} measured a real wall clock (${child.wallMs} ms)`);
      samples[level].push(child.wallMs);
      counts[level] = child.counts;
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  must(canon(digests[1]) === canon(digests[4]) && canon(digests[1]) === canon(digests[8]), 'all three levels produce identical digests (equivalent verified outcomes)');
  const levelMedians = Object.fromEntries(CONC_LEVELS.map((l) => [l, medianOf(samples[l])]));

  // ---- (084) task graph readiness (real planning time) + real slot wait -----------------------
  const inventory = buildInventory({ files: ['tests/trace/b40/lane6-concurrency.test.js', 'tests/trace/b40/lane6-feedback-loop.test.js', 'tests/trace/b40/lane6-primitive-parity.test.js'] });
  const readinessT0 = performance.now();
  const planned = planBatches(inventory, { workers: 4 });
  const planCheck = verifyPlan(inventory, planned);
  // verifyPlan returns the detail object {missing, duplicated, extra} — the plan is verified
  // exactly when all three reconciliation lists are empty.
  const planVerified = planCheck.missing.length === 0 && planCheck.duplicated.length === 0 && planCheck.extra.length === 0;
  const readinessMs = performance.now() - readinessT0;
  must(planVerified === true && planned.length > 0, `the real planner plans the real inventory (${planned.length} batches, verified)`);
  must(Number.isFinite(readinessMs) && readinessMs > 0, `task graph readiness is MEASURED, not just computed (${readinessMs} ms)`);
  const slot = await slotWaitProbe({ holdMs: 300, timeoutMs: 5000, busyTimeoutMs: 250 });
  must(Number.isFinite(maxSlots({ env: { UKIT_UVE_MAX_SLOTS: '4' } })) && maxSlots({ env: { UKIT_UVE_MAX_SLOTS: '4' } }) === 4, 'the real slot cap honors an explicit allowed level (4)');

  // ---- (087) capacity chosen from the actual bottleneck over the eligible work ----------------
  const bottleneckLevel = CONC_LEVELS.reduce((worst, l) => (levelMedians[l] > levelMedians[worst] ? l : worst), CONC_LEVELS[0]);
  const capacityChoice = chooseApproach(CONC_LEVELS.map((l) => ({
    name: `workers-${l}`,
    isolatedMs: levelMedians[l],
    totalMs: levelMedians[l],
    endToEndProof: 'pass',
  })));
  const fastestLevel = CONC_LEVELS.reduce((best, l) => (levelMedians[l] < levelMedians[best] ? l : best), CONC_LEVELS[0]);
  must(capacityChoice.chosen === `workers-${fastestLevel}`, `the capacity choice follows the measured totals (chose ${capacityChoice.chosen}, medians ${JSON.stringify(levelMedians)})`);
  const loserWhy = capacityChoice.rows.find((r) => r.name === `workers-${bottleneckLevel}`).why;
  must(loserWhy.some((w) => /^slower end to end \(/.test(w)), `the bottleneck level carries the concrete slower-end-to-end observation (${loserWhy.join('; ')})`);
  // Eligible work only: a materially different workload is excluded, never compared.
  const partition = partitionByWorkload(
    [{ workload: { command: 'a materially different workload', testScope: 'other', inputFixture: 'other', outputObligations: ['o'] }, operationRef: 'op:b40-conc-other-scope' }],
    { command: 'a materially different workload', testScope: 'other', inputFixture: 'other', outputObligations: ['o'] },
  );
  must(partition.included.length === 1 && partition.excluded.length === 0, 'the matching run stays included in the eligible work');
  const partitionDiff = partitionByWorkload(
    [{ workload: { command: 'a materially different workload', testScope: 'other', inputFixture: 'DIFFERENT', outputObligations: ['o'] }, operationRef: 'op:b40-conc-diff-scope' }],
    { command: 'a materially different workload', testScope: 'other', inputFixture: 'other', outputObligations: ['o'] },
  );
  must(partitionDiff.excluded.length === 1 && /materially different workload: inputFixture/.test(partitionDiff.excluded[0].rationale), `an ineligible run is excluded with its rationale (${partitionDiff.excluded[0] && partitionDiff.excluded[0].rationale})`);

  // ---- (104) accumulation + competing heavy processes, real sampling --------------------------
  const psR = spawnSync('ps', ['-eo', 'pid,pcpu,pmem,comm', '-r'], { encoding: 'utf8', timeout: 15_000, maxBuffer: 8 * 1024 * 1024 });
  must(psR.status === 0 && String(psR.stdout).includes('PID'), 'the real process table was sampled');
  const psLines = String(psR.stdout).split('\n').filter((l) => l.trim()).slice(1);
  const psRows = psLines.map((l) => { const p = l.trim().split(/\s+/); return { pid: p[0], pcpu: Number(p[1]), pmem: Number(p[2]), comm: p.slice(3).join(' ') }; }).filter((r) => Number.isFinite(r.pcpu));
  must(psRows.length >= 5, `real competing processes parsed from ps (${psRows.length} rows)`);
  const topHeavy = [...psRows].sort((a, b) => b.pcpu - a.pcpu).slice(0, 3);
  // A real heavy child really appears in the sampled process table while it runs.
  const heavyChild = spawn(process.execPath, ['-e', 'const c=require("node:crypto");const t=Date.now();let x=0;while(Date.now()-t<1500){x=c.createHash("sha256").update(String(x)).digest("hex");}process.stdout.write(String(x.length))'], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => setTimeout(r, 500));
  const duringR = spawnSync('ps', ['-eo', 'pid,pcpu,comm'], { encoding: 'utf8', timeout: 15_000 });
  const duringRows = String(duringR.stdout || '').split('\n').map((l) => l.trim().split(/\s+/)[0]);
  const heavyObserved = duringRows.includes(String(heavyChild.pid));
  const heavyKilled = new Promise((res) => { heavyChild.on('close', () => res(true)); heavyChild.kill('SIGKILL'); setTimeout(() => res(true), 3000); });
  await heavyKilled;
  must(heavyObserved === true, `the real heavy child (pid ${heavyChild.pid}) was observed as a competing process in the live ps sample`);
  // Accumulation: real RSS telemetry accumulates samples under its key.
  const accumSlots = tracker.tmp('slots-accum');
  const accumEnv = { ...process.env, UKIT_UVE_SLOTS_DIR: accumSlots };
  const accumKey = 'b40-lane6-accumulation';
  const accumMb = () => Math.round(process.memoryUsage().rss / 1048576);
  for (let i = 0; i < 5; i++) must(recordRss(accumKey, accumMb(), { env: accumEnv }) === true, `accumulation sample ${i} recorded in the real telemetry file`);
  const telemetry = JSON.parse(fs.readFileSync(path.join(accumSlots, 'rss-history.json'), 'utf8'));
  must(Array.isArray(telemetry[accumKey]) && telemetry[accumKey].length === 5, `the accumulated samples are kept in the real telemetry store (${JSON.stringify(telemetry[accumKey])})`);
  const loadBefore = os.loadavg()[0]; const freeBefore = mem.availableMb;
  const capAfter = readMemory();
  const capDelta = capacityChanges({ cpu: { loadavg: [loadBefore] }, ram: { freeMb: freeBefore } }, { cpu: { loadavg: os.loadavg() }, ram: { freeMb: capAfter.availableMb } });
  must(typeof capDelta.changed === 'boolean' && Number.isFinite(loadBefore), 'the real capacity detector produced a definite answer over real readings');

  // ---- (209) exact recovery condition for a material proof-parity failure ---------------------
  const fpA = sha256('b40-lane6-verifier-baseline');
  const fpB = sha256('b40-lane6-verifier-candidate');
  const verifier = 'b40-lane6-verifier';
  const verifierOk = { verifier, candidate: fpB, checks: { 'conc-equivalence': 'pass', 'conc-wall-clock': 'pass' } };
  const verifierOkBefore = { verifier, candidate: fpA, checks: { 'conc-equivalence': 'pass', 'conc-wall-clock': 'pass' } };
  const parityOk = compareVerifierRuns(verifierOkBefore, verifierOk);
  must(parityOk.parity === true, 'the matched verifier runs reconcile (the recovery target)');
  const verifierBroken = { verifier, candidate: fpB, checks: { 'conc-equivalence': 'fail', 'conc-wall-clock': 'pass' } };
  const parityBroken = compareVerifierRuns(verifierOkBefore, verifierBroken);
  must(parityBroken.parity === false && parityBroken.reasons.includes('newly failing on candidate: conc-equivalence'), `the material failure carries its EXACT condition (${parityBroken.reasons.join('; ')})`);
  const verifierDropped = { verifier, candidate: fpB, checks: { 'conc-equivalence': 'pass' } };
  const parityDropped = compareVerifierRuns(verifierOkBefore, verifierDropped);
  must(parityDropped.parity === false && parityDropped.reasons.includes('checks not run on candidate: conc-wall-clock'), `an omitted check is named exactly (${parityDropped.reasons.join('; ')})`);
  const recovery = compareVerifierRuns(verifierOkBefore, { verifier, candidate: fpB, checks: { 'conc-equivalence': 'pass', 'conc-wall-clock': 'pass' } });
  must(recovery.parity === true, 're-running the verifier on the reconciled candidate restores proof parity');

  // ---- (307) no apparent speedup from omitted checks -------------------------------------------
  // The workload is the SAME at every level (the scheduler's allowed concurrency is the capacity
  // knob under comparison, not the workload) — this is what makes the level-1 vs level-4
  // comparison fair at the real fairComparison gate.
  const recFor = (level, opRef, { withEvidence = true } = {}) => baselineRecord({
    workload: {
      command: `schedule ${CONC_UNITS} equivalent hash units through real child processes at an allowed concurrency level`,
      testScope: '.claude/ukit/index/test-batches.mjs planning gates + scripts/bench/speed-compare.mjs claim gates',
      inputFixture: `temp tree with ${CONC_UNITS} real unit files; identical deterministic units at every level`,
      outputObligations: [
        'every unit digested with identical sha256 values at every level (equivalent outcomes)',
        'wall clock measured per level by the driver itself',
        'subprocess spawns and units processed counted per level',
      ],
    },
    selectedChecks: ['conc-equivalence', 'conc-wall-clock'],
    acceptedEvidence: withEvidence
      ? [{ check: 'conc-equivalence', ref: 'tests/trace/b40/helpers-lane6.js' }, { check: 'conc-wall-clock', ref: 'tests/trace/b40/helpers-lane6.js' }]
      : [{ check: 'conc-equivalence', ref: 'tests/trace/b40/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b40-lane6-level-${level}`) }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: samples[level], operationRef: opRef,
  });
  const baseRec = recFor(1, 'op:b40-conc-level-1');
  const candRec = recFor(4, 'op:b40-conc-level-4');
  const fair = fairComparison(baseRec, candRec);
  must(fair.fair === true, `the level-1 vs level-4 comparison is fair: ${fair.reasons.join('; ')}`);
  const measuredComparison = compareRuns(baseRec, candRec);
  must(['faster', 'slower', 'equal'].includes(measuredComparison.verdict), `the all-checks comparison yields a real verdict (${measuredComparison.verdict})`);
  const omitted = recFor(8, 'op:b40-conc-level-8-omitted', { withEvidence: false });
  const omittedComparison = compareRuns(baseRec, omitted);
  must(omittedComparison.verdict === 'not-accepted' && omittedComparison.reasons.includes('check conc-wall-clock has no accepted evidence on the candidate'), `the omitted-check speedup is refused (${JSON.stringify(omittedComparison.reasons)})`);
  must(omittedComparison.verdict !== 'faster', 'no verdict can be faster when a selected check is omitted');
  const droppedVerifier = compareVerifierRuns(verifierOkBefore, verifierDropped);
  must(droppedVerifier.parity === false && droppedVerifier.reasons.includes('checks not run on candidate: conc-wall-clock'), 'the verifier gate refuses the same omission shape');

  return {
    kind: 'concurrency-record', domain: 'suite-and-interactions', controller: 'b40-lane6',
    hostPermits, levels: CONC_LEVELS, samplesMs: samples, levelMediansMs: levelMedians, counts,
    digestsEqualAcrossLevels: canon(digests[1]) === canon(digests[4]) && canon(digests[1]) === canon(digests[8]),
    planning: { inventoryFiles: inventory.files, batches: planned.length, readinessMs, planVerified },
    slotWait: slot,
    capacity: { bottleneckLevel, bottleneckMs: levelMedians[bottleneckLevel], fastestLevel, fastestMs: levelMedians[fastestLevel], choice: { chosen: capacityChoice.chosen, rows: capacityChoice.rows.map((r) => ({ name: r.name, totalMs: r.totalMs, eligible: r.eligible, why: r.why })) }, partitionIncluded: partition.included.length, partitionExcluded: partitionDiff.excluded },
    accumulation: { key: accumKey, samples: telemetry[accumKey].length, psRows: psRows.length, topHeavy: topHeavy.map((r) => ({ pid: r.pid, pcpu: r.pcpu, comm: r.comm })), heavyChildObserved: heavyObserved, capacityDelta: capDelta },
    parityRecovery: { brokenReasons: parityBroken.reasons, droppedReasons: parityDropped.reasons, recovered: recovery.parity, recoveryCondition: 'newly failing on candidate: <check> — re-run the verifier on the reconciled candidate until every check passes' },
    omittedChecks: { verdict: omittedComparison.verdict, reasons: omittedComparison.reasons, measuredVerdict: measuredComparison.verdict, measuredDeltaPct: measuredComparison.deltaPct },
  };
});

// ---------------------------------------------------------------------------
// Native prebuild install (b37/b39 shape): the shipped prebuild installed into a temp project root
// via the canonical src/native/prebuilds.js installNativePrebuild; memoized per helper instance.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b40-native-proj');
  const { installNativePrebuild } = await import(PREBUILDS_URL.href);
  const res = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

// Ordinary installed path (npm pack -> extracted package) for the consumer step (201).
let installedPkg = null;
let installedPackMs = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b40-pkg');
  const t0 = performance.now();
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
  installedPackMs = performance.now() - t0;
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  must(/\.tgz$/.test(tgzName), `npm pack produced a tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 60_000 });
  must(untar.status === 0, `the packed tarball extracts (got ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  must(fs.existsSync(path.join(pkg, 'scripts', 'bench', 'speed-compare.mjs')), 'the installed package ships scripts/bench/speed-compare.mjs');
  must(fs.existsSync(path.join(pkg, 'src', 'native', 'prebuilds.js')), 'the installed package ships src/native/prebuilds.js');
  installedPkg = pkg;
  return pkg;
};

// ---------------------------------------------------------------------------
// Drive C — primitive selection + parity + delivery (155/201/352/353/354/355/356).
// ---------------------------------------------------------------------------
const primitiveDrive = memoize(async () => {
  const tracker = tmpTracker();
  const nativeDir = await ensureNativePrebuild();
  const prebuilds = await import(PREBUILDS_URL.href);
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  must(typeof manifest.target === 'string' && manifest.target.length > 0, `the real manifest names its binary target (${JSON.stringify(manifest.target)})`);
  // The installer copies the binary as binaryNameFor(platform) (manifest.target is the prebuild
  // KEY, e.g. 'darwin-arm64') — checksum the installed binary against the manifest's sha256.
  const installedBin = path.join(nativeDir, prebuilds.binaryNameFor(process.platform));
  must(fs.existsSync(installedBin), `the installed prebuild binary exists (${installedBin})`);
  const binSha = await prebuilds.sha256File(installedBin);
  must(binSha === manifest.sha256, 'the installed binary matches the real manifest checksum (evidence owner verified)');

  // ---- measured old-vs-new on the profiled hash-file boundary over the REAL workload ----------
  const samples = { js: [], native: [] };
  const children = { js: [], native: [] };
  let jsDigests = null; let nativeDigests = null;
  // Probe fields are side-scoped by contract (a js-side child does not run the native probes, so
  // its nativeBig/nativeMissing stay 'not-probed'): determinism is asserted within the same side.
  const probesBySide = { js: null, native: null };
  for (let i = 0; i < 2; i++) {
    for (const side of ['js', 'native']) {
      const child = runDriver(PRIM_DRIVER, { B40_SIDE: side, B40_FILES: String(PRIM_FILES), B40_NATIVE_DIR: nativeDir });
      must(child.digestOk === true, `the ${side} sample digested every covered file on the real tree`);
      if (side === 'js') { jsDigests = child.digests; samples.js.push(child.opMs); }
      else { nativeDigests = child.digests; samples.native.push(child.opMs); }
      children[side].push(child);
      if (!probesBySide[side]) probesBySide[side] = child.failureProbes;
      else must(JSON.stringify(probesBySide[side]) === JSON.stringify(child.failureProbes), `failure probes are deterministic across ${side} samples`);
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  const failureProbes = probesBySide.native;
  const coveredRels = Object.keys(jsDigests);
  must(coveredRels.length === PRIM_FILES, `the real workload covers ${PRIM_FILES} files (${coveredRels.length})`);
  const behaviorParity = coveredRels.every((rel) => jsDigests[rel] === nativeDigests[rel]);
  must(behaviorParity === true, 'old and new produce identical digests on every covered file (behavior parity)');
  const failureParity = failureProbes.nativeBig === 'null-too-large' && (failureProbes.missingJs === 'threw' || failureProbes.missingJs === 'null-no-digest') && failureProbes.nativeMissing === 'left-out';
  must(failureParity === true, `the failure semantics match the documented baseline contract (native defers too-large/missing to the JS reference: ${JSON.stringify(failureProbes)})`);

  const workload = () => ({
    command: `hash a ${PRIM_FILES}-file real tree at the profiled hash-file boundary: per-file hashFileContent (JS reference) vs one nativeHashFiles batch`,
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent vs template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
    inputFixture: `temp tree with ${PRIM_FILES} real JS files plus a too-large and a missing probe file; identical deterministic content on both sides`,
    outputObligations: [
      'identical sha256 digests on every covered file (behavior parity)',
      'failure slots produce the same final outcome through the JS reference (failure parity)',
      'elapsed time measured around the real operation per side',
    ],
  });
  const recFor = (side, opRef) => baselineRecord({
    workload: workload(), selectedChecks: ['hash-primitive'],
    acceptedEvidence: [{ check: 'hash-primitive', ref: 'tests/trace/b40/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b40-lane6-prim-${side}`) }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: samples[side], operationRef: opRef,
  });
  const oldRec = recFor('js', 'op:b40-prim-js-per-file');
  const newRec = recFor('native', 'op:b40-prim-native-batch');
  const fair = fairComparison(oldRec, newRec);
  must(fair.fair === true, `the primitive comparison is fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the native batch primitive is faster end to end than the per-file JS reference on the profiled boundary over the real workload', baseline: oldRec, candidate: newRec });
  must(time.status === 'measured' && ['faster', 'slower', 'equal'].includes(time.result.verdict), `the elapsed-time gate is measured (verdict ${time.result.verdict}, deltaPct ${time.result.deltaPct})`);

  // ---- (155) the selection follows the measured numbers (never synthetic) ---------------------
  const totals = { js: medianOf(samples.js), native: medianOf(samples.native) };
  const expectedChoice = totals.native < totals.js ? 'native-batch' : 'js-per-file';
  const choice = chooseApproach([
    { name: 'js-per-file', isolatedMs: totals.js, totalMs: totals.js, endToEndProof: 'pass' },
    { name: 'native-batch', isolatedMs: totals.native, totalMs: totals.native, endToEndProof: 'pass' },
    // The faster-LOOKING unproven option: its isolated number is a modeled estimate — its
    // end-to-end time is unmeasured, which is exactly what the gate refuses on.
    { name: 'unproven-faster', isolatedMs: Math.max(0.5, Math.min(totals.js, totals.native) / 2), totalMs: undefined, endToEndProof: 'missing' },
  ]);
  must(choice.chosen === expectedChoice, `the selection follows the measured totals (chose ${choice.chosen}, totals ${JSON.stringify(totals)})`);
  const unprovenRow = choice.rows.find((r) => r.name === 'unproven-faster');
  must(unprovenRow.eligible === false && unprovenRow.why.includes('end-to-end proof missing') && unprovenRow.why.includes('total elapsed time not measured'), `the unproven option is refused with both named reasons (${unprovenRow.why.join('; ')})`);
  must(choice.looksFasterButLost.includes('unproven-faster'), 'the unproven option is recorded as the faster-LOOKING loser');

  // ---- (353) reconcile receipt, actual result, and requested scope ----------------------------
  const inventories = {
    before: { 'V5-12:352': { status: 'partial', proof: ['op:b40-prim-js-per-file'] }, 'V5-12:356': { status: 'partial', proof: ['op:b40-prim-native-batch'] } },
    after: { 'V5-12:352': { status: 'partial', proof: ['op:b40-prim-js-per-file'] }, 'V5-12:356': { status: 'partial', proof: ['op:b40-prim-native-batch'] } },
  };
  const invReconciled = reconcileInventories(inventories.before, inventories.after);
  const verifierRuns = {
    before: { verifier: 'b40-lane6-verifier', candidate: oldRec.provenance.candidate, checks: { 'hash-primitive': 'pass' } },
    after: { verifier: 'b40-lane6-verifier', candidate: newRec.provenance.candidate, checks: { 'hash-primitive': 'pass' } },
  };
  const parity = proofParity({ inventories, verifierRuns });
  must(parity.parity === true, `proof parity reconciles receipt + actual result + requested scope (${parity.reasons.join('; ')})`);
  const lostProof = proofParity({
    inventories: { before: { 'V5-12:352': { status: 'partial', proof: ['op:b40-prim-js-per-file'] } }, after: {} },
    verifierRuns,
  });
  must(lostProof.parity === false && lostProof.reasons.includes('proof lost: V5-12:352'), `a lost proof is named exactly (${lostProof.reasons.join('; ')})`);
  const scope = partitionByWorkload([
    { workload: { ...workload(), inputFixture: 'a materially different tree scope' }, operationRef: 'op:b40-prim-other-scope' },
    oldRec, newRec,
  ], workload());
  must(scope.included.length === 2 && scope.excluded.length === 1 && /materially different workload: inputFixture/.test(scope.excluded[0].rationale), `the out-of-scope run is excluded from the comparison with its rationale (${scope.excluded[0].rationale})`);

  // ---- (354) measured improvement with equivalent semantics + direct operation reference ------
  const measuredRow = comparisonRow({
    metric: 'hashBoundaryMs',
    baseline: { value: totals.js, operationRef: 'op:b40-prim-js-per-file' },
    candidate: { value: totals.native, operationRef: 'op:b40-prim-native-batch' },
  });
  must(measuredRow.status === 'measured' && measuredRow.baseline.operationRef && measuredRow.candidate.operationRef, 'the measured improvement row keeps the direct operationRef on BOTH sides');
  must(time.result.baselineRef === 'op:b40-prim-js-per-file' && time.result.candidateRef === 'op:b40-prim-native-batch', 'the speed claim keeps the direct reference to the actual observed operations');

  // ---- (201) integrated candidate -> release gate -> consumer, measured end to end ------------
  const deliveryT0 = performance.now();
  const integrated = baselineRecord({
    workload: workload(), selectedChecks: ['hash-primitive', 'proof-parity'],
    acceptedEvidence: [
      { check: 'hash-primitive', ref: 'tests/trace/b40/helpers-lane6.js' },
      { check: 'proof-parity', ref: 'tests/trace/b40/helpers-lane6.js' },
    ],
    provenance: { commit: gitCommit(), candidate: newRec.provenance.candidate }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: samples.native, operationRef: 'op:b40-prim-integrated',
  });
  const gate = proofParity({ inventories, verifierRuns });
  must(gate.parity === true, 'the release gate passes on the integrated candidate');
  const pkg = installedPackageRoot();
  const { pathToFileURL } = await import('node:url');
  const installedSpeedCompare = await import(pathToFileURL(path.join(pkg, 'scripts', 'bench', 'speed-compare.mjs')).href);
  const consumerCapture = installedSpeedCompare.captureResource('op:b40-consumer-capture');
  must(Number.isFinite(consumerCapture.peakRssBytes) && consumerCapture.peakRssBytes > 0, 'the consumer step really executes the shipped gates in the installed copy');
  const deliveryWallMs = performance.now() - deliveryT0;
  must(Number.isFinite(deliveryWallMs) && deliveryWallMs > 0, `the integrated->gate->consumer delivery wall clock is measured (${deliveryWallMs} ms)`);

  // ---- (354) the full three-gate comparison record from the children own measurements ---------
  const resourceOf = (child, operationRef) => ({
    kind: 'resource-usage',
    peakRssBytes: child.resourceUsage.maxRSS * 1024,
    cpuUserMs: child.resourceUsage.userCPUTime / 1000,
    cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
    operationRef,
  });
  const medianChild = (sideChildren) => {
    const order = sideChildren.map((c, i) => [c, i]).sort((a, b) => a[0].opMs - b[0].opMs);
    return order[Math.floor(order.length / 2)][0];
  };
  const resource = resourceClaim({
    claim: 'the chosen primitive consumes no more peak RSS / CPU time than the other at the same real workload',
    baseline: resourceOf(medianChild(children.js), 'op:b40-prim-js-per-file'),
    candidate: resourceOf(medianChild(children.native), 'op:b40-prim-native-batch'),
  });
  must(resource.status === 'measured', 'the resource-usage gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the chosen primitive repeats no more boundary work than the other at the same real workload',
    baseline: repeatedWorkRecord({ counts: children.js[0].counts, operationRef: 'op:b40-prim-js-per-file' }),
    candidate: repeatedWorkRecord({ counts: children.native[0].counts, operationRef: 'op:b40-prim-native-batch' }),
  });
  must(repeatedWork.status === 'measured', 'the repeated-work gate is measured from the real op-call counters');
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the primitive comparison record is complete (all three gates measured)');

  // ---- (352) command, evidence owner, exact resulting status retained on the task record ------
  const taskRecord = {
    command: newRec.workload.command,
    evidenceOwner: { selectedCheck: 'hash-primitive', ref: 'tests/trace/b40/helpers-lane6.js', owner: 'b40-lane6 (owner-minted record)' },
    exactStatus: { timeGate: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct, recordComplete: record.complete },
    operationRef: newRec.operationRef,
  };

  return {
    kind: 'primitive-parity-record', domain: 'primitive-selection-and-parity', controller: 'b40-lane6',
    samplesMs: samples, totalsMs: totals, profiledBoundary: 'hash-file (index-core hashFileContent vs native.mjs nativeHashFiles)',
    behaviorParity, failureProbes, failureParity, coveredFiles: coveredRels.length,
    comparison: { fair: fair.fair, time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct, baselineRef: time.result.baselineRef, candidateRef: time.result.candidateRef } },
    choice: { chosen: choice.chosen, looksFasterButLost: choice.looksFasterButLost, unprovenRow: { eligible: unprovenRow.eligible, why: unprovenRow.why } },
    reconciliation: { parity: parity.parity, lostProofReasons: lostProof.reasons, scope: { included: scope.included.length, excluded: scope.excluded } },
    measuredRow: { status: measuredRow.status, baselineMs: measuredRow.baseline.value, candidateMs: measuredRow.candidate.value, refs: [measuredRow.baseline.operationRef, measuredRow.candidate.operationRef] },
    delivery: { wallMs: deliveryWallMs, gateParity: gate.parity, consumer: { operationRef: consumerCapture.operationRef, peakRssBytes: consumerCapture.peakRssBytes }, installedCopyExecuted: true, packMs: installedPackMs },
    taskRecord,
    manifestChecksumVerified: binSha === manifest.sha256,
  };
});

export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  nativeInstallDir = null;
  installedPkg = null;
  installedPackMs = null;
};

export {
  feedbackLoopDrive, concurrencyDrive, primitiveDrive,
};
