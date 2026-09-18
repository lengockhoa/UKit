# TASK-039 — sensitive-data-guard.sh consumes shared scanner

- Status: `ready`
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

## Discussion

(chưa có comment)

---
