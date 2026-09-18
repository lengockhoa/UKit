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

## Discussion

(chưa có comment)

---
