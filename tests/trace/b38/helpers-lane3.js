// @test-size large — honest resource profile: this shared module carries the real driving
// fixtures the b38 lane-3 rows need (temp git repos for the fingerprint/bundle drives, seeded
// sol-review state files, seeded mission stores). The drives themselves are in-process; the only
// child process in the lane is one dead-pid probe for the stale-lock recovery row.
//
// Batch 38 lane 3 — shared helper (mirrors tests/trace/b37/lane2-helpers.mjs machinery, adapted;
// SELF-CONTAINED — no cross-lane imports):
//   - SENTENCES is the single-source table of the 20 master sentences of this lane, byte-exact
//     from the master prompt source (requirements 056/117/155/159/178/196/208/216/239/249/270/
//     276/278/293 of V5-01 and 134/135/325/327/330/332 of V5-03), number prefix stripped;
//   - expectRowIdentity asserts the closure bar per row: sha16(master sentence) === the ledger
//     row's textSha, plus a flip-safe gap tie while the row is still partial (a done row carries
//     its tie in the closure record instead — never hard-require 'partial', anything else throws);
//   - rowTitle builds the b37 rowTitle title contract keyed by the FULL item id:
//     `[V5-WS:NNN] "<sentence>" — <drive>`.
//
// The real driving entry points this lane drives (pool-plan §"Lane 3 — Sol-review admission +
// Auto Decision artifacts (report)"):
//   .claude/ukit/runtime/sol-review.mjs (the runtime this repo's hooks run: command resolution,
//     task intake, turn markers, retry intents, locks, solObligations, fingerprints, bundles),
//   template_project/.claude/ukit/runtime/sol-review.mjs (the shipped copy of the same module),
//   template_project/.claude/ukit/runtime/mission/{goal,plan,store,journal}.mjs (Goal handoff
//     through the normal dispatcher + decision records),
//   template_project/.claude/ukit/index/decision-accept.mjs + decision-accept-route.mjs
//     (the auto-decision accept plane: policy, receipts, cache, controller fence),
//   src/decision/{accept,runtimeDecide,registry,protocol}.js (the src/ surfaces: typed
//     fallbacks, runtime decider, registry, wire protocol),
//   template_project/.claude/ukit/index/unic-decision.mjs (the standalone decision adapter),
//   template_project/.claude/ukit/runtime/execution-ledger.mjs (appendDecisionReceipt),
//   scripts/bench/speed-compare.mjs (the shipped comparator gates for measured comparisons),
//   docs/release/v5-trace/V5-01.json + V5-03.json (the ledgers this lane closes).
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha32 = (s) => createHash('sha256').update(String(s ?? '').trim(), 'utf8').digest('hex').slice(0, 32);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-3 master sentences, byte-exact (sha16-verified against the live ledger rows below
// by expectRowIdentity — a drift on either side fails loudly).
export const SENTENCES = {
  'V5-01:056': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of sol-review command resolution and task intake.',
  'V5-01:117': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of scope validation and source availability.',
  'V5-01:155': 'Use a credible measured comparison when selecting a new primitive for Goal handoff through the normal dispatcher.',
  'V5-01:159': 'Retain explicit requirement and scope references while changing Goal handoff through the normal dispatcher.',
  'V5-01:178': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of effective prompt revision and impact tracking.',
  'V5-01:196': 'Compare resume and durable recovery with related behavior that its existing callers legitimately depend on.',
  'V5-01:208': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of independent review of the exact requirement and candidate.',
  'V5-01:216': 'Use a credible measured comparison when selecting a new primitive for independent review of the exact requirement and candidate.',
  'V5-01:239': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of effective master-to-final-candidate reconciliation.',
  'V5-01:249': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along sol-review command resolution and task intake.',
  'V5-01:270': 'Confirm the relevant user-facing result or supported diagnostic of canonical task persistence and source references is usable in the normal workflow.',
  'V5-01:276': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect identity checks for original content after fresh-session retrieval.',
  'V5-01:278': 'Confirm affected dependents are verified before accepting identity checks for original content after fresh-session retrieval on the integrated result.',
  'V5-01:293': 'Confirm the relevant user-facing result or supported diagnostic of requirement mapping and applicability is usable in the normal workflow.',
  'V5-03:134': 'Verify which component owns the persistent or externally visible effect along ordinary task classification and applicable guidance.',
  'V5-03:135': 'Compare intake and Playbook with related behavior that its existing callers legitimately depend on.',
  'V5-03:325': 'Exercise a material ambiguity and observe focused evidence collection.',
  'V5-03:327': 'Record applicable source, revision, caller, and proof in A13.',
  'V5-03:330': 'Reconcile receipt, actual result, and requested scope before finalizing intake and Playbook.',
  'V5-03:332': 'Inspect real case selection and result scope before calling intake and Playbook verified.',
};

// Flip-safe gap tie: every lane-3 row's recorded ledger gap (the batch-23 re-triage text, also on
// the stale-tail V5-03:134 gap) still names the missing artifact with the exact phrase below —
// the fragment this lane's proof closes. Asserted only while the row is partial; a done row
// carries its tie in the auditor-gated closure record instead (b34/b36/b37 pattern — never
// hard-require 'partial').
export const GAP_TIE = 'no recorded evidence artifact yet';

export const wsOf = (itemId) => itemId.split(':')[0];
export const idOf = (itemId) => itemId.split(':')[1];

const ledgerCache = new Map();
export const ledgerRow = (itemId) => {
  const ws = wsOf(itemId);
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === idOf(itemId));
  if (!req) throw new Error(`ledger row ${itemId} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(exact master sentence) 16-hex
// prefix === the row's ledger textSha, plus the flip-safe gap tie while the row is partial.
export const expectRowIdentity = (itemId) => {
  const row = ledgerRow(itemId);
  const got = sha16(SENTENCES[itemId]);
  if (got !== row.textSha) throw new Error(`${itemId} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP_TIE)) throw new Error(`${itemId} partial gap no longer names the closed behaviour (${GAP_TIE})`);
  } else if (row.status !== 'done') {
    throw new Error(`${itemId} unexpected ledger status ${row.status}`);
  }
  return row;
};

// The it() title contract: byte-contains the `[V5-WS:NNN]` item id prefix AND the exact master
// sentence in quotes (asserted against vitest's current test name by the driving tests).
export const rowTitle = (itemId, suffix) => `[${itemId}] "${SENTENCES[itemId]}"${suffix ? ` — ${suffix}` : ''}`;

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
// git init + one seed commit, so currentFingerprint/diffBase/buildBundle have a real HEAD.
export const makeGitRepo = (root, files = { 'doc.md': '# b38 lane3 fixture\n' }) => {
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

// ------------------------------------------------------------------ median of real samples
export const medianOf = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[(s.length / 2) - 1] + s[s.length / 2]) / 2;
};

// ------------------------------------------------------------------ entry-point contract
export const SOL_REVIEW_ENTRY = '.claude/ukit/runtime/sol-review.mjs';
export const SOL_REVIEW_SHIPPED_ENTRY = 'template_project/.claude/ukit/runtime/sol-review.mjs';
export const SOL_ADVISOR_ENTRY = '.claude/ukit/runtime/sol-advisor.mjs';
export const GOAL_ENTRY = 'template_project/.claude/ukit/runtime/mission/goal.mjs';
export const PLAN_ENTRY = 'template_project/.claude/ukit/runtime/mission/plan.mjs';
export const STORE_ENTRY = 'template_project/.claude/ukit/runtime/mission/store.mjs';
export const JOURNAL_ENTRY = 'template_project/.claude/ukit/runtime/mission/journal.mjs';
export const DECISION_ACCEPT_ENTRY = 'template_project/.claude/ukit/index/decision-accept.mjs';
export const DECISION_ACCEPT_ROUTE_ENTRY = 'template_project/.claude/ukit/index/decision-accept-route.mjs';
export const UNIC_DECISION_ENTRY = 'template_project/.claude/ukit/index/unic-decision.mjs';
export const EXECUTION_LEDGER_ENTRY = 'template_project/.claude/ukit/runtime/execution-ledger.mjs';
export const SRC_ACCEPT_ENTRY = 'src/decision/accept.js';
export const SRC_RUNTIME_DECIDE_ENTRY = 'src/decision/runtimeDecide.js';
export const SRC_REGISTRY_ENTRY = 'src/decision/registry.js';
export const SRC_PROTOCOL_ENTRY = 'src/decision/protocol.js';
export const SPEED_COMPARE_ENTRY = 'scripts/bench/speed-compare.mjs';

// The lane's real entry points exist, and the raw source of the driven surfaces resolves the
// owning code for every recorded owner-component claim (byte-exact raw source substrings).
export const expectEntryPoints = () => {
  const rels = [
    SOL_REVIEW_ENTRY, SOL_REVIEW_SHIPPED_ENTRY, SOL_ADVISOR_ENTRY, GOAL_ENTRY, PLAN_ENTRY, STORE_ENTRY, JOURNAL_ENTRY,
    DECISION_ACCEPT_ENTRY, DECISION_ACCEPT_ROUTE_ENTRY, UNIC_DECISION_ENTRY, EXECUTION_LEDGER_ENTRY,
    SRC_ACCEPT_ENTRY, SRC_RUNTIME_DECIDE_ENTRY, SRC_REGISTRY_ENTRY, SRC_PROTOCOL_ENTRY, SPEED_COMPARE_ENTRY,
    TRACE_DIR, `${TRACE_DIR}/V5-01.json`, `${TRACE_DIR}/V5-03.json`,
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
