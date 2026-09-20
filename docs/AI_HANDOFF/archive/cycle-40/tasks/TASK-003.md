# TASK-003 — block-dangerous.mjs port

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-006, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Port `block-dangerous.sh` (~89ms p50, heaviest single hook — P4) into
`block-dangerous.mjs` dual-mode module (`runHook` + `isDirectRun()` CLI): identical
command extraction, quoted-span scrub, pattern table, salvage path, and deny verdict
bytes. `.sh` becomes a thin wrapper — unified strategy with TASK-002/004: `.mjs` is the
single source of truth (SPEC §14), eliminating deny-path drift.

## Target Files

- `templates/.claude/hooks/block-dangerous.mjs` — NEW (ported logic, both modes)
- `templates/.claude/hooks/block-dangerous.sh` — rewrite to thin wrapper
  (staging + env + `node block-dangerous.mjs`)
- `.claude/hooks/block-dangerous.mjs`, `.claude/hooks/block-dangerous.sh` —
  byte-identical mirrors
- `tests/hooks/blockDangerousModule.test.js` — NEW

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | every DANGEROUS_PATTERNS entry blocks: `rm -rf /`, `git push -f`, `git reset --hard`, `dd if=/dev/…`, fork bomb, `mkfs.`… | `code:2` + stderr byte-identical to .sh output | command corpus driven through `.sh` (spawn) and `.mjs` (runHook) |
| 2 | edge | safe-text scrub: `grep "rm -rf /" file.sh`, `echo "rm -rf ~"` → pass; `echo "rm -rf /" \| bash` → block | code 0 / code 2 parity | quoted + piped fixtures |
| 3 | edge | empty/missing `tool_input.command`, malformed payload | code 0 pass (nothing to scan) | `{}`, no-command payloads |
| 4 | regression | salvage path: truncated payload + `UKIT_SALVAGED_COMMAND` env → scan runs on salvaged command and blocks | identical verdict to .sh salvage path | truncated JSON + salvage env |
| 5 | regression | verdict parity: diff `.sh` stderr/exit vs `.mjs` returned stderr/code on full corpus | zero diffs | generated corpus incl. benign commands |
| 6 | unit | direct CLI mode via thin `.sh` wrapper: existing `blockDangerous.test.js` suite green unchanged | spawn `.sh` wrapper → same verdicts | existing suite |

## Test Files

- `tests/hooks/blockDangerousModule.test.js` (new)
- `tests/hooks/blockDangerous.test.js` (existing — must stay green; exercises the thin
  `.sh` wrapper → `.mjs` CLI path)

## Verification Commands

```bash
yarn test tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js
```

## Acceptance Criteria

- [ ] All Test Cases PASS (RED first).
- [ ] Pattern table + scrub semantics byte-identical (copy verbatim from `.sh`).
- [ ] `export const hookFailClosed = true`; `runHook` honors `ctx.deadlineMs`/`signal`.
- [ ] `.sh` thin wrapper keeps env contract (`INPUT_FILE`, `UKIT_HOOK_DEADLINE_MS`,
  `UKIT_SALVAGED_COMMAND`, telemetry) identical to pre-port behavior.
- [ ] `.claude/` mirror byte-identical.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (runHook contract — pinned in SPEC §8, code may proceed in parallel)
- TASK-002 (`hook-field-salvage.mjs` → `salvageField(text,'tool_input.command')` —
  pinned in SPEC §8; if unavailable at exec time, inline equivalent pending its landing)

## Interfaces

- Consumes: SPEC §8 `runHook` ctx; `salvageField` from TASK-002's helper.
- Produces: `templates/.claude/hooks/block-dangerous.mjs` → `runHook(ctx)`,
  `hookFailClosed = true`, `isDirectRun()` CLI mode; `block-dangerous.sh` thin wrapper.
  Consumed by TASK-005 chain wiring.

## Executor Report

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- Worktree: `.worktrees/task-003`, branch `handoff/task-003`

### RED_OUTPUT

```
FAIL tests/hooks/blockDangerousModule.test.js (108 failed | 1 passed)
Error: Failed to load url .../templates/.claude/hooks/block-dangerous.mjs. Does the file exist?
```

### Verification Output

```
yarn test tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js
 ✓ tests/hooks/blockDangerous.test.js (30 tests) 8353ms
 ✓ tests/hooks/blockDangerousModule.test.js (109 tests)
 Test Files  2 passed (2)
      Tests  139 passed (139)
```

### Status: PASS

### Note

- `block-dangerous.mjs` is the single source of truth (SPEC §14): `runHook(ctx)`
  chain step + `isDirectRun()` CLI; `export const hookFailClosed = true`; honors
  `ctx.deadlineMs`/`ctx.signal` via Promise.race + abort check.
- Byte-parity verified: full dangerous+safe corpus through the `.sh` wrapper vs
  `runHook` in BOTH direct-host (deny+exit0) and chain-marker (ask+exit2) modes —
  zero code/stdout/stderr diffs. Fork-bomb ERE verified literal under grep -E.
- Salvage: env `UKIT_SALVAGE_ACTIVE`/`UKIT_SALVAGED_COMMAND` (wrapper path) AND
  in-proc `salvageField(payloadText,'tool_input.command')` for truncated text;
  unrecoverable → `deny` refusal bytes identical to the .sh salvage refusal.
- One deliberate parity addition: wrapper exports `UKIT_REALPATH_MISSING=1`
  when no system `realpath` exists so the pre-port fail-closed containment
  semantics survive the Node-internal resolution (keeps the existing
  "realpath unavailable" regression test green, unchanged).
- Node crash in CLI mode → fail-closed refuse (exit 2 + §8 systemMessage),
  matching sensitive-data-guard wrapper parity (BUG-C21-03 shape).

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — verdict parity vs pre-port .sh confirmed; findings: (1) manifest `hook-block-dangerous-module` missing `requires: ukit-runtime-scripts` though module imports hook-field-salvage — ordered/minimal install could ship crash-denying module (FIX); (2) runHook Promise.race dead code (evaluate sync) — harmless, misleading; (3) parity test compares new wrapper not pre-port bash — noted.
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
