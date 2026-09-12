# PLAN — Cycle C13: bug sweep on C12 code (task-budget validator + milestone guard)

Date: 2026-09-12 · Base: `main` (HEAD dfc8fef, release 2.3.17, tree clean) · Origin: user directive
"tiếp tục debug và fix bug — CHỈ fix bug rõ ràng, nghiêm trọng (crash, hang, data-loss, sai kết quả).
Không sáng tạo, không thay đổi hay nâng cấp gì khác."
Feeds: TASK-017, TASK-018, TASK-019 (next free numbers after TASK-016)

## §1 Intent

C12 shipped today (2.3.17) introduced the task-budget validator, the milestone-progress guard, and
the wall-clock watchdog. This cycle audits that least-soaked code and fixes ONLY clear, serious
bugs — crash, hang, data-loss, or wrong results. No enhancements, no refactors, no threshold changes.

Success looks like:
1. The shipped task-budget validator returns a correct verdict for a task file written exactly per
   `docs/AI_HANDOFF/tasks/_TEMPLATE.md` — today it false-fires `missing-field` on 100% of
   template-conformant files and silently never enforces `test-case-count` on them.
2. The milestone guard finds the newest `## Progress` entry no matter which (possibly appended,
   duplicated) `## Progress` section carries it — today it evaluates only the first section and
   false-fires `stale-milestone` on real task files (TASK-014 pattern).
3. Both fixes land with failing-first regression tests, src and shipped twin stay behavior-identical,
   and the cycle is recorded as release 2.3.18.

## §2 Scope

**In-scope (audit verdict: 2 serious bugs, both wrong-results on real files; everything else
observed is advisory-grade and explicitly NOT fixed — see §3 "observed, not fixed"):**

- TASK-017 — task-budget validator mis-parses real task files:
  (a) section lookup requires the exact heading `## Test Cases`, but the template heading is
  `## Test Cases (REQUIRED — TDD)` → false `missing-field` on every conformant file AND
  `test-case-count` never runs on real files (verified: shipped CLI on TASK-016.md returns
  `VERDICT: needs_breakdown / REASON: missing-field: required section '## Test Cases'...`);
  (b) `countTargetFiles` counts indented sub-bullets as target files (TASK-016.md counted 12 vs
  6 real paths) → false `target-file-count` on files that annotate entries with nested bullets.
  Fix lands in src + shipped CLI twin + tests (incl. a src↔twin parity test) + main-tree mirror
  refresh step.
- TASK-018 — milestone guard reads only the FIRST `## Progress` section: appended-later sections
  (the real TASK-014/015 append pattern; TASK-014 has three `## Progress` headings) are ignored →
  false `stale-milestone` even when the newest entry is seconds old (reproduced by probe: guard
  reported "540 min old" for a 5-minute-old entry living in the last section). Fix: collect entries
  across all `## Progress` sections; matches the watchdog runtime twin, which already scans the
  whole markdown.
- TASK-019 — release record 2.3.18 (version bump, CHANGELOG, WORKLOG, STATUS + `yarn release:verify`).
  Repo Docs-Sync convention, dependent on both fix tasks.

**Out of scope for this cycle (observed during the audit, judged NOT clear-and-serious — recorded so
nobody "fixes" them casually later):**
- Watchdog `parseTaskFile` picks "newest" Progress timestamp by lexicographic string compare —
  wrong across mixed UTC-offset spellings; display-only (labels the last-green milestone; the
  enforcement clock is `firstSeen`-based and never reads this field).
- `estimateVerificationMinutes` counts non-flag tokens like `-t <name>` as file arguments (0.5 min
  each) — advisory estimate skew only.
- `extractVerificationCommands` only recognizes a bare ` ```bash ` fence opener — no real task file
  uses fence attributes.
- Watchdog `evaluateBudgets` treats an explicit `softMin: 0` config as "always soft" (`Number(0)||0`)
  — config-error scenario, advisory output only.
- TASK-016 legitimately has 6 target files (>3) → `target-file-count` correctly fired; the
  split-or-dismissal contract covers it. No code change.

**Same-wave file-disjointness (verified):**

| wave | task | owns |
|---|---|---|
| 1 | TASK-017 | `src/core/taskBudgetValidator.js`, `templates/.claude/ukit/index/task-budget-validator.mjs` (+ gitignored active mirror `.claude/ukit/index/task-budget-validator.mjs`, refreshed main-tree post-copy-back — one logical unit), `tests/core/taskBudgetValidator.test.js` |
| 1 | TASK-018 | `src/core/taskProgressGuard.js`, `tests/core/taskProgressGuard.test.js` |
| 2 | TASK-019 | `package.json` + `tests/core/packageVersion.test.js` (one version-bump unit), `CHANGELOG.md`, `docs/STATUS.md` + `docs/WORKLOG.md` (docs-record unit) |

No file is shared by two tasks in the same wave. Wave 1 width 2 = `handoff.maxParallelAgents` 2.

## §3 Approach

**TASK-017 (validator).** Two minimal changes, both in `src/core/taskBudgetValidator.js` and ported
byte-for-byte into the shipped twin `templates/.claude/ukit/index/task-budget-validator.mjs`:
1. Section resolution gains a normalized fallback: a heading key with a trailing parenthetical
   (`Test Cases (REQUIRED — TDD)`) resolves to the canonical name (`Test Cases`). Exact-match lookup
   is tried first, so behavior for existing exact headings is unchanged; only the parenthetical
   suffix is stripped (`heading.replace(/\s*\([^)]*\)\s*$/, '')`), and the `missing-field` message
   keeps quoting the canonical name.
2. `countTargetFiles` counts only column-0 bullets (`/^-\s+\S/`). The template's Target Files
   entries are top-level bullets; indented bullets are annotations (TASK-016 used them for export
   lists) and are not files. Undercounting risk is benign — the gate is advisory and only
   undercounts when a planner indents genuine targets, which no template or real file does.
Rejected: renaming the template heading to bare `## Test Cases` — the heading is the published
contract (template, agent docs, ship tests, every historical task file); validators adapt to the
contract, not the reverse. Rejected: changing thresholds or the estimator — no bug evidence.
The active CLI mirror `.claude/ukit/index/task-budget-validator.mjs` (gitignored, main-tree-only,
the path the planner protocol actually invokes) is refreshed with an exact `cp` as a post-copy-back
step. A parity test imports the templates twin's `validateTaskFile` directly (ESM, `import.meta.url`
main-guard makes importing side-effect-free) and asserts identical verdict+reasons with src on the
new fixtures — pinning both copies, since no existing test compares behavior.

**TASK-018 (guard).** `checkMilestoneProgress` currently slices the first `## Progress` match. Fix:
find every `## Progress` heading (global regex), slice each section, and concatenate the parsed
entries before the existing max-timestamp / drift / malformed logic. `sliceSection` stays for
`## Target Files` (never duplicated in practice). This matches the shipped watchdog runtime, whose
`PROGRESS_ENTRY_REGEX` + `matchAll` already scans whole-markdown and is the authoritative consumer
of the same format. No API change: same signature, same violation types, same boundary rule
(`ageMs > 2 × interval` is stale).

**TASK-019 (release record).** Established Docs-Sync convention, not an enhancement: package.json
2.3.17→2.3.18 + matching `tests/core/packageVersion.test.js` expectation, `## 2.3.18 - 2026-09-12`
CHANGELOG entry above 2.3.17 naming both fixes, WORKLOG cycle record, STATUS active block refresh.
`yarn release:verify` as the closing gate. Artifact ceilings stay untouched (fixes add ~20 lines;
headroom is 15,111 packed / 26,295 unpacked bytes).

**Audit evidence (commands actually run during planning):**
- `node templates/.claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-016.md` →
  `VERDICT: needs_breakdown` + false `missing-field` (`## Test Cases`) + `target-file-count: 12`
  (6 real paths). Installed mirror is byte-identical to the templates twin (`diff` empty).
- `checkMilestoneProgress` probe with two `## Progress` sections (newest in the last, 5 min old,
  now = 10:00Z) → `{ok:false, violations:[stale-milestone "540 min old"]}`.
- omp bridge wiring re-checked (C12 diff on `templates/.omp/hooks/pre/ukit-bridge.js`):
  `task-watchdog.sh` added to `tool_result['Edit|Write']` chain + `ADVISORY_SCRIPTS`; bridge builds
  `PostToolUse` payloads (`buildHookPayload('PostToolUse', …)`) which the watchdog dispatch accepts
  as advisory-only — correct, no task.
- Watchdog settings/manifest/config wiring re-checked (`settings.json` Stop+PostToolUse entries,
  `platform.full.yaml` items, `templates/ukit/storage/config.json` taskBudgets seed) — consistent.

## §4 Test Plan

Combined plan; per-task TDD tables live in the task files. Both fix tasks are bugfixes → each
carries a regression case that FAILS against today's code (RED) and passes after the fix (GREEN).

| Type | Test Name | Expected |
|---|---|---|
| regression (bugfix) | validator: task file with the real `## Test Cases (REQUIRED — TDD)` heading | RED today (`missing-field` false positive) → GREEN: `verdict:'ok', reasons:[]` for a minimal conformant fixture |
| happy | validator: `test-case-count` reaches real files | 9 table rows under the real heading → `needs_breakdown` with `test-case-count` detail containing `9` |
| edge structural | validator: indented sub-bullets are not target files | 2 top-level bullets + 5 indented sub-bullets → no `target-file-count` |
| edge boundary | validator: target-file threshold unchanged | exactly 3 top-level bullets → `ok`; 4 → `target-file-count` |
| edge negative | validator: genuinely wrong heading still flagged | `## Testing` instead of `## Test Cases` → `missing-field` still fires (no over-normalization) |
| edge malformed | validator: empty / null / random prose | `needs_breakdown` with `missing-field`, never throws |
| parity | src ↔ templates twin identical on the new fixtures | twin `validateTaskFile` returns same verdict AND same reasons array as src |
| regression (bugfix) | guard: newest entry in an appended later `## Progress` section | RED today (false `stale-milestone`, probe showed "540 min old") → GREEN: `ok:true, violations:[]` |
| happy | guard: newest = max timestamp across ALL sections | fresh entry in last section + stale entries in first → `ok`; no false stale |
| edge staleness | guard: ALL sections stale | `stale-milestone` with age computed from the newest timestamp across all sections |
| edge malformed | guard: unparseable timestamp in a later section | `malformed-entry` violation, no exception |
| edge drift | guard: undeclared file in a later section, `drift: none` | `undeclared-drift` still fires (target-file collection untouched) |
| release | packageVersion + CHANGELOG for 2.3.18 | version test green at `2.3.18`; `## 2.3.18 - 2026-09-12` sits above the 2.3.17 entry naming both fixes |
| gate | `yarn release:verify` | exit 0 with the 2.3.18 bump |

## §5 Verification

**This project has NO lint and NO typecheck script** — verified against `package.json` `scripts`
(start, doctor, diff, index:*, bug:triage, skill:audit, test, test:watch, test:artifact,
test:release-core, release:verify). Not silently omitted; `node --check` is used as the syntax gate
for the shipped `.mjs` twin, which is the closest available equivalent.

```bash
# TASK-017 (worktree-safe)
yarn vitest run tests/core/taskBudgetValidator.test.js
node --check templates/.claude/ukit/index/task-budget-validator.mjs
# TASK-018 (worktree-safe)
yarn vitest run tests/core/taskProgressGuard.test.js
# TASK-019
yarn vitest run tests/core/packageVersion.test.js
yarn release:verify
# Main tree, after copy-back (TASK-017 mirror refresh; gitignored path never travels from worktrees)
cp templates/.claude/ukit/index/task-budget-validator.mjs .claude/ukit/index/task-budget-validator.mjs
# Full-suite gate, main tree, after copy-back
yarn test:release-core
```

Test-selection resolution used (per RULES): `src/core/*` targets → path convention
`tests/core/` (matches the `.cache/index/tests-map.json` entries for both src files); release-record
task → version-pin test + `yarn release:verify`. Both fix tasks resolve to exactly their one test
file; the release task additionally runs the release gate — full-suite fallback
(`yarn test:release-core`) is the orchestrator's post-copy-back step, not a per-task default.

## §6 Acceptance

- [ ] The shipped validator returns `ok` for a minimal task file written exactly per
  `_TEMPLATE.md` (real `## Test Cases (REQUIRED — TDD)` heading) — TASK-017.
- [ ] `test-case-count` fires on a 9-row table under the real heading; a genuinely wrong heading
  (`## Testing`) still yields `missing-field`; empty/null input never throws — TASK-017.
- [ ] Indented Target Files sub-bullets no longer inflate `target-file-count`; the 3-bullet
  threshold itself is unchanged — TASK-017.
- [ ] src and templates twin return identical verdict+reasons on all new fixtures (parity test);
  main-tree active mirror refreshed post-copy-back — TASK-017.
- [ ] The guard returns `ok` when the newest Progress entry lives in an appended later
  `## Progress` section; still reports `stale-milestone` when everything is stale,
  `malformed-entry` on bad timestamps, `undeclared-drift` on undeclared files — TASK-018.
- [ ] Release 2.3.18 recorded: version bump + pin test, CHANGELOG entry above 2.3.17 naming both
  fixes, WORKLOG + STATUS updated, `yarn release:verify` exit 0 — TASK-019.
- [ ] Every task file carries EXECUTOR_MODEL + a Reviewer Verdict from a model different from the
  executor (cycle-close criterion, orchestrator-enforced).

## §7 Global Constraints

- Fix-only cycle: no enhancements, no refactors, no threshold/`DEFAULT_CRITERIA` changes, no
  template-heading changes — validators adapt to the published template contract, not the reverse.
- `src/core/*.js` modules are ESM; shipped `templates/.claude/ukit/index/*.mjs` twins are
  self-contained, never import `src/`, and must stay behavior-identical to their src module
  (parity test pins the validator twin).
- Validator CLI contract unchanged: first stdout line `VERDICT: …`, one `REASON:` line per reason,
  always exit 0 (advisory gate).
- Guard API unchanged: `checkMilestoneProgress({ markdown, now, milestoneIntervalMin })` signature,
  violation type names, and the `ageMs > 2 × interval` staleness boundary stay as-is.
- Yarn only; Node ≥ 20 (`engines`); no new dependencies.
- No lint/typecheck script exists — do not invent one; `node --check` is the twin syntax gate.
- Gitignored active mirrors (`.claude/ukit/index/task-budget-validator.mjs`) are main-tree-only;
  worktree ENOENT there is environmental (C11/C12 learning); refresh is a post-copy-back `cp`.
- Do not restate numeric handoff config values in docs/agent markdown
  (`tests/consistency/configDocsSync.test.js` fails on stale `key ... default N` text).
- Reviewer model MUST differ from executor; executors self-report EXECUTOR_MODEL; statuses follow
  `handoff.statusFlow`.
- `handoff.maxParallelAgents` = 2 (confirmed in `.ukit/storage/config.json`) — wave 1 runs exactly
  2 tasks in parallel; wave 2 is the release record.

## Planner Report
PLANNER_MODEL: bao-opus

## Planner Self-Audit
Checklist: 12/12 pass
Coverage: §6 items 1-4 → TASK-017 (tests 1-7); item 5 → TASK-018 (tests 1-5); item 6 → TASK-019
(tests 1-4); item 7 → cycle-close convention enforced by the orchestrator, not a task. Both fix
tasks carry failing-first regression cases (TASK-017 test 1 asserted against the live CLI false
positive; TASK-018 test 1 asserted against the recorded stale-milestone probe). No new files —
all Target Files verified to exist; the gitignored active mirror is marked main-tree-only.
Fixed during audit: TASK-018's fixture prose contained the literal `## Executor Report` in visible
content, which the handoff-model-guard's phase detector misread as an appended Executor Report
(EXECUTOR_MODEL block) — reworded to "executor-report block/section (real heading per
_TEMPLATE.md)"; budget-validator gate on all three task files returns the single known Bug-A false
`missing-field` (the files use the real template heading) — documented one-line dismissal in each
task's Discussion per the split-or-dismissal contract; nothing else fired (targets ≤3 units,
tests ≤8 rows, minutes ≤10).
Known gaps: (1) until TASK-017 merges, the shipped validator keeps false-firing `missing-field` on
any newly created task file using the real heading — planners in this window need the same
one-line dismissal; (2) the advisory-grade observations in PLAN §2 (watchdog ISO string-compare
label, estimator non-flag tokens, fence attributes, softMin:0) are deliberately NOT fixed per the
fix-only directive — revisit only with concrete incident evidence; (3) the active CLI mirror
(`.claude/ukit/index/task-budget-validator.mjs`) picks up the fix only after the orchestrator runs
the post-copy-back `cp` in the main tree — until then the planner-facing CLI path still carries
the bug.

PLAN_REVIEW: Approved by bao-opus (Round 1, 2026-09-12)

## Plan Review Log

### Round 1 — 2026-09-12 · bao-opus
Status: Approved

COMPLETENESS:
  - none — §1-§7 all present plus Planner Report/Self-Audit footer; no placeholders; §5's "no lint/typecheck script" claim verified true against package.json scripts (start/doctor/diff/index:*/bug:triage/skill:audit/test*/test:release-core/release:verify); `node --check` for the shipped .mjs twin is a reasonable closest-equivalent syntax gate
CONSISTENCY:
  - none — Target Files in TASK-017/018/019 match the §2 disjointness table exactly (cross-checked all three task files); wave 1 shares no files between TASK-017/018, TASK-019 correctly wave-2 dependent on both; package.json version is 2.3.17 today, matching the stated base and the 2.3.18 bump; self-audit test counts (7/5/4) reconcile with the per-task tables — the combined §4 table legitimately condenses TASK-019 rows 1-3 into its single "release" row
CLARITY:
  - minor: Planner Self-Audit cites "the single known Bug-A false missing-field" — "Bug-A" is not defined in this document; name it "TASK-017(a)" in a future pass (the parenthetical in the same sentence already disambiguates, so cosmetic)
SCOPE:
  - none — both fixes are wrong-results bugs (sai kết quả) with recorded repro evidence (live CLI output, stale-milestone probe); each fix stays inside its named defect: exact-match-first heading fallback pinned by a no-over-normalization negative test, column-0 bullet counting pinned by an unchanged-threshold boundary test, multi-section Progress collection with signature/violation types/staleness boundary explicitly unchanged; the src↔twin parity test is not creep — it is the mechanism keeping the shipped twin behavior-identical while both copies receive the same fix; TASK-019 is the established Docs-Sync release convention, metadata-only; the NOT-fixed advisory list is in-scope honesty per the fix-only directive
YAGNI:
  - none — no new dependencies (§7 pinned), threshold/estimator changes explicitly rejected, the post-copy-back `cp` is operational necessity for a gitignored main-tree-only path, parity test justified (no existing test compares the two copies)

NOTES: Approved. All permitted cross-checks pass: planned target files exist, disjointness holds, version chain 2.3.17→2.3.18 is coherent, and the lint/typecheck-absence justification is accurate. The only note (Bug-A label) is cosmetic.
