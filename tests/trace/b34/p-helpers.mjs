// @test-size small
// Shared helpers for the b34 process-step lane (P) tests — batch-33 pattern
// (tests/trace/b33/p-process-steps-helpers.mjs). All read-only over the committed tree: the ledger
// rows (docs/release/v5-trace/V5-xx.json) and git ls-files. The lane-P closure bar is unchanged from
// batch 33: a row closes only when its family driving test drives the REAL entry point, asserts every
// clause of the exact master sentence (identity by textSha), and an independent read-only auditor
// ACCEPTs it via the later apply script — this lane produces the evidence + the rows file only; the
// ledger flip happens through the auditor-gated apply-b34 flow, never in the lane.
//
// The 25 pooled lane-P rows (b34/PLAN-b34.md §Pool + /Volumes/KHOA_EXTENAL/ukit-release-tmp/b34/
// b34-pool.json verbatim gaps; every row's ledger textSha re-verified against
// docs/release/v5-trace/V5-xx.json):
//   447 ×8  V5-03,04,07,08,09,10 (poolable) + V5-14,15 (unclear-but-pooled — the gap's own disjunct
//           is "installed-host OR packaged-entry run"; the packaged-entry half is driven: real npm
//           pack + unpacked-tarball entry-point invocation, the bar b33 lane I passed for 455)
//   446 ×2  V5-15,17 · 449 ×2  V5-03,17 · 498 ×2  V5-07,08 · 023 ×2  V5-09,13 · 026 ×3  V5-07,08,09
//   471 ×1  V5-20 (airtight: real publish-guard reevaluation on real change events + live remote state)
//   461 ×5  V5-02,05,06,17,20 (post-publish determination records tied to THIS batch's candidate —
//           mechanism + driving test now, closure gated on the real publish in the apply/verify order)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Vitest-free by design: the rows-file generator imports this module outside a vitest run, so
// assertions here throw plain Errors (a test failure in-run, a loud refusal in the generator).
const assert = (condition, message) => { if (!condition) throw new Error(message); };

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// One 16-hex textSha per family (one master sentence per family; b34-pool.json 0 mismatches).
// drivingTest is the committed file that drives the family's real entry point; drivingTitleOf(id, ws)
// is the byte-exact it() title the family's rows cite — per-workstream titles (each workstream's
// clause names the entry points it requires), all literal in their file (the rows-file refs and the
// later auditor's ref walk match them byte-exact).
export const SENTENCES = {
  '447': {
    text: 'Use existing final check, review, and acceptance entry points on the exact integrated candidate.',
    drivingTest: (ws) => `tests/trace/b34/p-finalcheck-447-${['V5-09', 'V5-10', 'V5-14', 'V5-15'].includes(ws) ? 'b' : 'a'}.test.js`,
    drivingTitleOf: (ws) => `[${ws}:447] final check, review and acceptance entry points are driven on the exact integrated candidate: verify-release phase list, publish-guard argv + review-receipt gates, packaged tarball entry-point drive`,
  },
  '446': {
    text: 'Record the actual environment, invocation, expected result, observed result, and terminal status.',
    drivingTest: () => 'tests/trace/b34/p-records-446-449.test.js',
    drivingTitleOf: (ws) => `[${ws}:446] a real record-entry-point run records the actual environment, invocation, expected result, observed result and terminal status`,
  },
  '449': {
    text: 'Re-run affected evidence after integration, source change, or material owner steering.',
    drivingTest: () => 'tests/trace/b34/p-records-446-449.test.js',
    drivingTitleOf: (ws) => `[${ws}:449] affected evidence is re-run and re-recorded after a real source change in a temp worktree copy`,
  },
  '498': {
    text: 'Keep task evidence and decisions reusable for subsequent authorized v5 workstreams.',
    drivingTest: () => 'tests/trace/b34/p-reuse-498.test.js',
    drivingTitleOf: (ws) => `[${ws}:498] batch-33 task evidence and decisions are kept reusable: a new subsequent-workstream consumer re-validates and reuses them`,
  },
  '023': {
    text: 'Read all applicable repository and project instructions along the affected normal entry paths.',
    drivingTest: () => 'tests/trace/b34/p-entrypaths-023-026.test.js',
    drivingTitleOf: (ws) => `[${ws}:023] all applicable repository and project instructions are readable along the affected normal entry paths of a real installed consumer`,
  },
  '026': {
    text: 'Identify the exact installed host or adapter and its current supported capabilities.',
    drivingTest: () => 'tests/trace/b34/p-entrypaths-023-026.test.js',
    drivingTitleOf: (ws) => {
      const host = { 'V5-07': 'claude-code', 'V5-08': 'omp', 'V5-09': 'codex' }[ws];
      return `[${ws}:026] the exact installed host ${host} is identified with its current supported capabilities by real probes`;
    },
  },
  '471': {
    text: 'Reevaluate affected proof and authority when source, package, or intended channel changes.',
    drivingTest: () => 'tests/trace/b34/p-reeval-471.test.js',
    drivingTitleOf: () => '[V5-20:471] affected proof and authority are reevaluated through the real publish-guard on real source, package and intended-channel change events',
  },
  '461': {
    text: '[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope.',
    drivingTest: () => 'tests/trace/b34/p-delivery-scope.test.js',
    drivingTitleOf: (ws) => `[${ws}:461] the delivery-scope determination for this verified slice is recorded carried-forward into the open v5 integration and tied to the published candidate`,
  },
};

// The pooled workstreams per family (exact row lists from the task scope; verified against
// b34-pool.json and the ledger).
export const POOLS = {
  '447': ['V5-03', 'V5-04', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-14', 'V5-15'],
  '446': ['V5-15', 'V5-17'],
  '449': ['V5-03', 'V5-17'],
  '498': ['V5-07', 'V5-08'],
  '023': ['V5-09', 'V5-13'],
  '026': ['V5-07', 'V5-08', 'V5-09'],
  '471': ['V5-20'],
  '461': ['V5-02', 'V5-05', 'V5-06', 'V5-17', 'V5-20'],
};

export const ROWS = Object.entries(POOLS).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));
export const ROW_COUNT = ROWS.length; // 25

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  assert(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Sentence identity for one pooled row: sha256(exact master sentence) prefix === the family textSha
// AND the row's ledger textSha.
export const expectSentenceIdentity = (ws, id) => {
  const fam = SENTENCES[id];
  const got = sha16(fam.text);
  assert(got === FAM_SHA[id], `${ws}:${id} sha256(master sentence) prefix === the family textSha (got ${got})`);
  assert(got === ledgerRow(ws, id).textSha, `${ws}:${id} ledger textSha matches the exact master sentence`);
};

// Every family's textSha ( asserted once per file against the pool): the pool's fixed textShas.
export const FAM_SHA = {
  '447': 'aa7982d69c789cc7',
  '446': '2b03b8519debdff2',
  '449': '251aef17c2e86c0c',
  '498': '50c93dbe703774a0',
  '023': '0fbc9f6c7195f31f',
  '026': 'ec60e23bc10f46e6',
  '471': '6e45e89d3994dcb9',
  '461': 'f8605e2fb4f6ed1a',
};

// Temp-dir fixture helper with teardown (testing-quality: every fixture releases what it builds).
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    teardown: () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); },
  };
};

// ---------------------------------------------------------------------------
// The pinned per-row records (the per-row basis the rows file carries verbatim; each driving test
// re-drives the real entry points and asserts the pinned fragments against the fresh capture so the
// pinned record cannot drift from the real machinery). Dated 2026-12-19 (the drive date). Volatile
// values (fingerprints, tarball hashes, node versions) are never pinned — the driving tests bind
// them at drive time.
// ---------------------------------------------------------------------------

// 447 — which entry points each workstream's clause requires (its own ledger gap wording).
const FINALCHECK_CLAUSE = {
  'V5-03': 'the release gates exist (publishGuard) — this record is the RUN of the final check, review and acceptance entry points on the exact candidate the gates bind',
  'V5-04': 'the release-gate evidence on the exact candidate becomes a standing machine-driven test, not a live-only artifact',
  'V5-07': 'the existing final check/review/acceptance run on the exact integrated candidate is standing and machine-driven',
  'V5-08': 'the existing final check/review/acceptance run on the exact integrated candidate is standing and machine-driven',
  'V5-09': 'the prepublishOnly wiring (package.json scripts.prepublishOnly = node ./scripts/release/publish-guard.mjs) now has a standing test driving the wired gate end to end',
  'V5-10': 'the prepublishOnly publish-guard run with verification evidence is driven as a standing test on the exact candidate',
  'V5-14': 'the packaged-entry half of the gap\'s own disjunct ("no installed-host or packaged-entry run"): a real npm pack tarball is built, unpacked, and its entry points are invoked — the packaged scripts/release/release-steps.mjs step list is imported and the packaged publish-guard.mjs is invoked (installed copy fails closed, maintainer-only)',
  'V5-15': 'the packaged-entry half of the gap\'s own disjunct ("no installed-host or packaged-entry run"): a real npm pack tarball is built, unpacked, and its entry points are invoked — the packaged scripts/release/release-steps.mjs step list is imported and the packaged publish-guard.mjs is invoked (installed copy fails closed, maintainer-only)',
};
export const basis447 = (ws) =>
  `${ws}:447 dated record (recorded 2026-12-19): the existing final check, review and acceptance entry points are driven on the EXACT integrated candidate bytes — (1) final check: the official verify-release phase list (scripts/release/release-steps.mjs releaseSteps) imported from the REAL npm pack tarball entry point (packaged scripts/release/release-steps.mjs) and byte-identical to the repo step list the publish-guard binds result.json phases to; (2) review: the publish-guard review-receipt gates driven through the real scripts/release/publish-guard.mjs subprocess — a receipt with a foreign schema is refused ("is not 'ukit-release-review-receipt/1'") and a non-APPROVED final verdict is refused ("final delta verdict must be exactly APPROVED"); (3) acceptance: the publish-guard argv gate driven (missing evidence args, unknown argument, missing --check-remote value — exit-2 usage refusals) plus the packaged installed-copy drive (packaged publish-guard.mjs fails closed: the release gate is maintainer-only); candidate binding: the exact candidate bytes are sha256-bound (repo candidateFingerprint at drive time + sha256 over the sorted packaged tarball contents, the b33 candidate-fingerprint pattern; packaged package.json version equals the repo package.json version) — ${FINALCHECK_CLAUSE[ws]}. Driving test: ${SENTENCES['447'].drivingTest(ws)}#${SENTENCES['447'].drivingTitleOf(ws)}`;

// 446 — expected results are defined before the run and pinned per workstream.
export const EXPECTED_446 = {
  'V5-15': 'the OS temp path is recognized outside the project and the in-project path is not (isOsTempPath positive/contrast pair)',
  'V5-17': 'the Vietnamese and the English queries each yield a non-empty recall term list and the two lists are distinct (termsOf)',
};
export const basis446 = (ws) =>
  `${ws}:446 dated record (recorded 2026-12-19): a real record-entry-point run (template_project/.claude/ukit/runtime/execution-ledger.mjs recordExecutionReceipt into a disposable git consumer) records all five fields ACTUAL — environment (platform/node/cwd captured from the real drive process, non-empty), invocation (the real node -e drive of the shipped module: ${ws === 'V5-15' ? 'template_project/.claude/ukit/runtime/safe-patch-core.mjs isOsTempPath' : 'template_project/.claude/ukit/runtime/mission/recall.mjs termsOf'}), expected result (defined BEFORE the run: "${EXPECTED_446[ws]}"), observed result (the real captured stdout of the drive, parsed from the drive process output), terminal status (exit 0 / the success banked by the real record entry point) — and the banked ledger receipt carries the invocation + observed + terminal fields from the real execution ledger (receipt.command === the real invocation, receipt.success true, receipt.taskInstanceId bound). Driving test: ${SENTENCES['446'].drivingTest(ws)}#${SENTENCES['446'].drivingTitleOf(ws)}`;

// 449 — the temp-worktree-copy re-run event, per workstream.
export const RERUN_449 = {
  'V5-03': { module: 'template_project/.claude/ukit/index/decision-accept.mjs', copy: 'single-file copy (the module imports nothing)', observable: 'the shipped accept-policy positive/contrast pair plus the B34_RERUN_MARKER export' },
  'V5-17': { module: 'template_project/.claude/ukit/runtime/mission/recall.mjs', copy: 'whole installed runtime tree copy (template_project/.claude/ukit — the module\'s import closure)', observable: 'the shipped recall terms for the Vietnamese and English queries plus the B34_RERUN_MARKER export' },
};
export const basis449 = (ws) => {
  const r = RERUN_449[ws];
  return `${ws}:449 dated record (recorded 2026-12-19): a real re-run event — targeted check run 1 (real node -e drive of ${r.module} through ${r.copy} inside a temp git worktree copy; the main worktree is never touched) recorded through the real record entry point (recordExecutionReceipt); a small source change (B34_RERUN_MARKER run-1 → run-2) is committed in the temp worktree copy; the SAME check is re-run against the changed bytes and its re-run evidence is RE-RECORDED — the ledger then carries two verification receipts for the same invocation with strictly ordered timestamps, the observed outputs differ with the marker (run-1 vs run-2) and the changed source bytes hash differently — the master sentence's source-change disjunct is driven on real bytes; the integration and owner-steering disjuncts stay the honest boundary of this record. Driving test: ${SENTENCES['449'].drivingTest(ws)}#${SENTENCES['449'].drivingTitleOf(ws)}`;
};

// 498 — which prior batch-33 accepted records each workstream's consumer reuses (all accepted in
// docs/release/evidence/v5-batch33-closures.json; re-verified at drive time).
export const PRIOR_498 = {
  'V5-07': ['V5-07:037', 'V5-07:455'],
  'V5-08': ['V5-08:037', 'V5-08:455'],
};
export const basis498 = (ws) =>
  `${ws}:498 dated record (recorded 2026-12-19): task evidence and decisions are kept reusable — the committed batch-33 closure evidence (docs/release/evidence/v5-batch33-closures.json) is consumed by a NEW subsequent-workstream consumer (the batch-34 lane-P driving test): this workstream's prior accepted records (${PRIOR_498[ws].join(', ')}) are located by item, re-validated NOW (outcome accepted, textSha equal to the ledger textSha, every cited ref resolving in the current tree by tracked file + exact it() title), the recorded first-seam decision (080f5542…, the earliest commit introducing the UKIT_TEST_FAULT_AT production seam) is re-verified against the current git history (the pinned commit exists and the pinned seam file src/core/installJournal.js still carries the seam), and the batch-33 accepted-set decision is consumed to gate this batch (no batch-34 lane-P row duplicates an already-accepted batch-33 item) — evidence and decisions from a prior authorized v5 workstream demonstrably drive subsequent authorized v5 work. Driving test: ${SENTENCES['498'].drivingTest(ws)}#${SENTENCES['498'].drivingTitleOf(ws)}`;

// 023 — the entry paths each workstream's normal path reads (enumerated explicitly).
const ENTRY_PATHS_023 = {
  'V5-09': 'the agent-session entry paths (project-root CLAUDE.md and AGENTS.md, the .omp/AGENTS.md entry path, the docs context-tier baseline docs/PROJECT.md + docs/MEMORY.md + docs/CODE_MAP.md and the installed .claude/ukit runtime instruction tier)',
  'V5-13': 'the same agent-session entry paths (project-root CLAUDE.md and AGENTS.md, the .omp/AGENTS.md entry path, the docs context-tier baseline docs/PROJECT.md + docs/MEMORY.md + docs/CODE_MAP.md, the installed .claude/ukit runtime instruction tier) plus the AI_HANDOFF run-cursor instructions the workstream\'s normal path reads (docs/AI_HANDOFF/RULES.md + docs/AI_HANDOFF/ACTIVE.md)',
};
export const basis023 = (ws) =>
  `${ws}:023 dated record (recorded 2026-12-19): all applicable repository and project instructions are read along the affected normal entry paths of a REAL installed consumer — the real install pipeline entry point (runInstallPipeline, manifests/platform.full.yaml + manifests/platform.user.yaml) installs the current candidate's instruction set into a disposable consumer, and the installed instruction files are read back along the normal entry paths (${ENTRY_PATHS_023[ws]}) — each exists, is non-empty, and the installed CLAUDE.md cross-references the entry-path artifacts (docs/PROJECT.md, docs/MEMORY.md, the .claude/ukit runtime instructions), so the instructions are reachable and readable on the paths an authorized session actually enters through. Driving test: ${SENTENCES['023'].drivingTest(ws)}#${SENTENCES['023'].drivingTitleOf(ws)}`;

// 026 — the identified host per workstream (the exact installed host this slice runs on) and its
// real installed CLI binary (driven on this machine).
export const HOST_026 = { 'V5-07': 'claude-code', 'V5-08': 'omp', 'V5-09': 'codex' };
export const HOST_CLI_026 = { 'claude-code': 'claude', 'omp': 'omp', 'codex': 'codex' };
export const basis026 = (ws) => {
  const host = HOST_026[ws];
  const cli = HOST_CLI_026[host];
  return `${ws}:026 dated record (recorded 2026-12-19): the exact installed host or adapter and its current supported capabilities are identified by real probes — the shipped detector (detectHost, src/core/agentRuntime/adapters.js) resolves ${host} from its own documented env markers and refuses to guess (ambiguous or absent markers resolve null), the lane probe (probeHostAdapter('${host}'), live host E2E declared) reports the lane's supported status with the owned completion API (eventStore-journal) and the runner primitives actually available on this platform (spawn, processGroupKill, livenessProbe), the subagent-orchestration capability surface (probeSubagentCapabilities('${host}')) reports the current per-capability statuses with their typed reasons — never fabricated control: the owned completionSignal is supported, fork is unsupported (no_host_state_inheritance_api) and host-API-less cells stay unsupported/advisory exactly as the frozen lane baselines say — and the real installed host CLI is driven on this machine (${cli} --version, version output recorded). Driving test: ${SENTENCES['026'].drivingTest(ws)}#${SENTENCES['026'].drivingTitleOf(ws)}`;
};

// 471 — the airtight reevaluation record (real machinery verdicts on real changed bytes + live
// remote state; addresses the documented V5-02/V5-20 baseline-obstacle track record).
export const basis471 = () =>
  'V5-20:471 dated record (recorded 2026-12-19): affected proof and authority are REEVALUATED through the real publish-guard (scripts/release/publish-guard-core.mjs, the shipped gate the ship chain runs) on real change events, not a fixture-only simulation — (1) SOURCE change: a verify PASS bound to a temp git worktree copy\'s fingerprint is driven through the real publish-guard subprocess after a real byte change to that copy\'s source and the guard REFUSES with candidate drift ("Re-run \'yarn release:verify\'") — the old proof no longer applies to the changed bytes; (2) PACKAGE change: the copy\'s package.json version is bumped (the candidate fingerprint changes with it) and the stale review receipt is refused twice — receipt fingerprint drift, then receipt version/candidate identity mismatch ("receipt targets version \'…\' but package.json is \'…\'") — the prior APPROVED authority no longer authorizes the changed package; (3) INTENDED CHANNEL change: the live remote-provenance authority gate (checkRemoteProvenance) is driven on real origin state — the actually-published 5.2.77 PASSES (git tag + GitHub Release both present on origin) while a never-published version REFUSES fail-closed with "remote tag missing" — the authority reevaluation is state-sensitive per intended channel, decided by the real remote, never by a stub. The V5-02/V5-20 baseline-obstacle track record is addressed by driving real machinery verdicts on real changed bytes plus live remote state. Driving test: tests/trace/b34/p-reeval-471.test.js#[V5-20:471] affected proof and authority are reevaluated through the real publish-guard on real source, package and intended-channel change events';

// 461 — the delivery-scope determination mechanism + the explicit publish gate in every basis.
export const basis461 = (ws) =>
  `${ws}:461 dated record (recorded 2026-12-19): the delivery-scope determination mechanism for this verified slice is implemented and machine-checked — scripts/release/delivery-scope-determination.mjs (buildDeliveryScopeDetermination + CLI) emits the ukit-delivery-scope-determination/1 record with one entry per V5 workstream slice, every entry carrying the tied-to-candidate fields (published version + candidate fingerprint) plus the per-slice determination (default "carried-forward into the open v5 integration task"; an owner flag names a slice final-delivery) and the evidence pointer (this batch's closures evidence + the driving test); the driving test runs the generator against a fixture version/fingerprint and asserts the schema, the per-slice entries, the candidate-binding fields in EVERY entry, and publishGate.required = true on every record — the closure of ${ws}:461 completes ONLY when the batch's real publish supplies the real published version + candidate fingerprint (the apply/verify order gates this; the record is regenerated against the published candidate at flip time). Driving test: tests/trace/b34/p-delivery-scope.test.js#${SENTENCES['461'].drivingTitleOf(ws)}`;
