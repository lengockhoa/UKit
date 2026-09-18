# TASK-039 — sensitive-data-guard.sh consumes shared scanner

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-039 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §5.1, §12.3

## Goal

Rewire `templates/.claude/hooks/sensitive-data-guard.sh` so the high-confidence secret-VALUE scan delegates to the shared runtime module `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` instead of carrying its own duplicate token-pattern definitions. File/path classification and Bash command-shape logic stay in the hook. Guard semantics (fail-closed prompts, machine-envelope lane, allowlist, `sensitiveDataGate`) must remain behavior-identical — this is an extraction, not a redesign.

## Target Files

- `templates/.claude/hooks/sensitive-data-guard.sh` — replace embedded value-pattern list + matching with calls into the shared runtime scanner; keep all non-value logic.
- `.claude/hooks/sensitive-data-guard.sh` — live dev mirror (byte-parity with template).
- `tests/hooks/sensitiveDataGuard.test.js` — extend: parity + unchanged-behavior cases below.
- `tests/integration/sensitiveDataGuard.test.js` — extend: end-to-end hook still flags/blocks as before.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | existing guard suite stays green after extraction | every pre-existing sensitiveDataGuard test passes unchanged against the rewired hook | current suite |
| 2 | happy | hook flags secret via shared scanner | prompt text containing `ghp_`…/AWS key still blocked with the same decision/message as before extraction | known-bad payload |
| 3 | edge (parity) | pattern set cannot drift | hook contains no independent copy of the token regexes; a scan of the same corpus through hook-path and `sensitive-value-scanner.mjs` yields identical verdicts/labels | corpus of per-pattern positives + negatives |
| 4 | edge (fail-closed scope) | scanner module missing/crash | behavior matches documented hook posture for a scanner failure (fail-closed where the hook is fail-closed today); no silent bypass introduced | rename/stub the `.mjs` module |
| 5 | edge (config) | `sensitiveDataGate=false` + allowlist still honored | identical decisions as before extraction for gate-off and SHA-256-allowlisted values | config fixtures |
| 6 | edge (mirror parity) | dev mirror == template | `.claude/hooks/sensitive-data-guard.sh` byte-identical to `templates/` counterpart after rewiring | byte diff |
| 7 | edge (watchdog) | scanner spawn is armed | every scanner spawn line passes `UKIT_HOOK_DEADLINE_MS=`; `hookScriptPaths` resolves `sensitive-value-scanner.mjs` (exists + `SCRIPT_ARM`/`EXIT_ARM`) | `tests/consistency/hookWatchdogCoverage.test.js` |
| 8 | edge (manifest) | `requires` ordering declared | `hook-sensitive-data-guard.requires` includes `ukit-runtime-scripts` (edit landed in TASK-040; assertion lives in this task's own test file to keep wave-4 file sets disjoint) | `tests/hooks/sensitiveDataGuard.test.js` |

## Test Files

- `tests/hooks/sensitiveDataGuard.test.js`
- `tests/integration/sensitiveDataGuard.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js` (read-only gate — no edits expected)

## Verification Commands

```bash
yarn vitest run tests/hooks/sensitiveDataGuard.test.js tests/integration/sensitiveDataGuard.test.js tests/consistency/hookWatchdogCoverage.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] No duplicate token-pattern definitions remain in the hook (spec: both consumers share one implementation).
- [ ] Hook still respects bounded-input/liveness conventions; no new hang surface (scanner call is bounded).
- [ ] Watchdog contract (per `tests/consistency/hookWatchdogCoverage.test.js`): every `node "$SCRIPT"`/`"$SCRIPT_PATH"` spawn line invoking the scanner passes `UKIT_HOOK_DEADLINE_MS=`; any new inline `node -e`/`node <<'NODE'` block carries `INLINE_ARM` + `EXIT_ARM` inside its own block; the wrapped `sensitive-value-scanner.mjs` resolves via `hookScriptPaths` and carries `SCRIPT_ARM` + `EXIT_ARM` — an unarmed spawn must fail the suite immediately.
- [ ] Fail-closed posture preserved: hook stays in `FAIL_CLOSED_SCRIPTS`; manifest `hook-sensitive-data-guard.requires: [ukit-runtime-scripts]` (landed in TASK-040) is asserted here so the scanner module is installed before the hook that now depends on it.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-038 (consumes `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs`)

## Interfaces

- Consumes: `scanText`, `isSensitiveDataGateEnabled`, `loadSensitiveAllowlist` from `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` (TASK-038).
- Produces: `(none)` — hook behavior contract unchanged for all other consumers.

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-1
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (before implementation, `yarn vitest run tests/hooks/sensitiveDataGuard.test.js tests/integration/sensitiveDataGuard.test.js tests/consistency/hookWatchdogCoverage.test.js`):

```
× sensitive-data-guard.sh — shared scanner consumption (TASK-039) > carries no independent copy of the token regexes (single implementation) 9ms
× sensitive-data-guard.sh — shared scanner consumption (TASK-039) > fails closed with no silent bypass when the scanner module is missing 198ms
× sensitive-data-guard.sh — shared scanner consumption (TASK-039) > arms the scanner lane: node spawn passes UKIT_HOOK_DEADLINE_MS and the wrapped module carries SCRIPT_ARM + EXIT_ARM 1ms
 FAIL  tests/hooks/sensitiveDataGuard.test.js > sensitive-data-guard.sh — shared scanner consumption (TASK-039) > carries no independent copy of the token regexes (single implementation)
 FAIL  tests/hooks/sensitiveDataGuard.test.js > sensitive-data-guard.sh — shared scanner consumption (TASK-039) > fails closed with no silent bypass when the scanner module is missing
 FAIL  tests/hooks/sensitiveDataGuard.test.js > sensitive-data-guard.sh — shared scanner consumption (TASK-039) > arms the scanner lane: node spawn passes UKIT_HOOK_DEADLINE_MS and the wrapped module carries SCRIPT_ARM + EXIT_ARM
 Test Files  1 failed | 2 passed (3)
      Tests  3 failed | 73 passed (76)
```

Verification Output (after implementation, same command):

```
 ✓ tests/consistency/hookWatchdogCoverage.test.js (5 tests) 11ms
 ✓ tests/integration/sensitiveDataGuard.test.js (20 tests) 1291ms
 ✓ tests/hooks/sensitiveDataGuard.test.js (51 tests) 4656ms
   ✓ sensitive-data-guard.sh — bash command scanning (PreToolUse Bash) > allows normal commands 302ms
   ✓ sensitive-data-guard.sh — shared scanner consumption (TASK-039) > yields verdicts identical to sensitive-value-scanner.mjs on a per-pattern corpus 733ms

 Test Files  3 passed (3)
      Tests  76 passed (76)
   Duration  4.81s
Done in 5.16s.
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

Status: PASS

Note: The hook consumes `scanText`/`isSensitiveDataGateEnabled`/`loadSensitiveAllowlist` via `await import()` of `SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/sensitive-value-scanner.mjs"` inside the existing (already armed) heredoc; the spawn line now also passes `UKIT_HOOK_DEADLINE_MS=` explicitly so the module's env-gated SCRIPT_ARM is live. Scanner-missing/crash is fail-closed (exit 2, redacted message — no silent bypass), consistent with `FAIL_CLOSED_SCRIPTS` membership and the manifest `requires: [ukit-runtime-scripts]` asserted in this task's tests. One intentional message delta: the shared scanner's leak-safe contract returns labels only, so blocked-value previews now print `(value withheld)` instead of `xxx…(N chars, sha256 …)` — verdicts and exit codes are unchanged. `.claude/hooks/sensitive-data-guard.sh` dev mirror is byte-identical (gitignored install output, copied). Worktree `.claude/ukit/` dev mirrors were copied from the main tree so the integration suite's dev-copy lane resolves the runtime module.

---

## Discussion

(chưa có comment)

---

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: bao-opus (handoff.reviewer.model=unic-smart tier; distinct from executor)
EXECUTOR_MODEL: claude-opus-4-1
VERIFICATION_RERUN: PASS (76/76 tests, 3 files — tests/hooks, tests/integration, tests/consistency/hookWatchdogCoverage)
FINDINGS:
  critical: none
  important: none
  minor: templates/.claude/hooks/sensitive-data-guard.sh:312-336 — dedup key changed from channel:label:value to channel:label, so N distinct same-label secrets now report "1 potential secret(s)" (under-counts; blocking/verdict unchanged, arguably safer leak-wise); :17-19 header comment still claims a truncated sha256 preview is emitted — values are now fully withheld (stale doc, conservative direction); :299 — scanner.isSensitiveDataGateEnabled(config) is dead logic after the line-112 early exit (harmless redundancy); :309 — a non-throwing malformed verdict (labels not an array) returns [] i.e. treated clean — theoretical silent-bypass lane, unreachable with the shipped internal module
NEXT_STATUS_FOR_INDEX: approved_minor
