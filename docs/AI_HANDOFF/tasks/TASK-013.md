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
