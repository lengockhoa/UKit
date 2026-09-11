# PLAN — Cycle C12: long-task decomposition + anti-hang resilience

Date: 2026-09-12 · Base: `main` · Origin: `docs/AI_HANDOFF/PROPOSAL-C12-long-task-resilience.md` (approved)
Feeds: TASK-014, TASK-015, TASK-016 (next free numbers; TASK-010 is a permanent numbering gap)

## §1 Intent

A single handoff task can run 30-40+ minutes while holding ALL of its work in one agent turn.
C11 proved the failure mode: one streaming stall (`StreamIdleTimeoutError` after ~300s) killed the
turn and everything not yet written to disk was lost. Network-layer fixes shipped in 2.3.16; they do
not help when the task itself is simply too big. C12 makes long tasks land work to disk continuously,
gives the planner a quantitative gate for oversized tasks, and gives the runtime a wall-clock watchdog
that cuts a task and keeps the cycle running instead of hanging.

Success looks like:
1. Every task the planner marks `ready` has been measured against explicit size criteria —
   `needs_breakdown` becomes data (validator output), not prose judgment.
2. Executors append timestamped `## Progress` entries and make milestone commits on their worktree
   branch, so a killed turn loses at most one milestone; a respawn resumes from the last green one.
3. A watchdog hook measures wall-clock per in-flight task: soft budget → visible checkpoint/split
   advisory; hard budget → auto-split instruction and the cycle continues (P0 decision), with
   `pause` still selectable via config.

**P0 decisions (user answers, verbatim):**
- Q: "Chạy handoff cycle C12 để implement 3 task trong proposal ngay bây giờ?" →
  A: "Chạy luôn (Recommended)".
- Q: "Khi task vượt hard budget (ví dụ 30 phút), watchdog nên làm gì?" → A: "Tự cắt + chạy tiếp".

**Binding consequences of the P0 answers** (override the proposal where they conflict):
- Proposal §5 "Rejected for C12: auto-split-and-continue" is OVERRIDDEN. The watchdog hard-budget
  policy IS auto-split: cut the remainder into a new `TASK-0xx-b` (carrying unresolved Acceptance
  Criteria + a reference to the last green milestone), mark the split in the original task's
  Discussion/Progress, emit a VISIBLE message, and continue the cycle. Config gains
  `handoff.taskBudgets.hardPolicy: "split" | "pause"` with default `"split"`.
- Budget defaults approved as-is: S soft 8 / hard 15, M 15 / 30, L 25 / 45 minutes;
  `handoff.milestoneIntervalMin: 5`.
- Milestone commits inside worktrees (slight executor TDD contract change) are approved.

## §2 Scope

**In-scope:**
- TASK-014 — task-budget validator: new `src/core/taskBudgetValidator.js` + shipped CLI twin
  `task-budget-validator.mjs` in `.claude/ukit/index/` + planner agent contract runs it before
  marking any task `ready`.
- TASK-015 — executor milestone protocol: `## Progress` section in the task template, milestone
  commits allowed inside worktrees, scope-drift restatement rule, resume-from-last-green contract
  in the feature-implementer agent + handoff-fullstack command doc, plus a small pure guard module
  (`src/core/taskProgressGuard.js`) that turns Progress hygiene into checkable data.
- TASK-016 — wall-clock watchdog hook: `task-watchdog.sh` + `task-watchdog.mjs` runtime module,
  settings wiring + manifest entry, `handoff.taskBudgets` / `milestoneIntervalMin` / `hardPolicy`
  config seed.

**Out-of-scope for this cycle (recorded, not forgotten):**
- Task-level resume carried by `handoff-resume.sh` itself — rides along via the template `## Progress`
  contract only; no resume-hook code change (proposal direction D, minimal form).
- Rewriting completion-gate valves or the omp bridge (proposal F: already solved at turn level).
- CHANGELOG/version/release record — C12 has no release task by spec; record at the next release
  cycle (reviewers: the template's "Docs/CHANGELOG" checkbox is explicitly N/A this cycle).
- Rewriting `src/core/runtimeConfig.js` — grounded correction, see §3 decision 1.

**Same-wave file-disjointness (verified — 3 tasks, all `Dependencies: none`, zero shared files):**

| task | owns (committed truth) | active mirrors (same wave, byte-identical pairs) | tests |
|---|---|---|---|
| TASK-014 | `src/core/taskBudgetValidator.js` (new), `templates/.claude/ukit/index/task-budget-validator.mjs` (new), `templates/.claude/agents/handoff-planner.md`, `templates/.omp/agents/handoff-planner.md` | `.claude/ukit/index/task-budget-validator.mjs`, `.claude/agents/handoff-planner.md`, `.omp/agents/handoff-planner.md` | `tests/core/taskBudgetValidator.test.js` (new), `tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` (new) |
| TASK-015 | `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md`, `docs/AI_HANDOFF/tasks/_TEMPLATE.md`, `templates/.claude/agents/feature-implementer.md`, `templates/.omp/agents/feature-implementer.md`, `templates/.claude/commands/ukit/handoff-fullstack.md`, `src/core/taskProgressGuard.js` (new) | `.claude/agents/feature-implementer.md`, `.omp/agents/feature-implementer.md`, `.claude/commands/ukit/handoff-fullstack.md` | `tests/core/taskProgressGuard.test.js` (new), `tests/handoff/cycle12/milestoneProtocol.test.mjs` (new) |
| TASK-016 | `templates/.claude/hooks/task-watchdog.sh` (new), `templates/.claude/ukit/runtime/task-watchdog.mjs` (new), `templates/.claude/settings.json`, `manifests/platform.full.yaml`, `templates/ukit/storage/config.json` | `.claude/hooks/task-watchdog.sh`, `.claude/ukit/runtime/task-watchdog.mjs`, `.claude/settings.json`, `.ukit/storage/config.json` (main tree only — untracked) | `tests/hooks/taskWatchdog.test.js` (new) |

Note on counting: template + active mirror pairs are ONE logical file unit (edit together,
byte-identical). TASK-014/015 list many paths but only 4 / 6 logical units — planner validators
should learn to count units, not raw paths (TASK-014 Discussion carries this note).

## §3 Approach

**Split-gate (TASK-014).** Pure module parses a TASK-xxx.md and returns
`{ verdict: 'ok' | 'needs_breakdown', reasons: [{ criterion, detail }] }`. Criteria (proposal §5.1):
target files > 3, test-case rows > 8, estimated verification minutes > 10, "investigate/first"
phrasing in Goal, missing required gate sections. The verification-minutes estimator stays dumb and
table-driven: known command prefixes → fixed minutes (`yarn test:release-core` → 3; `yarn vitest run`
→ 0.5 per file argument; `node scripts/release/verify-release.mjs` → 2; unknown → 1 flat), sum and
compare. CLI surface: a shipped self-contained twin at `.claude/ukit/index/task-budget-validator.mjs`
(`node .claude/ukit/index/task-budget-validator.mjs <TASK-file>`, prints `VERDICT:` first line, always
exit 0 — advisory). Why a twin: user installs have no `src/`, and this matches the existing
`.claude/ukit/index/` twin pattern (route-task.mjs, extract-image.mjs); twin constants are locked to
the src module by a source-grep test (same pattern as `tests/consistency/executionContractSync.test.js`).
Planner agent contract gains: run the validator before marking `ready`; `needs_breakdown` verdict
requires either a split or a one-line dismissal in the task Discussion. Rejected: a flag on an
existing `ukit` CLI command — the planner (an agent, not the CLI) is the consumer, and index-dir
helpers are exactly where planner-facing scripts already live.

**Milestone protocol (TASK-015).** Template gains `- Size: S|M|L` header field (runtime budgets key
off it; default M when missing) and a `## Progress` section with a fixed entry format:
`- <ISO-8601 timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<one-line why>`.
feature-implementer contract gains: every `handoff.milestoneIntervalMin` (default 5) of wall-clock OR
at each RED→GREEN→verify milestone, append a Progress entry AND make a milestone commit on the
worktree branch; a respawned executor reads `## Progress` and continues from the last green milestone;
copy-back is untouched because it diffs `git diff --name-only` against base, so intermediate commits
are free (this statement goes INTO the agent doc so no executor fears committing).
`handoff-fullstack.md` 3b's absolute "DO NOT run: git add, git commit, git push" line is scoped down
to "no commits outside your worktree, never push" — otherwise the spawn prompt and the agent contract
would contradict each other. Coupling decision per the C12 brief: the Progress-hygiene checker is a
SEPARATE tiny module (`src/core/taskProgressGuard.js`), not an extension of TASK-014's validator —
keeps same-wave files disjoint; the watchdog does not import it either (shipped runtime twins cannot
import `src/`), it keeps its own minimal parser instead (documented twin, like route-task.mjs).

**Watchdog (TASK-016).** Sibling runtime module `.claude/ukit/runtime/task-watchdog.mjs` + hook
`task-watchdog.sh` wired on **Stop** and **PostToolUse(Edit|Write)** (4s timeouts). State:
`.ukit/storage/cache/task-watchdog/state.json` records per-task `firstSeen` on the first sighting of
`Status: in_progress` — total elapsed is `now − firstSeen` (progress appends do NOT reset the clock,
or a task could run forever by trickling entries; the newest Progress timestamp is used only to point
the resume message at the last green milestone). Soft overrun → visible advisory (`systemMessage`,
exit 0, context-window-guard style). Hard overrun → `hardPolicy: split` (default): on Stop emit
`{ decision: "block", reason: <VISIBLE split instruction naming TASK-0xx-b, unresolved ACs, last
green milestone> }` — blocking the stop IS the "continue the cycle" half; capped at 2 blocks per task
then degrades to advisory (MAX_CONTINUATIONS pattern, fail-open). `hardPolicy: pause` → advisory with
pause instruction, never blocks. On PostToolUse the hook NEVER emits `decision` (that would block the
edit itself), only advisories. Self-deadline 3s, async I/O, fail-open everywhere (handoff-resume.sh
pattern). Config seeded in `templates/ukit/storage/config.json`.

**Grounded corrections to the C12 brief (verified against source, kept as decisions):**
1. "handoff.* defaults generated via `src/core/runtimeConfig.js`" — not how this repo works:
   `buildDefaultRuntimeConfig()` (runtimeConfig.js:62-247) has NO `handoff` key; the handoff section
   is seeded by `templates/ukit/storage/config.json` and merged through `mergeObjects`. The live
   `.ukit/storage/config.json` is gitignored. So TASK-016 seeds defaults in the template config +
   hardcodes identical fail-open defaults in the watchdog module; `src/core/runtimeConfig.js` stays
   untouched (also keeps `tests/consistency/executionContractSync.test.js` blast radius at zero).
2. Per-task `started_at` — the execution ledger is session-keyed turn evidence
   (`exec-ledger/<sessionId>.json`); task budgets are task-keyed wall-clock. Wrong shape to extend;
   the watchdog keeps its own state file and never touches `execution-ledger.mjs` (0 shared lines
   with the completion gate → no regression surface in the 963-line stop gate).
3. Hook tests that must run in worktrees read the `templates/` copy and spawn in a temp sandbox
   (exact pattern of `tests/hooks/handoffResumeHook.test.js`); tests reading gitignored active
   mirrors (`tests/consistency/configDocsSync.test.js`, `tests/manifest/settingsHookCoverage.test.js`
   live-settings block) are main-tree-only and listed as environmentally failing inside worktrees
   (C11 learning: ~11-12 ENOENT failures, main-tree baseline 1473/1473).

## §4 Test Plan

Combined plan; per-task TDD tables live in the task files. No regression type — this cycle adds
behavior, it does not fix a bug (the C11 stall is already mitigated; C12 bounds the blast radius).

| Type | Test Name | Expected |
|---|---|---|
| happy | validator: well-formed small task → ok | 1 target file, 4 test rows, ≤10 est. min, clean Goal → `{verdict:'ok', reasons:[]}` |
| edge boundary | validator: exactly at thresholds → ok | exactly 3 files, 8 rows, 10.0 min → `ok` (violation requires strictly greater) |
| edge threshold | validator: 9 test rows / 4 files → needs_breakdown | verdict `needs_breakdown`, reasons name `test-case-count` and `target-file-count` |
| edge malformed | validator: empty/section-less markdown | no crash; `needs_breakdown` with `missing-field` reasons for Goal/Test Cases/Verification |
| edge phrasing | validator: "Investigate the flaky index first" Goal | `needs_breakdown` with `investigate-first` reason |
| unit | estimator is table-driven | `yarn test:release-core` → 3; `node scripts/release/verify-release.mjs` → 2; unknown → 1; per-file `vitest` args each +0.5 |
| ship contract | twin + agent wiring (cycle12) | template twin exists and contains the src criteria constants; CLI first line `VERDICT:`; planner agent md (claude + omp templates) references the command |
| happy | progress guard: 2 well-formed entries → ok | ascending ISO timestamps, files ⊆ Target Files, recent → `{ok:true, violations:[]}` |
| edge structural | Executor Report with no `## Progress` | violation `no-progress` |
| edge boundary | last entry exactly 2× milestoneIntervalMin old | `ok`; one minute more → `stale-milestone` |
| edge drift | entry lists file outside Target Files with `drift: none` | `undeclared-drift`; same entry with a drift reason line → `ok` |
| edge malformed | Progress entry with unparseable timestamp | `malformed-entry`, no exception |
| edge ordering | entries written out of chronological order | latest = max timestamp (not last line); no crash |
| ship contract | milestone protocol text (cycle12) | both `_TEMPLATE.md` copies contain `## Progress` + `- Size:`; feature-implementer (claude + omp templates) contain milestone-commit + copy-back-unaffected + resume clauses; `handoff-fullstack.md` no longer contains the absolute do-not-commit line |
| happy | watchdog: 31-min M task, split policy, Stop event | exit 0; JSON `decision:"block"`, reason names the task, `TASK-xxx-b`, and last-green milestone |
| edge boundary | 16-min M task (soft zone) | `systemMessage` advisory only, NO `decision` field; pure boundary: elapsed == hardMin trips nothing |
| edge policy | hard trip with `hardPolicy:"pause"` | visible pause message, never `decision:"block"` |
| edge fail-open | missing config.json, garbage state, malformed task md | exit 0, no crash, no opinion emitted |
| edge loop-cap | task already hard-blocked twice | degrades to advisory `systemMessage` (no infinite block loop) |
| contract | PostToolUse event on hard-tripped task | output MUST NOT contain `decision` (never block an edit mid-run) |

## §5 Verification

All per-task commands are runnable in the MAIN tree and inside worktrees except where noted.
**This project has NO lint and NO typecheck script** — verified against `package.json` `scripts`
(start, doctor, diff, index:*, bug:triage, skill:audit, test, test:watch, test:artifact,
test:release-core, release:verify). Nothing to add; not silently omitted.

```bash
# TASK-014 (worktree-safe)
yarn vitest run tests/core/taskBudgetValidator.test.js tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
# TASK-015 (worktree-safe)
yarn vitest run tests/core/taskProgressGuard.test.js tests/handoff/cycle12/milestoneProtocol.test.mjs
# TASK-016 (worktree-safe)
yarn vitest run tests/hooks/taskWatchdog.test.js
# Main tree only (read gitignored active mirrors; worktree runs fail ENOENT — environmental, C11 learning)
yarn vitest run tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js tests/consistency/ompCommandParity.test.js tests/manifest/settingsHookCoverage.test.js
# Full-suite gate, main tree, after copy-back (baseline 1473/1473)
yarn test:release-core
```

Test-selection resolution used (per RULES): new `src/core/*` files have no `.cache/index/tests-map.json`
entry → path convention `tests/core/`; hook target → `tests/hooks/`; agent/template/command contract
→ `tests/handoff/cycle12/`; settings/manifest → existing `tests/manifest/settingsHookCoverage.test.js`.

## §6 Acceptance

- [ ] Planner gate is data: `src/core/taskBudgetValidator.js` + shipped twin exist; planner agent
  contract (claude + omp + templates) mandates running it before `ready`. — TASK-014
- [ ] Executor protocol is on disk: `## Progress` + `- Size:` in both `_TEMPLATE.md` copies;
  milestone-commit + drift + resume clauses in feature-implementer (claude + omp, templates +
  actives); `handoff-fullstack.md` scoped commit rule; guard module + tests. — TASK-015
- [ ] Watchdog is wired: hook + runtime module in templates + actives, Stop/PostToolUse entries in
  both settings copies, `manifests/platform.full.yaml` item, config seed carries
  `handoff.taskBudgets` (S 8/15, M 15/30, L 25/45), `milestoneIntervalMin: 5`, `hardPolicy: "split"`;
  main-tree `.ukit/storage/config.json` synced post-copy-back. — TASK-016
- [ ] Per-task vitest commands from §5 all pass in each executor's worktree.
- [ ] Main tree after copy-back: consistency + manifest suites green; `yarn test:release-core`
  ≥ 1473 passing, 0 failures beyond the documented environmental ENOENT set (worktree-only).
- [ ] Every task file carries EXECUTOR_MODEL + a Reviewer Verdict from a model different from the
  executor.

## §7 Global Constraints

- Yarn only; Node ≥ 22; `src/` modules are ESM (`import`), shipped runtime/index helpers are
  self-contained `.mjs` twins that never import `src/`.
- No lint/typecheck script exists in this repo — do not invent one in verification commands.
- Never restate numeric handoff config values in docs/agent/command markdown
  (`tests/consistency/configDocsSync.test.js` fails on stale `key ... default N` text) — reference
  the config key instead.
- Mirror discipline: every `templates/` edit is applied byte-identically to its active twin in the
  same task (configDocsSync byte test); omp agent twins keep their own frontmatter
  (handoff-planner `@smart`, feature-implementer `@code`; ompAgentParity pins these) and get the
  ported body only.
- New hooks MUST get a `manifests/platform.full.yaml` item (type: hook, core pack) —
  `tests/manifest/settingsHookCoverage.test.js` fails otherwise.
- Hooks: advisory, fail-open, exit 0, self-deadline ≤ 3s, async I/O only (4s hook-chain budget);
  PostToolUse output must never carry `decision`.
- `.ukit/storage/config.json` is untracked: never edited from a worktree; main-tree sync is a
  post-copy-back step with an exact command in TASK-016.
- Reviewer model MUST differ from executor; executors self-report EXECUTOR_MODEL.
- Statuses follow `handoff.statusFlow`; no task leaves this cycle without `ready` + all gate fields.

## Planner Report
PLANNER_MODEL: bao-opus

## Planner Self-Audit
Checklist: 12/12 pass
Fixed during audit: TASK-016 fixture ids were the real `TASK-014` (could be misread as a cross-task
dependency) → changed to neutral `TASK-901`/`TASK-901-b`; PLAN §2 ownership table now states the
template↔active mirror-pair counting rule explicitly so the >3-files criterion is not self-tripped.
Known gaps: (1) the watchdog only samples on Stop + PostToolUse(Edit|Write) — between samples a
subagent's silent stall is invisible until the next event; full mid-turn stall detection needs a
different mechanism and was deliberately deferred (proposal F). (2) `needs_breakdown` enforcement
remains advisory — the validator emits data, the planner contract requires split-or-dismissal, but
nothing hard-blocks a `ready` stamp (hard enforcement would need a planner-side gate hook; deferred).
(3) CHANGELOG/version record deferred to the next release cycle (no release task in C12 spec).

## Plan Review Log

### Round 1
REVIEWER_MODEL: bao-opus
VERDICT: Approved
FINDINGS:
  1. (minor, YAGNI) `src/core/taskProgressGuard.js` has no named production consumer this cycle — the watchdog keeps its own parser (§3, cannot import `src/`) and the validator is TASK-014's module; name its intended consumer in the plan (canonical logic for the deferred planner-side enforcement hook per Self-Audit gap 2) so it is not read as dead code.
  2. (minor, clarity) §3 prose omits the guard's staleness rule that §4 pins (stale-milestone at >2x `milestoneIntervalMin`); add one clause so the executor does not guess the factor.
  3. (minor) §2 counting-note typo "TASK-014" → TASK-014; and the loop-cap block counter's persistence home (implied `state.json`) is never stated — one line in §3 closes it.
NOTES: Non-blocking. Spot-verified: no lint/typecheck scripts in package.json; `buildDefaultRuntimeConfig` has no `handoff` key; twin-pattern files and cited tests exist. P0 answers verbatim, auto-split reflected consistently across §1/§2/§3/§4/§6/§7, execution-ledger non-duplication explicit, silent-block guarded (visible reason + 2-block cap + pause never blocks + PostToolUse never carries `decision`).
PLAN_REVIEW: Approved by bao-opus (Round 1, 3 non-blocking findings)
