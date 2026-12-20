// @test-size medium — shared helper for b39 lane 5 (V5-04 subagent scheduling recorded evidence
// artifacts, report class). The drives are in-process over the repo-live scheduling runtime and the
// shipped bench modules; the only child processes are real `node` sleeper/compute workers for the
// launcher/liveness drives and real `git` commands in temp fixture repos. No network, no sleeps over
// 200 ms, no un-restored process.env mutation.
//
// Batch 39 lane 5 — shared helper (machinery copied from the b38 helpers-lane4 pattern, adapted to
// the b39 house style; SELF-CONTAINED — no imports from b37/b38 or any other lane):
//   - SENTENCES is the single-source table of the 20 master sentences of this lane, byte-exact from
//     the master prompt source (docs/release/v5-trace/V5-04.json sources[0] line range, `NNN. `
//     prefix stripped), keyed by the 3-digit row id — unambiguous because the whole lane shares ONE
//     workstream (V5-04);
//   - expectRowIdentity asserts the closure bar per row: sha256(whitespace-normalized master
//     sentence) 16-hex prefix === the ledger row's textSha === the pool-plan sha, plus a flip-safe
//     gap tie while the row is still partial (a done row carries its tie in the closure record
//     instead — never hard-require 'partial', anything else throws);
//   - title builds the driving it() title keyed by the 3-digit row id:
//     `[V5-04:NNN] "<sentence>" — <driving design>`.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Shipped bench surfaces (the real measurement modules this lane exercises).
import { baselineRecord, captureResource, comparisonRecord, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, speedClaim } from '../../../scripts/bench/speed-compare.mjs';
import { classifyHeavy, declaredFiles, fileConflict, resolveHeavyCap, scheduleEvidence, scheduleReport } from '../../../.claude/ukit/runtime/mission/schedule.mjs';
import { readDispatchEvents, measureOverlap } from '../../../scripts/bench/v5-04-dispatch-overlap.mjs';
import { benchEnvironment, benchWorkload, compareLevels, runLevel } from '../../../scripts/bench/parallel-agents.mjs';
import { criticalPath, lateCompletionControl, spansFromMissionEvents, workSplit } from '../../../scripts/bench/delegation-trace.mjs';
// The constrained-RAM planner machinery (real probes, bounded wait, budgets).
import { BUDGETS, DEFAULTS, availableMemoryMb, buildInventory, oversizedFiles, planBatches, verifyPlan, waitForMemory } from '../../../.claude/ukit/index/test-batches.mjs';

export { baselineRecord, captureResource, comparisonRecord, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, speedClaim };
export { classifyHeavy, declaredFiles, fileConflict, resolveHeavyCap, scheduleEvidence, scheduleReport };
export { readDispatchEvents, measureOverlap };
export { benchEnvironment, benchWorkload, compareLevels, runLevel };
export { criticalPath, lateCompletionControl, spansFromMissionEvents, workSplit };
export { BUDGETS, DEFAULTS, availableMemoryMb, buildInventory, oversizedFiles, planBatches, verifyPlan, waitForMemory };

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const WS = 'V5-04';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha32 = (s) => createHash('sha256').update(String(s ?? '').trim(), 'utf8').digest('hex').slice(0, 32);

export function must(cond, msg) {
  if (!cond) throw new Error(`[b39-lane5] ${msg}`);
  return true;
}

// ---------------------------------------------------------------------------
// SENTENCES (single source) — the 20 lane-5 master sentences, byte-exact
// (sha16-verified against the live ledger rows by expectRowIdentity — a drift
// on either side fails loudly).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '041': '[Implement Effective concurrency] Establish the current implementation and expected effect of canonical worker launcher and supported host limits.',
  '083': 'Prioritize scoped evidence that unblocks the critical path.',
  '312': 'Recheck accepted proof for Director routing and bounded handoff after a corrective change instead of reusing a result invalidated by that change.',
  '314': 'Reevaluate appropriate live routing with source and acceptance context if material inputs change before final integration.',
  '333': 'Match the behavior of supported isolated writer and path ownership to its baseline where compatibility or measured improvement is claimed.',
  '335': 'Recheck accepted proof for supported isolated writer and path ownership after a corrective change instead of reusing a result invalidated by that change.',
  '337': 'Reevaluate independent changes preserve exact bases and owner modifications if material inputs change before final integration.',
  '355': 'Inspect real case selection and result scope before calling shared contracts and integration order verified.',
  '356': 'Match the behavior of coordinated write ownership and dependencies to its baseline where compatibility or measured improvement is claimed.',
  '358': 'Recheck accepted proof for coordinated write ownership and dependencies after a corrective change instead of reusing a result invalidated by that change.',
  '360': 'Reevaluate one canonical shared update followed by valid dependent work if material inputs change before final integration.',
  '375': 'Retain command, evidence owner, and exact resulting status for actual CPU, RAM, disk, and subprocess pressure in the existing task record.',
  '379': 'Match the behavior of actual CPU, RAM, disk, and subprocess pressure to its baseline where compatibility or measured improvement is claimed.',
  '388': 'Distinguish supported live observation from controlled replay when reporting equivalent required cases and reliable failure under constrained RAM.',
  '393': 'Verify that the chosen implementation of sequential batching and aggregate proof respects concrete project, owner, and operation limits.',
  '400': 'Capture equivalent required cases and reliable failure under constrained RAM with a direct reference to the actual observed operation.',
  '416': 'Verify that the chosen implementation of sTOP, failure, and controlled takeover respects concrete project, owner, and operation limits.',
  '429': 'Verify 1, 4, and 8-worker runs and final integration uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '431': 'Use a discriminating condition that would fail if comparable concurrency measurement were only partially implemented.',
  '442': 'Confirm the integrated result fulfills the exact V5-04 outcome and bind each material claim to its evidence.',
};

// The pool-plan per-row textSha16 (docs/release/v5-trace/V5-04.json agrees — asserted 3-way by
// expectRowIdentity).
export const PLAN_SHA = {
  '041': 'a1f8999620f34810',
  '083': 'aa3a050fe65ff2eb',
  '312': '95f745a6cdce4f89',
  '314': 'c3502269a2473a80',
  '333': '21b2784a776aa312',
  '335': 'b4f775d8a85d4347',
  '337': '0b276d52062da753',
  '355': 'd85b4f01f43d0fbc',
  '356': 'ddcc77f05c9cc646',
  '358': 'fefae7f8b2ee9957',
  '360': '47d8fd8384d4a811',
  '375': '484ad217a8dcef9d',
  '379': '3160c244bad05290',
  '388': 'e9229ed448829f3d',
  '393': '77eb0b94fedc595e',
  '400': '75dddd0228f48e16',
  '416': '8d2cfd25ce7eeb9a',
  '429': 'd92053e781a1487f',
  '431': 'd78bb430a99ed8df',
  '442': '147e86b19011dae8',
};

// Flip-safe gap tie: each row's recorded ledger gap still names the missing artifact with the exact
// fragment below — the artifact this lane's proof produces. Asserted only while the row is partial;
// a done row carries its tie in the auditor-gated closure record instead (never hard-require
// 'partial').
const GAP_TIE_FRAGMENT = 'no recorded evidence artifact yet — needs "recorded evidence (test run, capture, comparison or task-record entry) satisfying:';
export const GAP = {
  '041': 'implementation of cap exists; no artifact establishing supported host limits per engine',
  '083': 'no artifact proves critical-path prioritization of scoped evidence',
  ...Object.fromEntries(
    ['312', '314', '333', '335', '337', '355', '356', '358', '360', '375', '379', '388', '393', '400', '416', '429', '431', '442']
      .map((id) => [id, GAP_TIE_FRAGMENT]),
  ),
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has(WS)) ledgerCache.set(WS, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${WS}.json`), 'utf8')));
  const req = ledgerCache.get(WS).requirements.find((r) => String(r.id) === id);
  if (!req) throw new Error(`ledger row ${WS}:${id} exists in ${TRACE_DIR}/${WS}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(whitespace-normalized master
// sentence) 16-hex prefix === the row's ledger textSha === the pool-plan sha, plus the flip-safe
// gap tie while the row is partial. `titleText` (the vitest current test name) must byte-contain
// the `[V5-04:NNN]` prefix AND the exact master sentence.
export const expectRowIdentity = (expect, id, titleText) => {
  const row = ledgerRow(id);
  const sentence = SENTENCES[id];
  const got = sha16(sentence);
  expect(row.textSha, `${WS}:${id} sha256(master sentence) prefix`).toBe(got);
  expect(got, `${WS}:${id} pool-plan sha`).toBe(PLAN_SHA[id]);
  if (titleText !== undefined) {
    expect(titleText, `${WS}:${id} the it() title carries the [${WS}:${id}] prefix`).toContain(`[${WS}:${id}]`);
    expect(titleText, `${WS}:${id} the it() title byte-contains the master sentence`).toContain(sentence);
  }
  if (row.status === 'partial') {
    expect(String(row.gap ?? ''), `${WS}:${id} partial gap still names the missing artifact this proof closes`).toContain(GAP[id]);
  } else if (row.status !== 'done') {
    throw new Error(`${WS}:${id} unexpected ledger status ${row.status}`);
  }
  return row;
};

// Flip-safe gap tie for one row (b37 pattern): asserted only while the row is partial; a done row
// carries its tie in the closure record instead — never an error.
export const expectGapTie = (id) => {
  const row = ledgerRow(id);
  if (row.status === 'partial') {
    must(String(row.gap ?? '').includes(GAP[id]), `${WS}:${id} gap does not tie to the planned fragment. gap: ${row.gap}`);
    return 'partial';
  }
  must(row.status === 'done', `${WS}:${id} status "${row.status}" is neither partial nor done`);
  return 'done';
};

// The it() title contract (b38 lane-4 grammar, keyed by the 3-digit row id): byte-contains the
// `[V5-04:NNN]` prefix AND the exact master sentence (asserted against vitest's current test name
// by the driving tests).
export const title = (id, drive) => `[${WS}:${id}] "${SENTENCES[id]}" — ${drive}`;

// ---------------------------------------------------------------------------
// Mutation-kill proof: body MUST fail (the gate refuses the wrong claim).
// Mirrors the b37/b38 helper.
// ---------------------------------------------------------------------------
export async function kill(what, body) {
  let failed = null;
  try {
    await body();
  } catch (e) {
    failed = e;
  }
  must(failed, `mutation survived: ${what}`);
  return failed;
}

// ---------------------------------------------------------------------------
// Temp tracker + child-process hygiene: every spawned pid is SIGKILLed on
// dispose, so no worker survives the vitest run.
// ---------------------------------------------------------------------------
export function makeTmpTracker() {
  const items = [];
  const children = new Set();
  return {
    dir(label) {
      const d = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `ukit-b39-l5-${label}-`));
      items.push(d);
      return d;
    },
    keep(p) {
      items.push(p);
      return p;
    },
    track(child) {
      children.add(child);
      return child;
    },
    all() {
      return [...items];
    },
    dispose() {
      for (const c of children) {
        try {
          c.kill('SIGKILL');
        } catch { /* already gone */ }
      }
      children.clear();
      for (const p of items) {
        try {
          fs.rmSync(p, { recursive: true, force: true });
        } catch { /* cleanup best-effort */ }
      }
      items.length = 0;
    },
  };
}

/** A real live worker process (node sleeper, 60 s) used for liveness/pressure drives. */
export function spawnSleeper(tracker) {
  const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  return tracker.track(c);
}

// ---------------------------------------------------------------------------
// Git fixture helpers: real repo + real `git worktree add` trees (temp dir).
// ---------------------------------------------------------------------------
export function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30_000 });
  must(r.status === 0, `git ${args.join(' ')} failed: ${String(r.stderr || r.error || r.stdout).slice(-2000)}`);
  return String(r.stdout).trim();
}

/** Non-throwing git probe (for negative checks: `merge-base --is-ancestor` exit 1 is the result). */
export function gitOk(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30_000 });
  return r.status === 0;
}

export function gitProject(tracker, label) {
  const root = tracker.dir(label);
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 'b39-lane5@example.invalid']);
  git(root, ['config', 'user.name', 'b39-lane5']);
  fs.writeFileSync(path.join(root, 'README.md'), '# b39-lane5 fixture project\n');
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'fixture seed', '--no-gpg-sign']);
  return root;
}

export function addWorktree(root, tracker, label, branch) {
  // mkdtemp reserves the path so two adds cannot race; git needs it gone first.
  const wt = tracker.dir(`wt-${label}`);
  fs.rmdirSync(wt);
  git(root, ['worktree', 'add', '-b', branch, wt]);
  return wt;
}

export function commitFile(wt, rel, bytes, msg) {
  fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
  fs.writeFileSync(path.join(wt, rel), bytes);
  git(wt, ['add', rel]);
  git(wt, ['commit', '-m', msg, '--no-gpg-sign']);
  return git(wt, ['rev-parse', 'HEAD']);
}

export const gitHead = (root = ROOT) => git(root, ['rev-parse', 'HEAD']);

// ---------------------------------------------------------------------------
// Mission runtime loader — the repo-live scheduling runtime, imported once.
// ---------------------------------------------------------------------------
let RUNTIME = null;

export async function missionRuntime() {
  if (!RUNTIME) {
    const mod = (name) => import(pathToFileURL(path.join(ROOT, '.claude', 'ukit', 'runtime', 'mission', name)).href);
    const [store, goal, wt, graph, hostproc, controller, route, hooks, plan] = await Promise.all([
      mod('store.mjs'), mod('goal.mjs'), mod('worktree-binding.mjs'), mod('graph.mjs'), mod('hostproc.mjs'),
      mod('controller.mjs'), mod('route-fallback.mjs'), mod('hooks.mjs'), mod('plan.mjs'),
    ]);
    RUNTIME = { store, goal, wt, graph, hostproc, controller, route, hooks, plan };
  }
  return RUNTIME;
}

export async function ensureMission(root, sessionKey) {
  const { store } = await missionRuntime();
  const m = await store.ensureMission({ projectRoot: root, sessionKey });
  must(m && m.missionId, `ensureMission returned no mission for ${sessionKey}`);
  return m;
}

export async function appendEvent(root, mid, spec) {
  const { store } = await missionRuntime();
  const r = await store.appendEvent(root, mid, spec);
  must(r && r.ok, `appendEvent ${spec.kind} failed: ${r && r.reason}`);
  return r.event;
}

export async function readEventsOfKinds(root, mid, kinds) {
  const { store } = await missionRuntime();
  return store.readEventsOfKinds(root, mid, kinds);
}

/** The full journal (every kind, seq-ordered) — the input spansFromMissionEvents folds. */
export async function readAllEvents(root, mid) {
  const { store } = await missionRuntime();
  return store.readEvents(root, mid, 0);
}

/** The mission journal directory (readDispatchEvents scans its events*.jsonl segments). */
export async function missionDirOf(root, mid) {
  const { store } = await missionRuntime();
  return store.missionDir(root, mid);
}

/** Real dependency graph on a real mission (persisted graph.json + events), reloaded from disk. */
export async function buildGraph(root, mid, { tasks = 3, sentence = SENTENCES['041'], paths = null } = {}) {
  const { graph } = await missionRuntime();
  const g = graph.createGraph({});
  g.missionId = mid;
  g.projectRoot = root;
  const req = g.addRequirement({ promptId: 'P-1', text: sentence, kind: 'behavior' });
  must(req, 'addRequirement failed');
  const ids = [];
  const acIds = [];
  let prev = null;
  for (let i = 1; i <= tasks; i += 1) {
    const t = g.addTask({ reqIds: [req.id], title: `task ${i}`, paths: (paths && paths[i - 1]) ? [paths[i - 1]] : [`src/task${i}.js`] });
    must(t, `addTask ${i} failed`);
    const ac = g.addAc({ taskId: t.id, reqId: req.id, text: `AC for task ${i}` });
    must(ac, `addAc ${i} failed`);
    // DEPENDS_ON edge semantics: `from` depends on `to` — task i depends on task i-1 (T-1 is the chain root).
    if (prev) g.addEdge({ from: t.id, to: prev, type: 'DEPENDS_ON' });
    ids.push(t.id);
    acIds.push(ac.id);
    prev = t.id;
  }
  const saved = await graph.persistGraph(g, { projectRoot: root, missionId: mid });
  must(saved && saved.ok, `persistGraph failed: ${saved && (saved.reason || saved.error)}`);
  const g2 = await graph.loadGraph({ projectRoot: root, missionId: mid });
  must(g2 && g2.missionId === mid, 'reloaded graph lost missionId');
  return { g: g2, reqId: req.id, taskIds: ids, acIds, graphMod: graph };
}

// ---------------------------------------------------------------------------
// driveRecord: the five-field real-drive contract (b35/b37/b38 pattern).
// ---------------------------------------------------------------------------
export function driveRecord({ drive, environment, invocation, expected, observed, terminal }) {
  return { drive, environment, invocation, expected, observed, terminal };
}

export const envOf = (over = {}) => ({
  platform: process.platform,
  node: process.version,
  cwd: process.cwd(),
  ...over,
});

// A 12-hex session digest (the shape the runtime records as the evidence owner — never a raw key).
export const sessionDigest = (sessionKey) => sha16(`session:${sessionKey}`).slice(0, 12);

// Persist a recorded evidence artifact under a temp project root and re-read it — proves the
// record survives as a file another session could read, not just an in-memory object.
export const persistRecord = (root, name, obj) => {
  const file = path.join(root, '.ukit', 'storage', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`);
  return { file, reloaded: JSON.parse(fs.readFileSync(file, 'utf8')) };
};

// ---------------------------------------------------------------------------
// Entry-point contract: the lane's real surfaces exist (byte-resolvable).
// ---------------------------------------------------------------------------
export const RUNTIME_MISSION = '.claude/ukit/runtime/mission';
export const ENTRY_POINTS = [
  `${RUNTIME_MISSION}/store.mjs`,
  `${RUNTIME_MISSION}/goal.mjs`,
  `${RUNTIME_MISSION}/schedule.mjs`,
  `${RUNTIME_MISSION}/worktree-binding.mjs`,
  `${RUNTIME_MISSION}/graph.mjs`,
  `${RUNTIME_MISSION}/hostproc.mjs`,
  `${RUNTIME_MISSION}/controller.mjs`,
  `${RUNTIME_MISSION}/route-fallback.mjs`,
  `${RUNTIME_MISSION}/hooks.mjs`,
  'scripts/bench/speed-compare.mjs',
  'scripts/bench/parallel-agents.mjs',
  'scripts/bench/delegation-trace.mjs',
  'scripts/bench/v5-04-dispatch-overlap.mjs',
  '.claude/ukit/index/test-batches.mjs',
  TRACE_DIR,
  `${TRACE_DIR}/${WS}.json`,
];

export const expectEntryPoints = () => {
  for (const rel of ENTRY_POINTS) {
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

// Small real sleeps (never over 200 ms — the audit gate refuses literal longer ones). Used only to
// let process state (a killed child, a spawned worker) settle before a probe reads it.
export const sleepMs = (ms) => new Promise((resolve) => { setTimeout(resolve, Math.min(ms, 200)); });

// Wait until a predicate holds, bounded, polling with <=200 ms real sleeps. Never spins hot.
export async function untilOk(fn, { attempts = 40, gapMs = 25 } = {}) {
  for (let i = 0; i < attempts; i += 1) {
    if (await fn()) return true;
    await sleepMs(gapMs);
  }
  return false;
}
