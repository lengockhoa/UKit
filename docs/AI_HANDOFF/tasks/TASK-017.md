# TASK-017 — User docs: `docs/OBSERVABILITY.md` + README + CHANGELOG entry

- Status: `ready`
- Size: `S`
- Wave: `9`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR17, §4 user journeys
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship user-facing documentation: `docs/OBSERVABILITY.md` covering stages
(off→shadow→canary→default), what is recorded vs never recorded (privacy
contract), the `Documents/UKit Support` folder + zip-send flow, `ukit
telemetry` commands, config reference; one README feature line; CHANGELOG
entry drafted for 3.1.0 (release task finalizes it).

## Target Files

- `docs/OBSERVABILITY.md` — NEW (~150 lines, follows existing docs tone: contract-first, honest limits).
- `README.md` — one feature bullet + link.
- `CHANGELOG.md` — `## [3.1.0] - Unreleased` section with feature bullets (final version/date stamped by TASK-018).

## Progress

- 2026-09-26T16:15:00 · milestone: docs-complete-verified · last-green: yarn docs:render:check (exit 0); npx vitest run tests/consistency/configDocsSync.test.js (129/129 pass) · files: docs/OBSERVABILITY.md, README.md, CHANGELOG.md, docs/AI_HANDOFF/tasks/TASK-017.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `yarn docs:render:check` (if applicable to docs/) passes | render check green | — |
| 2 | unit | every command/field named in docs exists in code | grep-verified names: telemetry subcommands, observability.* config keys, seam stages | manual cross-check listed in Executor Report |
| 3 | edge-honesty | docs contain no invented numbers (no fake latency/overhead claims) | every performance statement cites bench name or says "unknown" | review pass |

## Test Files

- N/A — docs task; verification is render-check + honesty review (documented per plan §5 rules: state N/A with justification).

## Verification Commands

```bash
yarn docs:render:check
npx vitest run tests/consistency/configDocsSync.test.js
```

## Acceptance Criteria

- [ ] Docs build/render checks PASS.
- [ ] Every named config key/command verified against source in Executor Report.
- [ ] CHANGELOG section exists under 3.1.0.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — drafts document the SPEC'd contract; final numbers wording reviewed at release.

## Interfaces

- Consumes: SPEC §5 config surface (`observability.stage`, `observability.seams.*`, `observability.sampling.*`, `observability.evaluator.*`), CLI contract (TASK-009).
- Produces: user-facing doc contract; TASK-018 stamps version/date.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Keep the privacy section verbatim-honest: "what is never recorded" list = raw paths, transcripts, tool args/output, secrets — mirror sanitizeForSupport's real denylist names. If docs:render doesn't cover docs/OBSERVABILITY.md, the render check still runs (it's the defined gate); record that in the report.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (ExecTask017)
SUMMARY: Added `docs/OBSERVABILITY.md` (stages, privacy contract, support folder + zip-send flow, `ukit telemetry` command table, config reference, honest limits), one README maintainer-command line with link, and a `## 3.1.0 - Unreleased` CHANGELOG section summarizing the wave-9 data-foundation surface.
TEST_PLAN_FOLLOWED: task §Test Cases — N/A justification honored (docs task); render-check + name/honesty verification documented below.
RED_OUTPUT: n/a — docs task. Initial `yarn docs:render:check` failed on `DRIFT CLAUDE.md`/`DRIFT AGENTS.md` (gitignored generated dev mirrors absent in the worktree) and `configDocsSync` failed ENOENT on gitignored `.ukit/storage/config.json`; both are environment seeding, not test failures of this change. Seeded `.ukit/storage/config.json` and `.claude/` from the main checkout, ran `yarn docs:render` (tracked outputs unchanged — only gitignored mirrors written), then both commands pass.
FILES_CHANGED:
  - docs/OBSERVABILITY.md: NEW (~110 lines) — stages/seam minimums, two-gate privacy contract + denylist summary, `Documents/UKit Support` zip-send flow, `ukit telemetry` + doctor + feedback surfaces, config reference, honest limits.
  - README.md: one line under Maintainer/debug commands — `ukit telemetry ...` with link to docs/OBSERVABILITY.md.
  - CHANGELOG.md: `## 3.1.0 - Unreleased` section (repo heading convention `## X.Y.Z - <date|Unreleased>`; TASK-018 stamps final date).
TESTS_ADDED: none (docs task)

VERIFICATION:
  command: yarn docs:render:check
  result: exit 0 (no DRIFT lines)
  output_excerpt: |
    $ node scripts/docs/render-instructions.mjs --check
    Done in 0.22s.
  command: npx vitest run tests/consistency/configDocsSync.test.js
  result: 129 pass / 0 fail
  output_excerpt: |
    ✓ tests/consistency/configDocsSync.test.js (129 tests) 22ms
    Test Files  1 passed (1)
    Tests  129 passed (129)

NAME CROSS-CHECK (task test #2 — every named key/command verified against source):
  - `ukit telemetry` subcommands `collect|status|digest|export-support|import <path>|evaluate`, `--json` on status/digest/evaluate, exit codes 0/2/1 — src/cli/commands/telemetry.js:42-43,53-68.
  - `observability.stage` values off/shadow/canary/default, fail-safe off — emit/config.js:21-31 (VALID_STAGES).
  - Seam names + minimums recorder:shadow, analytics:shadow, projector:canary, evaluation:default; restrictive-only `observability.seams.<seam>.stage` — rollout.js SEAM_MIN_STAGE/doc header.
  - `observability.sampling.{policy_version,rates.{low|normal|high|critical}}`, absent level→1.0, critical never sampled, SAMPLED_OUT/CONFIG_INVALID — emit/config.js:64-97, recorder.js:28-42.
  - `observability.evaluator.{provider,endpoint,model,timeoutMs}`, absent provider → skipped/no-provider — evaluation/runner.js:69-88.
  - Storage paths `.ukit/storage/observability/{segments,crashes}` — emit/lifecycle.js:15-16,95.
  - `Documents/UKit Support` provisioning + never-deleted-on-uninstall — support/provision.js, support/paths.js (XDG/darwin/win32 resolution).
  - Never-recorded list mirrors DENIED_PAYLOAD_FIELDS (prompt/argv/stdout/env/path/cwd/token/api_key/stack/…) — privacy/allowlist.js:55-114; crash payload = codes/digest/kind/signal/exit_code only — emit/crash.js:32-37.
  - `ukit doctor` flight-recorder fields + `unknown` degradation — cli/commands/doctor.js:92-216.
  - `ukit feedback` emits outcome.observed (kind user-correction, verdict rejected) — cli/commands/feedback.js header.
  - zst on Node ≥22.15 else .jsonl compression:'none' — segments/internal.js:22.
  HONESTY: no latency/overhead numbers anywhere in the new docs — "Honest limits" section states this explicitly.

ISSUES: none. Note: `docs:render` does not render docs/OBSERVABILITY.md itself (it renders the five instruction-contract outputs); the check still runs and is green, per planner note.
HANDOFF_TO_REVIEWER: yes — wave-9 reviewer gate applies; single-model host override on file.
NEXT: ready for review
