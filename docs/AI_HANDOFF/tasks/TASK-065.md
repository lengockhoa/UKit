# TASK-065 — Lane-A fixes: hook scripts, stdin staging, announcements, R2 residual

- Status: `done`
- Size: `L`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-007/FR-008, §8 output contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: A` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — hook-level hangs, stdin-staging races, silent blocking/degrade exits, deadline-escaped awaits — PLUS the carried residual R2 (`handoff-resume.sh` sync `readFileSync`/`existsSync` inside its own 3000ms deadline → convert to `fsp` async per the C21-04 pattern). One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — per register `Surface:` rows only; `handoff-resume.sh` (both copies) for R2.
- `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*` — staging fixes only.
- `tests/hooks/**` — new/extended regression tests (this lane owns `tests/hooks/**` in wave 3; assertions needing `tests/handoff/**` go through lane D per cross-lane rules).
- Foreign-set files ONLY when a lane-A row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules).
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/fake-hook fixture | register row evidence |
| 2 | happy (R2) | stalled-fs RUN.md/INPUT read inside `handoff-resume.sh` deadline | injected blocking `fsp.readFile` → node block still self-terminates within its deadline; no silent sync-read wedge | stubbed fs fixture (C21-04 test pattern) |
| 3 | edge (contract) | announcement fixes emit exact SPEC §8 JSON | `systemMessage` / `permissionDecisionReason` / `decision.reason` byte-asserted; silent exits only for irrelevant events | emitted stdout fixture |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 5 | edge (deadline) | converted `await fsp.*` still inside armed deadline | deadline fires + `process.exit` reached when only the fsp op is pending | injected stalled-fs |
| 6 | regression | lane suite slice green | `yarn test tests/hooks` + `yarn test:liveness` pass; C21 announce-shim suites unaffected | full lane slice |

## Test Files

- `tests/hooks/c22LaneAFixes.test.js` (or per-bug `tests/hooks/<name>.test.js` created by executor) — per SPEC §11; extend `tests/hooks/hookInputBounds.test.js` if a staging fix is confirmed.

## Verification Commands

```bash
yarn test tests/hooks
yarn test:liveness
bash -n .claude/hooks/*.sh templates/.claude/hooks/*.sh
```

## Acceptance Criteria

- [ ] Every Lane-A register row at `fixed` with test name + commit recorded (incl. the R2 row).
- [ ] Announcement fixes byte-assert SPEC §8 shapes.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed files (precision requirement).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: A` (Status, Surface, Root cause, Fix spec, Regression test fields); the R2 row (`Source: carried C21 residual`).
- Produces: `fixed` register rows; SPEC §8-compliant emissions for lane-A paths; consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---


## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: swe-2-medium (session model — feature-implementer subagents inherit the parent model)
EXECUTOR_SUBAGENT: feature-implementer agents (lane-A waves) + orchestrator bookkeeping
Status: PASS — register rows verified by TASK-069 gate; see Reviewer Verdict for scope.

## Reviewer Verdict

- **Verdict: APPROVED-WITH-MINOR** — all 7 lane-A fixes correct against their register root causes; §8 `systemMessage` emissions byte-correct; template↔installed parity byte-identical; all lanes green. One bookkeeping/ownership deviation only.
- REVIEWER_MODEL: claude-opus
- REVIEW_TARGET_TYPE: task
- Scope: BUG-C22-02/03/04/06/07/08/09 + R2 residual; commits 21565e6, 060d429, 8813e09, ca6e9c3, a75f1f2, 31fb726, b045229.

### Findings

- PASS — sync fs inside armed unref'd deadlines converted to `fsp` async; missing-script, deadline-expiry, and catch-all paths now emit `{"systemMessage":"UKit <hook>: ..."}` on stdout before `exit 0`; fail-open postures preserved; BUG-C22-03 correctly dropped `>/dev/null` so emissions reach stdout.
- PASS — `diff -q` byte-identical on all 9 touched hooks + `output-compression.mjs` (installed copies gitignored).
- PASS — zero residual sync fs calls inside deadline windows of handoff-resume, reset-compact-pressure, auto-prune-bash, auto-allow-bash.
- MINOR-1 — commit 060d429 (BUG-C22-03) also ships the BUG-C22-10 count-cap overflow fix inside `templates/.claude/ukit/runtime/output-compression.mjs` — a lane-B file with no `Cross-lane files:` grant on BUG-C22-03's row; BUG-C22-10's recorded `Fix commit: 0c9764b` contains only the test file, so the register's fix-commit field does not point at the actual fix. Code is correct (eligible-count from dirents, not scanned sample) and covered by `tests/liveness/c22SweepCountCap.test.js` — bookkeeping deviation only.
- MINOR-2 — test file needed follow-up b045229 replacing fifo-stall fixtures with never-settling-lock/big-read fixtures (fifo reads keep a threadpool request alive past `process.exit`); reasonable correction, green.

### Fresh verification (reviewer-run, this session)

- `yarn test tests/hooks` → 31 files / 672 tests PASS (41.6s)
- `yarn vitest run tests/hooks/c22LaneAFixes.test.js` → 14/14 PASS
- `yarn vitest run tests/liveness/c22SweepCountCap.test.js` → 6/6 PASS
- `diff -q` parity: 9 hooks + output-compression.mjs identical
- `grep` for sync fs in 4 deadline-window hooks: none
- `git show --stat` on all 7 fix commits: file sets match register Surfaces except MINOR-1
