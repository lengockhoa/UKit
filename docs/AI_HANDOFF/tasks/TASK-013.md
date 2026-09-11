# TASK-013 — Gateway requirements doc + release record 2.3.16

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 (success 3), §3 (Docs + release), §4 (T-013 rows), §5, §6 (bullets 4-5), §7 (inherited by reference)

## Goal

Ghi lại hợp đồng gateway bằng văn bản (`docs/GATEWAY.md`) để lần "lỗi kiểu này" tiếp theo có tài
liệu đưa cho người vận hành gateway, và đóng cycle thành release 2.3.16: version bump, changelog,
worklog, status — đúng pattern release-record của C9 (TASK-009) và C10.

## Target Files

- `docs/GATEWAY.md` — (new) gateway/proxy requirements, operator-facing, in English (repo docs
  language), three requirement sections + client-side knob table + probe pointer.
- `CHANGELOG.md` — new `## 2.3.16 - 2026-09-11` section at the top, following the existing
  P1-style bold-lead-in format (see `## 2.3.15` section), covering: (1) managed gateway resilience
  env keys with never-clobber/idempotent semantics, (2) `ukit doctor --gateway` live probe
  (buffering + non-Message HTTP-200 detection), (3) `docs/GATEWAY.md` requirements.
- `package.json` — version `2.3.15` → `2.3.16`.
- `tests/core/packageVersion.test.js` — assertion `'2.3.15'` → `'2.3.16'`.
- `docs/WORKLOG.md` — one cycle entry per its Budget Rules (top-of-file, dated 2026-09-11).
- `docs/STATUS.md` — current-state update: gateway stall root cause + what C11 shipped; explicitly
  note the residual unknown (suite coverage is hermetic via injected `fetchImpl`; a live
  `ukit doctor --gateway` round-trip against the real gateway was not run in CI).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | version gate tracks the bump | `yarn vitest run tests/core/packageVersion.test.js` passes with `version is 2.3.16`. RED before the bump (asserts `2.3.15`) | current package.json at 2.3.15 |
| 2 | content | changelog documents all three deliverables | `grep -c` finds a `## 2.3.16` section containing, on its section span: `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS`, `doctor --gateway`, and `GATEWAY.md` (all four substrings present between `## 2.3.16` and the next `## ` heading) | CHANGELOG.md head at `## 2.3.15` |
| 3 | content — new doc | GATEWAY.md states the three requirements | `docs/GATEWAY.md` exists and contains three sections matching: SSE/bytes relayed unmodified without full-response buffering; stream kept alive ≥600s (no idle kill under the watchdog); non-streaming route returns a real Anthropic Message with a `request-id` header — plus a client-knobs table naming both managed env keys and `ukit doctor --gateway` | file does not exist yet (expect RED on a `test -f` precheck) |
| 4 | gate | release gate | `yarn release:verify` exits 0 (artifact test + core suite + `npm pack --dry-run` — this also proves `docs/GATEWAY.md` does not break the `files` allowlist check since docs/ is not shipped) | full working tree of this cycle |

Kinds covered: version-consistency regression, changelog content-presence, new-doc content
structure, release gate command — different kinds, per plan §4.

## Test Files

- `tests/core/packageVersion.test.js` — updated assertion (case 1).
- No new test file: cases 2-3 are content checks and case 4 is the repo's own release gate,
  verified by the commands below — consistent with the C9/C10 release-record task pattern
  (TASK-009 used the same shape).

## Verification Commands

```bash
yarn vitest run tests/core/packageVersion.test.js
grep -n "## 2.3.16" CHANGELOG.md
grep -n "request-id\|CLAUDE_STREAM_IDLE_TIMEOUT_MS\|CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK" docs/GATEWAY.md
yarn release:verify
```

(No lint/typecheck script exists in this repo — see PLAN.md §5. `yarn release:verify` runs the core
suite internally, so no separate `yarn test:release-core` call is required for this task, but it is
also safe to run.)

## Acceptance Criteria

- [ ] Case 1 RED→GREEN: `packageVersion.test.js` asserts `2.3.16` and passes only after the bump.
- [ ] `CHANGELOG.md` has a complete `## 2.3.16` section covering all three deliverables (case 2).
- [ ] `docs/GATEWAY.md` exists with the three requirement sections + client-knob table (case 3).
- [ ] `yarn release:verify` exit 0 (case 4).
- [ ] `docs/WORKLOG.md` + `docs/STATUS.md` updated; STATUS names the residual live-verification gap.
- [ ] Không commit git (orchestrator commit ở P3).

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — docs/version only. The changelog and GATEWAY.md describe TASK-011's env keys
  (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`) and
  TASK-012's `ukit doctor --gateway` flag exactly as pinned in PLAN.md §7 and those tasks'
  Interfaces blocks — those specs are the source of truth for the wording, not the other tasks'
  working trees (single-wave parallelism; the names/flags are frozen in the plan).
- Produces: release 2.3.16 (package.json version + changelog section) — consumed by the
  orchestrator's P3 commit.

---

## Discussion

### 2026-09-11 · planner · bao-opus
Grounding facts for the executor:
- `tests/core/packageVersion.test.js` pins `expect(pkg.version).toBe('2.3.15')` — BOTH the semver
  assertion and this literal must move to `2.3.16`.
- `scripts/release/verify-release.mjs` runs three steps: `yarn test:artifact`,
  `yarn test:release-core`, `npm pack --dry-run --json`. Note `package.json` `files` allowlist does
  NOT include `docs/` — GATEWAY.md is a repo doc, not shipped content; do not add it to `files`.
- CHANGELOG format reference: read the `## 2.3.15 - 2026-09-11` section for the house style
  (prose lead paragraph naming the root cause + bold per-fix bullets).
- GATEWAY.md audience is the gateway operator (UNIC or any proxy): keep it requirement-first, each
  requirement phrased as testable behavior ("SSE pings and bytes must arrive incrementally; the
  proxy MUST NOT buffer the full response before forwarding"), then the client-side fallback knobs
  table. Mention explicitly that `ukit uninstall` leaves the managed keys in place (inert defaults)
  so operators are not surprised — this was declared out-of-scope in PLAN §2.
- STATUS.md wording for the gap: hermetic fetchImpl coverage only; live round-trip is a manual
  `ukit doctor --gateway` run on a gateway-connected machine, pending until the release is used.

(chưa có comment khác)

---

## Executor Report

(chưa thực hiện)

---

## Reviewer Verdict

(chưa review)
