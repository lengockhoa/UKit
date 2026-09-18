# TASK-036 — Shared secret-value scanner (source side)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-036 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §5.1, §12.3

## Goal

Extract the high-confidence secret-value scanner currently embedded in `templates/.claude/hooks/sensitive-data-guard.sh` into a shared source-side module `src/core/sensitiveValueScanner.js`, so both the existing guard hook (via its runtime mirror, TASK-038/039) and the `PROJECT_IMPORTANT.md` renderer (TASK-037) use one semantic implementation. Scope is the value scanner only: vendor/API-key patterns (GitHub/GitLab/Slack/Stripe/AWS/Google), JWT, private-key block, SHA-256 exact-value allowlist matching, and `security.sensitiveDataGate` config reads. File/path classification and Bash command-shape logic stay in the hook.

## Target Files

- `src/core/sensitiveValueScanner.js` — new module (see Interfaces).
- `tests/core/sensitiveValueScanner.test.js` — new test file (all cases below).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | detects each high-confidence class | `scanText` returns `hasSecret=true` + redacted `labels` for AWS key id, `ghp_`/`github_pat_`, GitLab `glpat-`, Slack `xox[baprs]-`, Stripe `sk_live_`, Google `AIza`, JWT (`eyJ…` 3-segment), `-----BEGIN … PRIVATE KEY-----` | one fixture string per class |
| 2 | edge (boundary) | SHA-256 allowlist exact-value match | allowlisted secret value → `hasSecret=false` (or `allowed=true`); non-allowlisted lookalike still flagged | config carrying one SHA-256 of the fixture secret |
| 3 | edge (config) | `sensitiveDataGate=false` escape hatch | gate disabled → scan reports gate-off semantics identical to today's hook behavior | config `security.sensitiveDataGate=false` |
| 4 | edge (malformed input) | benign + ambiguous text | no match for ordinary prose, short tokens, partial prefixes, placeholder strings like `AKIAEXAMPLE` below length | prose + near-miss tokens |
| 5 | edge (leak-safety) | result carries no secret material | returned object/serialized diagnostics contain no secret value, prefix/suffix, excerpt, or hash of the matched secret | AWS-key fixture; assert output string lacks the value and its substrings |

## Test Files

- `tests/core/sensitiveValueScanner.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/sensitiveValueScanner.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo (package.json scripts verified).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first — module does not exist).
- [ ] Pattern set is semantically identical to the current `sensitive-data-guard.sh` high-confidence list (parity locked by TASK-039 tests).
- [ ] No secret value, excerpt, or hash appears in return values usable for diagnostics.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads `security.sensitiveDataGate` + SHA-256 allowlist from injected config only.
- Produces (signatures consumed by TASK-037 and mirrored in TASK-038's `sensitive-value-scanner.mjs`):
  - `scanText(text: string, options?: { allowlistHashes?: string[] }) => { hasSecret: boolean, allowed: boolean, labels: string[] }` — labels only, never values.
  - `isSensitiveDataGateEnabled(config) => boolean`
  - `loadSensitiveAllowlist(config) => string[]` (SHA-256 exact-value hashes)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
$ yarn vitest run tests/core/sensitiveValueScanner.test.js
 FAIL  tests/core/sensitiveValueScanner.test.js [ tests/core/sensitiveValueScanner.test.js ]
Error: Failed to load url ../../src/core/sensitiveValueScanner.js (resolved id: ../../src/core/sensitiveValueScanner.js) in tests/core/sensitiveValueScanner.test.js. Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
error Command failed with exit code 1.
```

Verification Output:
```
$ yarn vitest run tests/core/sensitiveValueScanner.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-036

 ✓ tests/core/sensitiveValueScanner.test.js (22 tests) 4ms

 Test Files  1 passed (1)
      Tests  22 passed (22)
   Start at  08:50:58
   Duration  109ms
Done in 0.50s.
```

Status: PASS

Note: Pattern set copied verbatim from sensitive-data-guard.sh TOKEN_PATTERNS (labels + regexes identical) for TASK-039 parity lock. Result object is exactly {hasSecret, allowed, labels} — labels only, no values/excerpts/hashes (asserted in leak-safety test). scanText accepts optional gateEnabled (pass isSensitiveDataGateEnabled(config)) to reproduce the hook's exit-0 gate-off semantics. Full-suite run shows 24 pre-existing/environmental failures in unrelated files (templateParity live-mirror missing in bare worktree, packageVersion 2.4.3-vs-2.4.2 drift, sensitiveDataGuard hook env) — none touch the new module; nothing else imports it. Milestone commit 0128cc0 on handoff/task-036.

---

## Discussion

(chưa có comment)

---

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-sonnet-5
EXECUTOR_MODEL: claude-opus-4-8
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none — all 10 TOKEN_PATTERNS verified verbatim vs base-commit hook (labels + regexes identical), gate (`sensitiveDataGate === false`) and SHA-256 exact-value allowlist semantics match; leak-safe return shape asserted; module has no consumers yet so zero regression surface
  minor: tests/core/sensitiveValueScanner.test.js:23 — odd spacing `'Ab3-_' .repeat(5)` (cosmetic); `allowed` flag semantics are module-defined since interface does not pin it
NEXT_STATUS_FOR_INDEX: approved

## Reviewer Verdict (tier re-review)
VERDICT: approved
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-opus-4-8
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none — re-verified in main tree: all 10 TOKEN_PATTERNS verbatim vs base-commit hook (labels + regexes identical), explicit-false gate and SHA-256 exact-value allowlist semantics match the hook, lastIndex reset prevents /g state bleed, return shape is labels-only (leak-safe), and the hook now consumes the mirror via scanText labels — parity chain hook → sensitive-value-scanner.mjs ≡ src/core/sensitiveValueScanner.js holds; zero regression surface (no other consumers yet)
  minor: tests/core/sensitiveValueScanner.test.js:15 — cosmetic spacing `'Ab3-_' .repeat(5)`; loadSensitiveAllowlist's 64-hex filter is stricter than the hook's typeof-string filter (semantically equivalent — non-hex strings can never match a real digest); `allowed:false` when mixed allowlisted+flagged matches is module-defined, interface does not pin it
NEXT_STATUS_FOR_INDEX: approved
