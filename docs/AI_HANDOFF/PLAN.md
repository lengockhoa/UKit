# Handoff Plan — C39: AI Review Bugs Report remediation (deferred findings + residual risks + archive)

Status: `ready`

<!--
File này CHỈ dùng cho luồng Handoff Quality Gate.
Daily prompt / quick fix → KHÔNG cần đụng vào đây, UKit vẫn chạy flow cũ bình thường.
-->

## 1. Intent / Goal

Handle everything still open in
`docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md`: the 4 deferred
"unmeasured" hooks (measure → fix what's actually slow → close the rest with
evidence), the SessionEnd chain residual, the two residual risks (`:N`
timeout-suffix honoring, chain failure-taxonomy observability), then sync
docs, bump/publish, and archive the report into `archive/cycle-39/`.

## 2. Scope

- In scope:
  - `templates/.claude/hooks/session-episode.sh` + installed mirror `.claude/hooks/session-episode.sh` (held-stdin stall fix)
  - `templates/.claude/settings.json` + installed `.claude/settings.json` (SessionEnd group — only if FR-003 trims)
  - `tests/hooks/` (new: stall regression, SessionEnd chain, `:N` suffix guard)
  - `src/core/hookChainDoctor.js` (new) + `src/cli/commands/doctor.js` + `tests/cli/` (doctor check)
  - `scripts/perf/` (re-run audit-perf / bench for evidence)
  - Docs: `docs/WORKLOG.md`, `CHANGELOG.md`, `package.json` version, `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` → archive
- Out of scope: F1–F10 rework, runner redesign, lane-A test drift (38 pre-existing failures), output quality.
- Risk surface: `.claude/settings.json` / `templates/.claude/settings.json` are shared installed/shipped pairs — any template change must keep the installed copy consistent (hookChainConsolidation.test.js asserts `installed.hooks === rendered.hooks`). session-episode.sh is SessionEnd-path — must ALWAYS exit 0.

## 3. Approach

- Reuse existing machinery: telemetry already aggregates per-script
  `elapsedMs` inside `hook-chain-runner` rows — TASK-001 measures by
  re-aggregating `.ukit/storage/cache/hook-latency/*.jsonl` plus a direct
  bench, not new instrumentation.
- session-episode.sh fix mirrors the proven TASK-235 pattern: evaluate the
  `learning.episodes.autoWrite` config gate BEFORE the bounded stdin stage
  so the common (gate-off) path never waits on a held pipe. Keep
  always-exit-0 + dedupe contract.
- `:N` guard: extend hookChainConsolidation tests (or a sibling file) to
  parse every script arg in every group against the authoritative
  script→seconds map from SPEC §2 FR-004, plus outer-timeout ≥ suffix-sum.
- Doctor check: read-only scan of recent hook-latency rows, summary counts
  by `outcome`/`failureKind`; warn only on fail-closed-gate failures.
- Finalize last: docs sync → version bump (2.7.3 → next patch, expected —
  shipped template changed) → `npm publish` (release policy: same cycle) →
  archive report.

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | regression | session-episode.sh exits fast when `learning.episodes.autoWrite` is off, without waiting for stdin EOF | `tests/hooks/sessionEpisodeHook.test.js` | elapsed < 500ms with stdin held open; exit 0 | config with `autoWrite:false`; pipe that never closes |
| 2 | edge | session-episode.sh still exits 0 when config file is missing/corrupt | `tests/hooks/sessionEpisodeHook.test.js` | exit 0, no episode spawn | missing `.ukit/storage/config.json` |
| 3 | happy | SessionEnd settings group is exactly one runner call with `session-episode.sh:8` and outer timeout ≥ 8 | `tests/hooks/chainSessionEnd.test.js` | assertion pass on rendered template + installed | current settings.json |
| 4 | edge | every script arg in every settings group carries `:N` matching the authoritative map | `tests/hooks/chainTimeoutSuffixes.test.js` | all args match; group timeout ≥ suffix sum | current settings.json |
| 5 | regression | suffix guard fails if a chained script loses its `:N` or drifts from the original timeout (e.g. skill-router → 12) | `tests/hooks/chainTimeoutSuffixes.test.js` | RED on mutated fixture, GREEN on real file | fixture settings.json with wrong suffix |
| 6 | happy | `ukit doctor` hook-chain check passes on telemetry with zero non-ok outcomes | `tests/cli/hookChainDoctor.test.js` | check.passed=true, summary counts reported | fixture jsonl, all `ok` |
| 7 | edge | doctor check warns on fail-closed-gate timeout/budget-exhausted rows; passes when telemetry dir absent | `tests/cli/hookChainDoctor.test.js` | warning severity on bad rows; pass on missing dir | fixture jsonl with outcome=timeout on block-dangerous; empty dir |
| 8 | integration | installed `.claude/settings.json` hooks still equal rendered template after any SessionEnd trim | `tests/hooks/hookChainConsolidation.test.js` (existing) | existing suite stays green | post-change settings pair |

## 5. Verification Commands

```bash
yarn test tests/hooks/sessionEpisodeHook.test.js tests/hooks/chainTimeoutSuffixes.test.js
yarn test tests/hooks/ tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js
yarn test tests/consistency tests/manifest
node scripts/perf/audit-perf.mjs   # re-aggregate telemetry for evidence rows
node bin/ukit doctor               # chain-health line visible
# finalize only:
npm publish --dry-run && npm publish
npm view @ngockhoale/ukit version  # must equal package.json
```

## 6. Acceptance Criteria

- [ ] All tests in §4 pass; scoped suites (`tests/hooks/`, `tests/cli/`, consistency, manifest) green — no new failures.
- [ ] 4 deferred findings closed with recorded n/p50/p95/max evidence in the task report.
- [ ] `session-episode.sh` SessionEnd child elapsed ≤300ms gate-off (measured).
- [ ] Every chained script's `:N` suffix verified against original timeouts; guard test locks it.
- [ ] `ukit doctor` surfaces chain failure taxonomy; advisory-only on clean data.
- [ ] If `templates/` changed: version bumped, `npm publish` done, `npm view` == `package.json`.
- [ ] Report archived at `docs/AI_HANDOFF/archive/cycle-39/`; no live docs link to the old path.

## Planner Report

PLANNER_MODEL: claude-opus-4-6 (unic-smart) — handoff-planner subagent
PLAN_REVIEW: Approved by claude-opus-4-6 (unic-smart) — code-reviewer Round 1

## Plan Review Log

### Round 1

Verdict: **Approved** (advisory findings only — none blocking)

Reviewer: independent plan reviewer (REVIEW_TARGET_TYPE=plan). Sources read: PLAN.md, SPEC.md, `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` only.

**Completeness** — All open report items mapped: 4 deferred unmeasured hooks → FR-001 (measure-all + bench ≥10 iters) with FR-002 fixing the one real stall; SessionEnd residual → FR-003; `:N` suffix honoring → FR-004 (authoritative 23-script map carried from report §3 note); failure-taxonomy observability → FR-005 doctor check; report archival → FR-006 (`archive/cycle-39/`); version bump + `npm publish` same-cycle → FR-006/§3/§6 (correctly conditioned on shipped-template change, expected yes). Out-of-scope correctly excludes F1–F10 rework (covers F6 block-dangerous) and the 38 lane-A failures.

**Consistency** — Dependency graph sound: W1 tasks file-disjoint (001: hooks/session-episode.sh pair + sessionEpisodeHook.test.js; 002: settings.json pair + chainSessionEnd.test.js; 003: chainTimeoutSuffixes.test.js; 004: src/core+cli+tests/cli), W2 finalize correctly gated on all W1. Installed-vs-template mirror risk captured by existing test #8.

**Clarity** — Every FR testable; §4 test table has file/expect/pre-state; §5 commands concrete.

**Scope/YAGNI** — Planner pre-measurement (3 hooks ≤49ms all-ok, session-episode 2020ms) is thin (n=1 for the stall) but justified: identical held-stdin mechanism proven in TASK-235 (2090ms→14ms), and FR-001 still forces executor re-measurement with bench before closing. Fixing only the stall is correct, not skipped work. Doctor check is proportionate to the report's "worth watching in production telemetry".

**Advisory findings (non-blocking):**
1. Test #1 threshold (elapsed <500ms) vs acceptance criterion (≤300ms gate-off) — align to ≤300ms or document the looser test bound intentionally.
2. W1 soft coupling: TASK-002 may alter the SessionEnd settings group while TASK-003 asserts the all-group suffix map. FR-003's shape-preservation constraint mitigates; executor should re-run test #4/#5 after any TASK-002 trim lands.
3. FR-006 mentions `docs/STATUS.md` "if touched" — absent from PLAN §2 docs list; harmless but confirm at finalize.
4. FR-001's ≥10-iteration direct bench has no explicit §5 command (`audit-perf.mjs` only re-aggregates telemetry) — executor must add the bench step and record n/p50/p95/max per the acceptance row.
