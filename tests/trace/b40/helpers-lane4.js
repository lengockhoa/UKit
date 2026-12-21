// @test-size large — honest resource profile: this shared module carries the real driving
// fixtures the b40 lane-4 rows need (temp git repos for the fingerprint/scope-validation drives,
// seeded sol-review state files, seeded mission stores, bulk mission-event workloads for the
// measured-comparison rows, the npm pack → npm i -g installed-copy harness). The drives are
// in-process; the only child processes are git fixture commits and the one memoized npm pack +
// isolated global install per worker.
//
// Batch 40 lane 4 — shared helper (mirrors the tests/trace/b37 + b38 + b39 lane machinery,
// adapted; SELF-CONTAINED — no cross-lane imports):
//   - SENTENCES is the single-source table of the 20 master sentences of this lane, byte-exact
//     from the master prompt source (all 20 rows of the single workstream V5-01 "Admit the
//     complete owner master through sol-review", row ids 318…416), number prefix stripped;
//   - the title() composer THROWS if the sentence passed for a row differs byte-for-byte from
//     its SENTENCES entry (the b38/b39 key-rotated-case guard — a drift fails loudly, never
//     silently binds a wrong sentence);
//   - expectRowIdentity asserts the closure bar per row: sha16(master sentence) === the ledger
//     row's textSha, plus a flip-safe gap tie while the row is still partial (a done row carries
//     its tie in the closure record instead — never hard-require 'partial', anything else throws);
//   - title builds the driving title contract keyed by the 3-digit row id ('NNN' — unambiguous,
//     one workstream): `[V5-01:NNN] "<sentence>" — <drive>`.
//
// The real driving entry points this lane drives (pool-plan §"Lane 4 — Sol-review admission
// recorded evidence artifacts — b39 lane-3 continuation (V5-01, class=report)"):
//   template_project/.claude/ukit/runtime/mission/{goal,plan}.mjs (readPlan/recordDecision/
//     dispatch receipts — Goal handoff, owner steering, resume/durable recovery),
//   .claude/ukit/runtime/sol-review.mjs (the runtime this repo's hooks run: scope validation,
//     source availability, sol/verification packet gates),
//   template_project/.claude/ukit/runtime/sol-review.mjs (the shipped copy of the same module),
//   template_project/.claude/ukit/runtime/mission/{journal,controller}.mjs (journal receipts,
//     controller lease), src/core/executionContracts.js (the src/ re-export surface),
//   npm pack → npm i -g isolated prefix (the ordinary installed path),
//   docs/release/v5-trace/V5-01.json (the ledger this lane closes).
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-4 master sentences, byte-exact (sha16-verified against the live ledger rows below
// by expectRowIdentity — a drift on either side fails loudly). Keyed by the 3-digit row id: all
// 20 rows come from the ONE workstream V5-01, so 'NNN' keys are unambiguous.
export const SENTENCES = {
  '318': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along scope validation and source availability.',
  '352': 'Retain command, evidence owner, and exact resulting status for Goal handoff through the normal dispatcher in the existing task record.',
  '369': 'Include preserved relevant behavior in the verification of owner steering.',
  '371': 'Verify actual caller resolution and artifact version before treating only affected obligations and evidence change under the original Goal as installed-consumer evidence.',
  '374': 'Record any genuinely inapplicable case for owner steering with its actual scope condition.',
  '375': 'Retain command, evidence owner, and exact resulting status for effective prompt revision and impact tracking in the existing task record.',
  '379': 'Match the behavior of effective prompt revision and impact tracking to its baseline where compatibility or measured improvement is claimed.',
  '389': 'Compare any reported time or resource effect for resume and durable recovery against an equivalent representative workload.',
  '390': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for original replay and recognized open work after actual session change.',
  '391': 'Record the expected observation for resume and durable recovery before inspecting its output.',
  '393': 'Verify that the chosen implementation of resume and durable recovery respects concrete project, owner, and operation limits.',
  '394': 'Verify actual caller resolution and artifact version before treating original replay and recognized open work after actual session change as installed-consumer evidence.',
  '397': 'Record any genuinely inapplicable case for resume and durable recovery with its actual scope condition.',
  '398': 'Retain command, evidence owner, and exact resulting status for task restore, original lookup, and receipt reconciliation in the existing task record.',
  '411': 'Distinguish supported live observation from controlled replay when reporting a material finding resolves against the actual final source.',
  '412': 'Compare any reported time or resource effect for sol and verification packets against an equivalent representative workload.',
  '413': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for a material finding resolves against the actual final source.',
  '414': 'Record the expected observation for sol and verification packets before inspecting its output.',
  '415': 'Include preserved relevant behavior in the verification of sol and verification packets.',
  '416': 'Verify that the chosen implementation of sol and verification packets respects concrete project, owner, and operation limits.',
};

// Flip-safe gap tie: every row's recorded ledger gap (the batch-23 re-triage text) still names the
// missing artifact with the exact phrase below — the fragment this lane's proof closes. Asserted
// only while the row is partial; a done row carries its tie in the auditor-gated closure record
// instead (b34/b36/b37/b38/b39 pattern — never hard-require 'partial').
export const GAP_TIE = 'no recorded evidence artifact yet';

export const wsOf = (id) => `V5-01`;
export const idOf = (id) => String(id);

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  const ws = wsOf(id);
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === idOf(id));
  if (!req) throw new Error(`ledger row V5-01:${id} exists in ${TRACE_DIR}/V5-01.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(exact master sentence) 16-hex
// prefix === the row's ledger textSha, plus the flip-safe gap tie while the row is partial.
export const expectRowIdentity = (id) => {
  const row = ledgerRow(id);
  const got = sha16(SENTENCES[id]);
  if (got !== row.textSha) throw new Error(`V5-01:${id} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP_TIE)) throw new Error(`V5-01:${id} partial gap no longer names the closed behaviour (${GAP_TIE})`);
  } else if (row.status !== 'done') {
    throw new Error(`V5-01:${id} unexpected ledger status ${row.status}`);
  }
  return row;
};

// The it() title composer with the byte-exactness guard: THROWS when the sentence passed for a
// row differs byte-for-byte from its SENTENCES entry (b38 precedent — key-rotated cases were
// rejected by audit, so the guard fails loudly instead of binding a wrong sentence). The built
// title byte-contains the `[V5-01:NNN]` item id prefix AND the exact master sentence in quotes
// (asserted against vitest's current test name by the driving tests).
export const title = (id, sentence, drive = '') => {
  if (!(id in SENTENCES)) throw new Error(`title('${id}', …) is not a row of this lane (V5-01 318…416)`);
  if (String(sentence) !== SENTENCES[id]) {
    throw new Error(`V5-01:${id} driving-title sentence is not byte-exact against SENTENCES['${id}']`);
  }
  return `[V5-01:${id}] "${SENTENCES[id]}"${drive ? ` — ${drive}` : ''}`;
};

// ------------------------------------------------------------------ temp roots
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    // track() registers a directory the drives did not create with tmp() (e.g. bundle dirs the
    // product code allocates under os.tmpdir()) so teardown still removes it.
    track: (d) => { dirs.push(d); },
    teardown: () => { while (dirs.length) { try { fs.rmSync(dirs.pop(), { recursive: true, force: true }); } catch { /* gone */ } } },
  };
};

// ------------------------------------------------------------------ mission store seeding
export const MID = 'M-1';

export function seedMission(root, sessions = ['s1']) {
  const m = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(path.join(m, MID), { recursive: true });
  const map = {};
  for (const s of sessions) map[s] = { missionId: MID };
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: map }));
  return m;
}

export const missionDirOf = (root, missionId = MID) => path.join(root, '.ukit', 'storage', 'mission', missionId);
export const eventsFileOf = (root, missionId = MID) => path.join(missionDirOf(root, missionId), 'events.jsonl');

export function readMissionEvents(root, missionId = MID) {
  const f = eventsFileOf(root, missionId);
  return fs.existsSync(f)
    ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
}

// ------------------------------------------------------------------ temp git repo fixture
// git init + one seed commit, so currentFingerprint/diffBase have a real HEAD.
export const makeGitRepo = (root, files = { 'doc.md': '# b40 lane4 fixture\n' }) => {
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  const git = (args) => {
    const r = spawnSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', ...args], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    return r.stdout?.trim();
  };
  git(['init', '-q', '-b', 'main', '.']);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { git };
};

// Worktree commit for provenance records (memoized; one git child per process).
let commitCache = null;
export const gitShortHead = () => {
  if (commitCache === null) {
    try {
      commitCache = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { commitCache = 'unknown'; }
  }
  return commitCache;
};

// Fixed clock for recorded timestamps — the plan drives pass `now`/read with an explicit clock so
// recorded statuses (running/timeout/deadline-passed) are deterministic, never wall-clock races.
export const T0 = 1763613600000;

// ------------------------------------------------------------------ entry-point contract
export const SOL_REVIEW_ENTRY = '.claude/ukit/runtime/sol-review.mjs';
export const SOL_REVIEW_SHIPPED_ENTRY = 'template_project/.claude/ukit/runtime/sol-review.mjs';
export const GOAL_ENTRY = 'template_project/.claude/ukit/runtime/mission/goal.mjs';
export const PLAN_ENTRY = 'template_project/.claude/ukit/runtime/mission/plan.mjs';
export const JOURNAL_ENTRY = 'template_project/.claude/ukit/runtime/mission/journal.mjs';
export const CONTROLLER_ENTRY = 'template_project/.claude/ukit/runtime/mission/controller.mjs';
export const EXEC_CONTRACTS_ENTRY = 'src/core/executionContracts.js';

// The lane's real entry points exist, and the raw source of the driven surfaces resolves the
// owning code for every recorded owner-component claim (byte-exact raw source substrings).
export const expectEntryPoints = () => {
  const rels = [
    SOL_REVIEW_ENTRY, SOL_REVIEW_SHIPPED_ENTRY, GOAL_ENTRY, PLAN_ENTRY, JOURNAL_ENTRY,
    CONTROLLER_ENTRY, EXEC_CONTRACTS_ENTRY,
    TRACE_DIR, `${TRACE_DIR}/V5-01.json`,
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

// Read + write a seeded sol-review state file (authorized scoped fixture mutation).
export const readSolStateFile = (root, sid = 's1') => JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'sol-review', `${sid}.json`), 'utf8'));
export const writeSolStateFile = (root, state, sid = 's1') => {
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'sol-review'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'sol-review', `${sid}.json`), JSON.stringify(state, null, 2));
  return state;
};

// A seeded sol-review task state for the obligations drives: the shape readSolState/activeFor
// serve (schema + sessionId match the session key, activeTaskId points at the task).
export const solTaskState = (sid, taskId, task) => ({
  schema: 'ukit-sol-review/1',
  sessionId: sid,
  activeTaskId: taskId,
  tasks: { [taskId]: { goal: `b40 lane4 ${taskId}`, ...task } },
});

// ------------------------------------------------------------------ installed-copy harness
// The ordinary installed path (b36/b37/b38/b39 lane pattern): npm pack ONCE per worker, `npm i -g`
// the real tarball into an isolated npm prefix with an isolated HOME. No registry, no machine state.
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b40-l4-inst-')));
  const packDir = path.join(base, 'pack');
  fs.mkdirSync(packDir);
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 600_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  if (!fs.existsSync(tgz)) throw new Error(`npm pack produced no tarball: ${out}`);
  const prefix = path.join(base, 'prefix');
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  const inst = spawnSync('npm', ['i', '-g', tgz, '--prefix', prefix, '--no-audit', '--no-fund'], { encoding: 'utf8', timeout: 600_000, env: { ...process.env, HOME: home } });
  if (inst.status !== 0) throw new Error(`the isolated global install failed: ${inst.stderr || inst.stdout}`);
  const pkgDir = path.join(prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit');
  const installedPackageJson = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(installedPackageJson)) throw new Error(`the installed package is missing: ${installedPackageJson}`);
  return {
    base, packDir, tgz, prefix, home, installedPackageJson, pkgDir,
    tarballName: path.basename(tgz),
    installedRel: (rel) => path.join(pkgDir, rel),
  };
};

export const ensureInstalled = () => {
  installPromise ??= Promise.resolve().then(() => { installCtx = buildInstall(); return installCtx; });
  return installPromise;
};

export const disposeInstalled = () => {
  if (installCtx?.base) fs.rmSync(installCtx.base, { recursive: true, force: true });
  installCtx = null;
  installPromise = null;
};

// Caller resolution for the installed-consumer evidence label: the imported surface must resolve
// INSIDE the isolated prefix. A source-level (worktree) caller never carries the label.
export const insideInstalledPrefix = (ctx, modulePath) => fs.realpathSync(modulePath).startsWith(`${fs.realpathSync(ctx.prefix)}${path.sep}`);

// Wall-clock measurement for the reported-time comparisons (the rows record measured durations,
// never invented numbers). Returns milliseconds at microsecond-ish precision (3 decimals), >= 0.
export const measureMs = (run) => {
  const t0 = process.hrtime.bigint();
  const value = run();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms: Math.max(0, Math.round(ms * 1000) / 1000), value };
};
