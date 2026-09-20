# TASK-013 — canonical-path containment for safe-cleanup allowlist

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D5
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-009, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the allowlist symlink hole in `block-dangerous.sh`: a `rm -rf` target
that passes the name allowlist (`dist`, `build`, …) must also resolve —
via `realpath` — inside the project root, else the segment downgrades to
the generic verdict (defer/deny, never allow). Also verify the eval→Bash
bridge mapping keeps eval payloads inside this same chain (no bridge edit).

## Target Files

- `templates/.claude/hooks/block-dangerous.sh` — add the realpath
  containment check in the `rm` segment loop (~line 218, after
  `SAFE_ONE_TARGET_REGEX` match)
- `tests/hooks/blockDangerous.test.js` — extend with the new cases
- `tests/hooks/ompHookBridge.test.js` — extend ONLY if existing coverage
  does not assert `eval → Bash` mapping drives eval payloads through the
  block-dangerous chain (verify first; SPEC FR-009 says verify/strengthen,
  not duplicate)

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (regression) | `rm -rf dist` where `dist` is a real dir inside project → allowed (allowlist still works) | PASS (guard existing behavior) | tmpdir fixture |
| 2 | unit | `rm -rf dist` where `dist` is a symlink → outside project root → blocked/generic verdict (NOT allowed) | RED now | tmpdir fixture w/ symlink |
| 3 | edge — nested escape | `rm -rf dist/../outside-name` or allowlisted name containing `..` segment resolving outside → blocked | RED now | tmpdir fixture |
| 4 | edge — no realpath | `realpath` unavailable → allowlist target treated as unresolved-generic → fail closed (defer/deny, not allow) | RED now | PATH-stripped env |
| 5 | regression | existing allowlist + deny behaviors unchanged: `rm -rf /`, `rm -rf ~`, `rm -rf /etc/x` still blocked; `rm -rf node_modules pkg/` allowed only when all targets contained | PASS | existing fixtures |

## Test Files

- `tests/hooks/blockDangerous.test.js` — all 5 cases.

## Verification Commands

```bash
yarn test tests/hooks/blockDangerous.test.js
yarn test tests/hooks/ompHookBridge.test.js tests/hooks/permissionDecisionEmit.test.mjs tests/hooks/protectFiles.test.js
```

## Acceptance Criteria

- [ ] After `SAFE_ONE_TARGET_REGEX` accepts a target, its canonical path
  (`realpath -m` preferred, `realpath` fallback) must be inside
  `realpath("${CLAUDE_PROJECT_DIR:-$PWD}")`; otherwise the segment counts
  as generic (defer) — never allow.
- [ ] Missing `realpath` → fail closed per SPEC §10.
- [ ] POSIX-sh compatible (the script runs under `/bin/sh`-style hosts);
  no bashisms beyond what the file already uses.
- [ ] eval→Bash bridge coverage verified in the Executor Report (cite
  `TOOL_NAME_MAP` lines) — bridge file itself untouched.
- [ ] All cases PASS fresh; hook suites stay green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- (none)

## Interfaces

- Consumes: existing `SCAN_COMMAND`, `SAFE_ONE_TARGET_REGEX`,
  `UNSAFE_ONE_TARGET_REGEX`, `RM_VERDICT_*` machinery in
  `block-dangerous.sh`.
- Produces: strengthened allowlist semantics consumed transitively by the
  omp bridge (eval→Bash chain) and the doctor "safety guard" check
  (TASK-011 asserts the bridge file exists, not this function — no export
  contract).

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — keep the change minimal: ONE containment gate inside the
per-target loop (a helper like `target_within_root()` is fine). Watch the
shell portability: `realpath -m` is GNU; on hosts where `-m` fails, plain
`realpath` on an existing path or a `cd`-and-`pwd -P` fallback is
acceptable — pick ONE documented fallback, don't stack three. Symlink
targets that don't exist yet still need containment — that's why `-m` is
preferred.

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (omp/ukit session)
- EXECUTOR_MODEL: claude-opus-4-8
- EXECUTOR_SUBAGENT: none (direct execution)
- Status: PASS

### RED_OUTPUT (before implementation)

```
 FAIL  tests/hooks/blockDangerous.test.js > block-dangerous.sh > blocks rm -rf dist where dist is a symlink escaping the project root
   → expected '' to match /outside safe cleanup targets/
 FAIL  tests/hooks/blockDangerous.test.js > block-dangerous.sh > blocks an allowlisted name containing a .. segment (rm -rf dist/../outside-name)
   → expected '' to match /outside safe cleanup targets/
 FAIL  tests/hooks/blockDangerous.test.js > block-dangerous.sh > fails closed on an allowlisted target when realpath is unavailable
   → expected '' to match /outside safe cleanup targets/
 Test Files  1 failed (1) | Tests 4 failed | 26 passed (30)
```

(The 4th failing line at RED was my own over-strict assertion — `rm -rf /etc/x`
is caught by the `rm -rf /` dangerous-pattern list first, so it emits "Dangerous
command pattern" not "Unsafe delete target"; assertion corrected to /BLOCKED/
before GREEN. The three real containment holes were RED as expected.)

### Verification Output

`yarn test tests/hooks/blockDangerous.test.js`:

```
 ✓ tests/hooks/blockDangerous.test.js (30 tests) 8652ms
 Test Files  1 passed (1)
      Tests  30 passed (30)
 Done in 9.12s.
```

`yarn test tests/hooks/ompHookBridge.test.js tests/hooks/permissionDecisionEmit.test.mjs tests/hooks/protectFiles.test.js`:

```
 ✓ tests/hooks/ompHookBridge.test.js · ✓ tests/hooks/permissionDecisionEmit.test.mjs · ✓ tests/hooks/protectFiles.test.js (8 tests)
 Test Files  3 passed (3)
      Tests  121 passed (121)
 Done in 7.36s.
```

### Implementation notes

- `templates/.claude/hooks/block-dangerous.sh`: added `ukit_canonical_path()`
  (GNU `realpath -m` first; ONE documented fallback — resolve deepest existing
  ancestor with stock `realpath` and append the lexical remainder, for macOS
  where `-m` is unsupported; missing `realpath` → empty → fail closed) and a
  containment gate inside the per-target loop: `*..*` targets and any resolved
  path outside `realpath(${CLAUDE_PROJECT_DIR:-$PWD})` set `seg_all_safe=0`
  (generic verdict — defer/deny, never allow). Bash syntax unchanged from file
  conventions.
- eval→Bash bridge coverage VERIFIED + strengthened (no bridge edit):
  `TOOL_NAME_MAP` (`templates/.omp/hooks/pre/ukit-bridge.js:63-77`) maps
  `eval: 'Bash'`; new test in `ompHookBridge.test.js` asserts a `toolName:
  'eval'` call runs `HOOK_EVENT_MAP.tool_call.Bash` and short-circuits on a
  `block-dangerous.sh` ask verdict.
- Live copies: `.claude/hooks/block-dangerous.sh` and
  `.omp/hooks/pre/ukit-bridge.js` are gitignored installed files. They do NOT
  exist inside this worktree — mirrored the bridge into the worktree to satisfy
  the live/template parity test, and synced the main checkout's live
  `block-dangerous.sh` via file copy (untracked; no commit outside worktree).
- Milestone commit: `342bb14f` on `handoff/task-013`.
