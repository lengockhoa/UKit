# TASK-027 — Audit + fix UKit prompt-assembly surfaces against ruleset CTX-01..10

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3.4, §4 (TASK-027 rows)

## Goal

Audit every UKit hook that injects content into the model context against the adopted ruleset
`CTX-01..CTX-10` (roadmap §6, canonical IDs defined in `docs/PROMPT_CACHING.md`, TASK-026 —
primarily CTX-01 determinism and CTX-04 no volatile metadata in static instructions, plus the
§6.3 never-do list), fix every violation (volatile values injected mid-prefix, unstable ordering,
nondeterministic serialization), and lock the fixes with determinism/ordering tests in
`tests/hooks/`. Every edit lands byte-identical in `templates/.claude/hooks/<file>` AND the
gitignored live twin `.claude/hooks/<file>`. Boundary (roadmap §6.4 + CTX-02/CTX-06): only
UKit-owned injected blocks change — never reorder conversation history, never edit
whitespace-meaningful content, never change what a hook semantically injects.

## Target Files

Audit list — ALL of these are read and classified (fixes only where a rule is violated; each
fixed file counts as owned by this task):

- `templates/.claude/hooks/session-start.md` — SessionStart injection (early position: must be maximally stable, CTX-01/CTX-04); live twin `.claude/hooks/session-start.md`
- `templates/.claude/hooks/context-window-guard.sh` — SessionStart injection (CTX-04 + §6.3: status lines, counters, timestamps); live twin `.claude/hooks/context-window-guard.sh`
- `templates/.claude/hooks/handoff-resume.sh` — SessionStart injection (CTX-01/CTX-04); live twin `.claude/hooks/handoff-resume.sh`
- `templates/.claude/hooks/auto-prune-bash.sh` — SessionStart (verify it emits nothing volatile); live twin
- `templates/.claude/hooks/reset-compact-pressure.sh` — SessionStart (verify silent when healthy); live twin
- `templates/.claude/hooks/skill-router.sh` — UserPromptSubmit injection, dynamic-last (still must be deterministic within a cache-TTL window — CTX-01/CTX-04; memory-recall block orders by `updatedAt`/timestamps around `:910-1039` — prime volatility suspect); live twin
- `templates/.claude/hooks/vision-router.sh` — UserPromptSubmit (verify no per-run volatile output); live twin
- `templates/.claude/hooks/sensitive-data-guard.sh` — UserPromptSubmit (verify silent unless violation); live twin
- `templates/.claude/hooks/record-execution.sh` — PostToolUse injection (CTX-04 + §6.3 "no timestamps just for logs": no timestamps/counters mid-context); live twin
- `templates/.claude/hooks/compress-output.sh` — PostToolUse injection (CTX-01: deterministic compression headers/order); live twin
- `templates/.claude/hooks/post-edit-verify.sh` — PostToolUse injection (CTX-01/CTX-04); live twin
- `templates/.claude/hooks/reinject-context.sh` — PreCompact injection (CTX-01/CTX-04: reinjected context ordering); live twin
- `templates/.claude/settings.json` — hook registration order, only if reordering is required for output stability (must mirror `templates/.claude/settings.json` exactly)

Explicitly NOT in this task (owned elsewhere): `templates/CLAUDE.md` + `templates/AGENTS.md`
(TASK-028), `docs/PROMPT_CACHING.md` (TASK-026), version/CHANGELOG files (TASK-029).

## Progress

<!-- Append milestone entries per the fixed format (see template comment). -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `hook output is byte-identical across runs` | for each FIXED hook: run the hook twice with identical stdin JSON + identical state fixture → stdout byte-identical both times (new test in `tests/hooks/promptAssemblyDeterminism.test.js`) | fixture stdin payload + seeded state dir under `tests/fixtures/` (follow existing `tests/hooks/` fixture style — open `tests/hooks/skillRouterHook.test.js` first and match its harness) |
| 2 | edge (ordering variance) | `memory recall order is stable under shuffled updatedAt` | seed the skill-router memory state with entries whose `updatedAt` values are deliberately shuffled/repeated → the injected block lists them in the SAME order on every run (deterministic sort key + stable tie-break, e.g. id); test FAILS against the current time-ordered code (regression property) | `tests/hooks/skillRouterHook.test.js` (extend) with a state fixture containing ≥3 out-of-order + 2 equal-timestamp entries |
| 3 | edge (missing input) | `missing/corrupt state → deterministic empty-safe output` | state file absent or invalid JSON → hook exits 0, stdout is deterministic (empty or fixed fallback), no crash, no timestamp/counter fallback value injected | same harness, state path pointed at nonexistent dir / garbage file |
| 4 | regression | `volatility lock` | test #2 and #1 are demonstrated RED against pre-fix hook code (executor runs them before fixing — `git stash` or read the original from git) and GREEN after | pre-fix checkout |
| 5 | edge (early-position stability) | `SessionStart injections carry no per-run volatile values` | grep/structure check: the output-emitting code paths of SessionStart hooks contain no `$(date`, no counters derived from wall clock, no unsorted globs feeding output; `session-start.md` contains no dates/timestamps | hooks source |

## Test Files

- `tests/hooks/promptAssemblyDeterminism.test.js` — (new) cross-hook byte-determinism + volatile-value absence checks (#1, #3, #5)
- `tests/hooks/skillRouterHook.test.js` — (modify) memory-ordering stability test (#2)

## Verification Commands

```bash
# targeted hook lanes (path-convention selection: hooks → tests/hooks/)
yarn vitest run tests/hooks/promptAssemblyDeterminism.test.js tests/hooks/skillRouterHook.test.js tests/hooks/contextWindowGuard.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/outputCompressionHook.test.js tests/hooks/sessionPressureState.test.js

# if templates/.claude/settings.json was touched (hook registration order)
yarn vitest run tests/manifest/settingsHookCoverage.test.js

# mirror invariant: template and live twin stay byte-identical for every touched hook
for f in <touched hook files>; do diff -q "templates/.claude/hooks/$f" ".claude/hooks/$f"; done

# volatile-value scan on SessionStart injectors (must return no output-path hits)
grep -n '\$(date' templates/.claude/hooks/*.sh templates/.claude/hooks/session-start.md || true
```

Note: this repo has NO lint/typecheck script in package.json (verified 2026-09-13) — the vitest
suites above are the gate.

## Acceptance Criteria

- [ ] Findings table (hook × CTX rule CTX-01..10 + §6.3 × verdict clean/fixed) appended to `## Discussion`.
- [ ] Every violation found is fixed; fixed hooks produce byte-identical output across runs (test #1 green).
- [ ] Edits mirrored byte-identical `templates/.claude/hooks/` ↔ `.claude/hooks/` (diff -q clean).
- [ ] New determinism/ordering tests RED-before-fix demonstrated, GREEN-after (recorded in Executor Report).
- [ ] No hook changed WHAT it injects semantically (routing/threshold logic untouched) — only ordering/stability.
- [ ] `tests/hooks/` targeted suite green; no regression in the wider `yarn test:release-core`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-026 — the audit criteria are rule IDs CTX-01..CTX-10 defined in `docs/PROMPT_CACHING.md`.

## Interfaces

- Consumes: `docs/PROMPT_CACHING.md` `## Unified ruleset` rules `CTX-01`..`CTX-10` (exact IDs
  from TASK-026, adopted verbatim from roadmap §6.1) plus the §6.3 never-do list as the audit
  criteria; PLAN §7 CTX boundaries (no history reordering, no content edits) as audit
  constraints.
- Produces: deterministic hook stdout contracts (Claude Code hook JSON —
  `{"hookSpecificOutput":{"additionalContext": string}}` shape for context-injecting hooks);
  test names `hook output is byte-identical across runs` and `memory recall order is stable
  under shuffled updatedAt` in `tests/hooks/` that TASK-029's full `yarn test` runs.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Scope delta applied (coordinator, post-P2-report): the audit criteria are now the roadmap's
CTX-01..10 + §6.3 never-do (were draft R1..R12). Substance unchanged: determinism fixes to
UKit-owned injected blocks, mirrored templates↔twin, locked by tests. HARD boundary from
roadmap §6.4/CTX-02/CTX-06: no message/history reordering, no whitespace-meaningful content
edits, no semantic change to what a hook injects — if a violation seems to require that, STOP
and record it in Discussion instead (it belongs to the deferred C17 runtime queue).

### 2026-09-13 · planner · bao-opus
Budget dismissal (target-file-count 13 > maxTargetFiles=3): this is an AUDIT task — the Target
Files list is the audit surface the progress guard requires declaring up front; the expected
EDIT surface is only the violating subset (likely 1-4 hooks, e.g. skill-router.sh). Splitting
audit from fix would put the fixes in a second review cycle with no independent test value, so
one task with a declared audit scope is the correct unit.

### 2026-09-13 · planner · bao-opus
→ @executor: `.claude/` is gitignored (`.gitignore:54`) — the live twins under `.claude/hooks/`
are untracked but ARE what this repo's own sessions execute. Edit template + twin together,
byte-identical; `tests/consistency/configDocsSync.test.js` enforces byte-parity for `.md` files
and the same rule is convention for `.sh`. Preserve any `{{variables}}` placeholders.

### 2026-09-13 · planner · bao-opus
If the audit concludes a hook is already clean, that is a valid finding — do not edit for
editing's sake; record it in the findings table. Tests #1/#2 are still required (they lock the
highest-risk surface, skill-router memory recall, whose ordering by `updatedAt` —
`templates/.claude/hooks/skill-router.sh:910-1039` region — is the known volatility suspect).
If you find zero fixable violations AND the determinism tests already pass unmodified, STOP and
record `needs_human`-style note here instead of shipping no-op churn.

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->
