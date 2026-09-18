# TASK-054 — Lane-A fixes: hook scripts, stdin staging, announcements

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-007/FR-008, §8 output contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: A` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — hook-level hangs, stdin-staging races, and silent blocking/degrade exits. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — per register `Surface:` rows only.
- `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*` — staging fixes only.
- `tests/hooks/**` — new/extended regression tests (this lane owns `tests/hooks/**` in wave 3; assertions needing `tests/handoff/**` go through lane D per PLAN cross-lane rules).
- Foreign-set files ONLY when a lane-A row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only (edit protocol from TASK-053).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/fake-hook fixture | register row evidence |
| 2 | edge (contract) | announcement fixes emit exact SPEC §8 JSON | `systemMessage` / `permissionDecisionReason` / `decision.reason` byte-asserted; silent exits only for irrelevant events | emitted stdout fixture |
| 3 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 4 | edge (staging race) | slow-producer truncation bounded + announced | staged payload cut at deadline yields degrade notice, not silent wrong-output | synthetic slow stdin producer |
| 5 | regression | lane suite slice green | `yarn test tests/hooks` + `yarn test:liveness` pass; C19 posture suites unaffected | full lane slice |

## Test Files

- `tests/hooks/hookInputBounds.test.js` (extend if staging fix confirmed) — or per-bug `tests/hooks/<name>.test.js` created by executor.

## Verification Commands

```bash
yarn test tests/hooks
yarn test:liveness
bash -n .claude/hooks/*.sh templates/.claude/hooks/*.sh
```

## Acceptance Criteria

- [ ] Every Lane-A register row at `fixed` with test name + commit recorded.
- [ ] Announcement fixes byte-assert SPEC §8 shapes.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed files (precision requirement).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: A` (Status, Surface, Root cause, Fix spec, Regression test fields).
- Produces: `fixed` register rows; SPEC §8-compliant emissions for lane-A paths; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-5 (session default)
- EXECUTOR_SUBAGENT: feature-implementer (worktree .worktrees/task-054, branch handoff/task-054)
- Date: 2026-09-18

### Per-bug status

- BUG-C21-01: **fixed** — `hook-input.sh` gained `ukit_input_degraded`/`ukit_emit_input_degraded <failclosed|advisory>` (§8 shapes). Wired into every Lane-A gated hook: failclosed (`ask`+exit 2) in block-dangerous.sh and protect-files.sh; advisory (`systemMessage`+exit 0) in auto-allow-bash, completion-gate, compress-output, post-edit-verify, handoff-model-guard, pre-edit-backup, record-execution, project-important, stale-spec-guard, task-watchdog, skill-router, verification-guard, vision-router. `handoff-resume.sh`, `context-window-guard.sh`, `context-hardcap-gate.sh` skipped — register grants them wholly to lane D this cycle. compress-output.sh inline-fallback stall path (SUS-02) also emits a degrade notice now instead of silently compressing nothing.
- BUG-C21-02: **fixed** — both staging-refusal paths in sensitive-data-guard.sh now emit a redacted `{"systemMessage":...}` (labels only, no payload bytes) before `exit 2`.
- BUG-C21-03: **fixed** — chosen posture FAIL-CLOSED (parity with staging refusal). Deadline expiry now emits §8 `systemMessage` + `exit 2`; any node crash (non-0/non-2 exit) is mapped to an announced `exit 2` by the wrapper. No silent uninspected pass remains.
- BUG-C21-04: **fixed** — every sync `fs.*Sync` call inside deadline-guarded node blocks converted to `fs.promises`/`fsp.*` awaits in task-watchdog.sh, skill-router.sh, handoff-model-guard.sh, sensitive-data-guard.sh (static assertion: zero offenders). context-window-guard.sh + context-hardcap-gate.sh intentionally untouched (granted to lane D). Two same-class deadline-masquerade `exit(0)` timers in skill-router's worktree/sidechain pre-checks were also fixed to `exit(1)` (BUG-C21-06 mechanism inside a file already in this lane).
- BUG-C21-06: **fixed** — stale-spec-guard.sh pre-check deadline `process.exit(0)` → `process.exit(1)`, so a stalled pre-check falls through to `stale-spec-check.mjs` (fail-open-to-real-check) instead of masquerading as a worktree match.

### RED_OUTPUT (before fixes, `vitest run tests/hooks/c21LaneAFixes.test.js`)

```
Test Files  1 failed (1)
Tests  12 failed | 1 passed (13)
× BUG-C21-01 block-dangerous: stalled producer -> §8 ask + exit 2        (status 0, silent)
× BUG-C21-01 protect-files: stalled producer -> §8 ask + exit 2          (status 0, silent)
× BUG-C21-01 task-watchdog: stalled producer -> systemMessage + exit 0   (silent exit 0)
× BUG-C21-02 oversize refusal -> exit 2 WITH systemMessage               (exit 2, no stdout)
× BUG-C21-02 stalled refusal -> exit 2 WITH systemMessage                (exit 2, no stdout)
× BUG-C21-03 wedged scanner past deadline -> exit 2 + reason             (exit 0, silent pass)
× BUG-C21-03 node crash (exit 1) -> announced fail-closed exit 2         (exit 1, non-blocking)
× BUG-C21-06 deadline pre-check masquerade                                (guard silently skipped)
× BUG-C21-04 task-watchdog.sh sync fs offender                            (:101 readFileSync)
× BUG-C21-04 skill-router.sh sync fs offenders                            (readFileSync/statSync/readdirSync/existsSync/mkdirSync/writeFileSync/renameSync/rmSync across listed lines)
× BUG-C21-04 handoff-model-guard.sh sync fs offenders                     (:80-311)
× BUG-C21-04 sensitive-data-guard.sh sync fs offenders                    (:91,:105)
```

### Verification Output (in worktree, `vitest --root $PWD`)

```
tests/hooks/c21LaneAFixes.test.js: 13/13 PASS (GREEN)
bash -n templates/.claude/hooks/*.sh: OK (all 23 scripts parse)
node --check on extracted heredoc node blocks (sensitive-data-guard, handoff-model-guard, skill-router): OK
tests/hooks (full slice): 641 passed | 1 failed — ONLY failure:
  tests/hooks/ompHookBridge.test.js live-vs-template parity on
  .omp/hooks/pre/ukit-bridge.js → ENOENT: worktrees carry no installed
  .omp mirror (pre-existing environmental gap in ALL worktrees; file is
  lane-B surface BUG-C21-09, not touched by this lane)
tests/liveness: 57/57 PASS
```

- Status: `done`
- Fix commit: see `git log` on branch handoff/task-054 ("milestone: lane-a fixes")
- Isolation: `git diff --name-only` = 17 files, all under `templates/.claude/hooks/` + `templates/.claude/ukit/runtime/hook-input.sh` + `tests/hooks/` — no diff outside register-listed lane-A surfaces. Installed `.claude/hooks` mirrors are not provisioned inside worktrees; they render from these templates on `ukit install`.
- Note: Bash cwd resets to the main repo between calls — a sibling lane's uncommitted changes were observed in the main working tree (lane-B files); this lane's diff above was verified inside the worktree only. Do NOT run `git stash` — stash is shared across worktrees.
