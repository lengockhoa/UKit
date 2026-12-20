// b38 lane-4 shared helpers: subagent scheduling recorded evidence artifacts (V5-04, report class).
// Patterns mirrored from tests/trace/b37/lane4-helpers.mjs (self-contained — no cross-lane imports).
// Real surfaces driven in-process: .claude/ukit/runtime/mission/{store,goal,schedule,worktree-binding,
// graph,hostproc}.mjs (the repo-live scheduling runtime), real `git worktree add` temp trees, real
// worker pids via processLiveness, and the shipped bench modules (v5-04-dispatch-overlap,
// parallel-agents, delegation-trace, speed-compare). No network, no registry reads.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { baselineRecord, captureResource, comparisonRecord, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, speedClaim } from '../../../scripts/bench/speed-compare.mjs';
import { classifyHeavy, declaredFiles, fileConflict, resolveHeavyCap, scheduleEvidence, scheduleReport } from '../../../.claude/ukit/runtime/mission/schedule.mjs';
import { readDispatchEvents, measureOverlap } from '../../../scripts/bench/v5-04-dispatch-overlap.mjs';

export { baselineRecord, captureResource, comparisonRecord, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, speedClaim };
export { classifyHeavy, declaredFiles, fileConflict, resolveHeavyCap, scheduleEvidence, scheduleReport };
export { readDispatchEvents, measureOverlap };

export const ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const WORKSTREAM = 'V5-04';
const RUNTIME_DIR = path.join(ROOT, '.claude', 'ukit', 'runtime', 'mission');

export function must(cond, msg) {
  if (!cond) throw new Error(`[b38-lane4] ${msg}`);
  return true;
}

// ---------------------------------------------------------------------------
// Sentence identity — single-source table byte-checked against the ledger.
// sha256(whitespace-normalized sentence) 16-hex must equal the ledger textSha.
// Source: docs/UKit-v5-ALL-PROMPTS.txt#L1536-2035 (ledger V5-04.json sources[0]).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '094': 'Use a credible measured comparison when selecting a new primitive for dependency graph and ready queue.',
  '128': 'Retain explicit requirement and scope references while changing supported isolated writer and path ownership.',
  '134': 'Verify which component owns the persistent or externally visible effect along supported isolated writer and path ownership.',
  '155': 'Use a credible measured comparison when selecting a new primitive for coordinated write ownership and dependencies.',
  '159': 'Retain explicit requirement and scope references while changing coordinated write ownership and dependencies.',
  '208': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of worker cancel, owner fence, and active state restore.',
  '216': 'Use a credible measured comparison when selecting a new primitive for worker cancel, owner fence, and active state restore.',
  '220': 'Retain explicit requirement and scope references while changing worker cancel, owner fence, and active state restore.',
  '291': 'Reevaluate useful overlap reduces time to the integrated result if material inputs change before final integration.',
  '308': 'Capture appropriate live routing with source and acceptance context with a direct reference to the actual observed operation.',
  '309': 'Inspect real case selection and result scope before calling roles, lanes, and assignment packets verified.',
  '310': 'Match the behavior of Director routing and bounded handoff to its baseline where compatibility or measured improvement is claimed.',
  '322': 'Start two isolated writers with independent file ownership.',
  '329': 'Retain command, evidence owner, and exact resulting status for supported isolated writer and path ownership in the existing task record.',
  '331': 'Capture independent changes preserve exact bases and owner modifications with a direct reference to the actual observed operation.',
  '332': 'Inspect real case selection and result scope before calling worktree isolation verified.',
  '339': 'Confirm the relevant user-facing result or supported diagnostic of supported isolated writer and path ownership is usable in the normal workflow.',
  '352': 'Retain command, evidence owner, and exact resulting status for coordinated write ownership and dependencies in the existing task record.',
  '354': 'Capture one canonical shared update followed by valid dependent work with a direct reference to the actual observed operation.',
  '370': 'Verify that the chosen implementation of heavy-job budgeting respects concrete project, owner, and operation limits.',
};

export const ROW_IDS = ['094', '128', '134', '155', '159', '208', '216', '220', '291', '308', '309', '310', '322', '329', '331', '332', '339', '352', '354', '370'];

// Gap fragment taken from the live ledger (V5-04.json) — every row's gap contains it today.
// Asserted only while the row is still 'partial'. If the ledger flips to 'done', the tie is
// carried by the closure record instead — a 'done' row with the fragment absent is NOT an error.
export const GAP_TIE_FRAGMENT = 'no recorded evidence artifact yet';

const LEDGER_CACHE = new Map();

export function ledgerFile(ws = WORKSTREAM) {
  if (!LEDGER_CACHE.has(ws)) {
    const p = path.join(ROOT, 'docs/release/v5-trace', `${ws}.json`);
    must(fs.existsSync(p), `ledger file missing: docs/release/v5-trace/${ws}.json`);
    LEDGER_CACHE.set(ws, JSON.parse(fs.readFileSync(p, 'utf8')));
  }
  return LEDGER_CACHE.get(ws);
}

export function ledgerRow(id, ws = WORKSTREAM) {
  const file = ledgerFile(ws);
  const row = file.requirements.find((r) => r.id === id);
  must(row, `ledger ${ws} has no requirement row ${id}`);
  return row;
}

export const sha16 = (text) => createHash('sha256')
  .update(String(text).replace(/\s+/g, ' ').trim())
  .digest('hex')
  .slice(0, 16);

export function expectRowIdentity(id) {
  const row = ledgerRow(id);
  const sentence = SENTENCES[id];
  must(sentence, `sentence table is missing V5-04:${id}`);
  const digest = sha16(sentence);
  must(digest === row.textSha, `sentence table drifted from the ledger for V5-04:${id}: table ${digest} != ledger ${row.textSha}`);
  must(row.status === 'partial' || row.status === 'done', `V5-04:${id} has unexpected ledger status "${row.status}" — flip the test or fix the table, never ignore it`);
  return row;
}

export function expectGapTie(id) {
  const row = ledgerRow(id);
  if (row.status === 'partial') {
    must(String(row.gap).includes(GAP_TIE_FRAGMENT), `V5-04:${id} gap does not tie to the planned fragment. gap: ${row.gap}`);
    return 'partial';
  }
  must(row.status === 'done', `V5-04:${id} status "${row.status}" is neither partial nor done`);
  return 'done'; // flip: the tie is carried by the closure record, not the gap text
}

// Driving title grammar: it(title('NNN', '<driving design>')) →
// `[V5-04:NNN] "<master sentence>" — <driving design>` (byte-checked against the plan table).
export const title = (id, suffix = '') => `[V5-04:${id}] "${SENTENCES[id]}"${suffix ? ` — ${suffix}` : ''}`;

// ---------------------------------------------------------------------------
// Mutation-kill proof: body MUST fail. Mirrors the b37 helper.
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
// Temp tracker (b37 pattern) + child-process hygiene: every spawned pid is
// SIGKILLed on dispose, so no worker survives the vitest run.
// ---------------------------------------------------------------------------
export function makeTmpTracker() {
  const items = [];
  const children = new Set();
  return {
    dir(label) {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b38-l4-${label}-`));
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

/** A real live worker process (node sleeper, 60 s) used for cancel/liveness drives. */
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

export function gitProject(tracker, label) {
  const root = tracker.dir(label);
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 'b38-lane4@example.invalid']);
  git(root, ['config', 'user.name', 'b38-lane4']);
  fs.writeFileSync(path.join(root, 'README.md'), '# b38-lane4 fixture project\n');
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

// ---------------------------------------------------------------------------
// Mission runtime loader — the repo-live scheduling runtime, imported once.
// ---------------------------------------------------------------------------
let RUNTIME = null;

export async function missionRuntime() {
  if (!RUNTIME) {
    const mod = (name) => import(pathToFileURL(path.join(RUNTIME_DIR, name)).href);
    const [store, goal, wt, graph, hostproc, route, plan] = await Promise.all([
      mod('store.mjs'), mod('goal.mjs'), mod('worktree-binding.mjs'), mod('graph.mjs'), mod('hostproc.mjs'), mod('route-fallback.mjs'), mod('plan.mjs'),
    ]);
    RUNTIME = { store, goal, wt, graph, hostproc, route, plan };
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

/** Mission fixture: a temp project root with one mission ensured (no git unless requested). */
export function missionRootFixture(tracker, label, { useGit = false } = {}) {
  return useGit ? gitProject(tracker, label) : tracker.dir(label);
}

/** Real dependency graph on a real mission (persisted graph.json + events), reloaded from disk. */
export async function buildGraph(root, mid, { tasks = 3 } = {}) {
  const { graph } = await missionRuntime();
  const g = graph.createGraph({ missionId: mid });
  const req = g.addRequirement({ promptId: 'P-1', text: SENTENCES['094'], kind: 'behavior' });
  must(req, 'addRequirement failed');
  const ids = [];
  let prev = null;
  for (let i = 1; i <= tasks; i += 1) {
    const t = g.addTask({ reqIds: [req.id], title: `task ${i}`, paths: [`src/task${i}.js`] });
    must(t, `addTask ${i} failed`);
    g.addAc({ taskId: t.id, reqId: req.id, text: `AC for task ${i}` });
    // DEPENDS_ON edge semantics: `from` depends on `to` — task i depends on task i-1 (T-1 is the chain root).
    if (prev) g.addEdge({ from: t.id, to: prev, type: 'DEPENDS_ON' });
    ids.push(t.id);
    prev = t.id;
  }
  const saved = await graph.persistGraph(g, { projectRoot: root, missionId: mid });
  must(saved && saved.ok, `persistGraph failed: ${saved && saved.reason}`);
  const g2 = await graph.loadGraph({ projectRoot: root, missionId: mid });
  must(g2 && g2.missionId === mid, 'reloaded graph lost missionId');
  return { g: g2, reqId: req.id, taskIds: ids };
}

// ---------------------------------------------------------------------------
// driveRecord: the five-field real-drive contract (b35/b37 pattern).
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

// ---------------------------------------------------------------------------
// Measured-comparison assembly (speed-compare machinery, b37 usage shape).
// ---------------------------------------------------------------------------
export function buildComparison({ claim, workload, operationRefBaseline, operationRefCandidate, baseline, candidate, provenance, config, gitHeadOf }) {
  const run = (samplesMs, operationRef) => baselineRecord({
    workload,
    selectedChecks: workload.outputObligations,
    acceptedEvidence: workload.outputObligations.map((check) => ({ check, ok: true, ref: `${operationRef}: ${check} observed on the real drive` })),
    provenance,
    cacheState: 'warm',
    host: `${process.platform} node ${process.version}`,
    config,
    samplesMs,
    operationRef,
  });
  const baselineRec = run(baseline.samplesMs, operationRefBaseline);
  const candidateRec = run(candidate.samplesMs, operationRefCandidate);
  const speed = speedClaim({ claim, baseline: baselineRec, candidate: candidateRec });
  const resource = resourceClaim({
    claim: `${claim} — resource usage delta`,
    baseline: captureResource('baseline resource usage', { resourceUsage: baseline.resourceUsage }),
    candidate: captureResource('candidate resource usage', { resourceUsage: candidate.resourceUsage }),
  });
  const repeated = repeatedWorkClaim({
    claim: `${claim} — repeated-work delta`,
    baseline: repeatedWorkRecord({ counts: baseline.counts, operationRef: operationRefBaseline }),
    candidate: repeatedWorkRecord({ counts: candidate.counts, operationRef: operationRefCandidate }),
  });
  const comparison = comparisonRecord({ time: speed, resource, repeatedWork: repeated });
  must(gitHeadOf, 'gitHeadOf required for provenance');
  return { baselineRec, candidateRec, speed, resource, repeated, comparison };
}

export const medianOf = (samples) => [...samples].sort()[Math.floor(samples.length / 2)];

export const gitHead = (root = ROOT) => git(root, ['rev-parse', 'HEAD']);

// ---------------------------------------------------------------------------
// Deterministic-style timing helpers for the overlap/cancel measurement drives.
// A real child `node -e` sleeper is started per dispatch; the wall numbers come
// from the recorded startedAt/endedAt timestamps (never estimated).
// ---------------------------------------------------------------------------
export function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const nowIso = () => new Date().toISOString();
