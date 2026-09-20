# TASK-002 — sensitive-data-guard.mjs port + salvage helper

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-005, §FR-007, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Port `sensitive-data-guard.sh`'s inline-node scan + bash salvage glue into
`sensitive-data-guard.mjs` — dual-mode module (in-proc `runHook` + direct-run CLI),
byte-identical verdicts. Ship shared `hook-field-salvage.mjs` helper. `.sh` becomes a
thin wrapper (staging + env + `node sensitive-data-guard.mjs`).

## Target Files

- `templates/.claude/hooks/sensitive-data-guard.mjs` — NEW (ported logic, both modes)
- `templates/.claude/hooks/sensitive-data-guard.sh` — rewrite to thin wrapper
- `templates/.claude/ukit/runtime/hook-field-salvage.mjs` — NEW shared salvage helper
- `.claude/hooks/sensitive-data-guard.mjs`, `.claude/hooks/sensitive-data-guard.sh`,
  `.claude/ukit/runtime/hook-field-salvage.mjs` — byte-identical mirrors
- `tests/hooks/sensitiveDataGuardModule.test.js` — NEW

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | detection parity: `sk-...` in Bash command / Read of `.env` / prompt text | `runHook` → `code:2`, stderr+systemMessage byte-identical to .sh output | corpus: same payloads driven through `.sh` (spawn) and `.mjs` (runHook) |
| 2 | edge | clean payload → `code:0`, empty stdout/stderr | pass | benign command payload |
| 3 | edge | salvage: truncated payload with provably-complete `tool_input.command` → real scan on salvaged value; incomplete field → fail-closed refusal | complete→scan verdict; incomplete→code 2 refusal | truncated JSON fixtures via `salvageField` |
| 4 | regression | module crash/timeout → fail-closed refusal identical to BUG-C21-03 path (`systemMessage` "crashed/timed out…" + code 2) | no silent pass | injected throw / wedged scan fixture |
| 5 | unit | direct CLI mode: `.sh` thin wrapper still passes existing suite | `tests/hooks/sensitiveDataGuard.test.js` green unchanged | spawn `.sh` |
| 6 | unit | `salvageField` unit matrix: complete string, escaped quotes, missing field, truncated mid-string | `{complete,value}` per case | text fixtures |

## Test Files

- `tests/hooks/sensitiveDataGuardModule.test.js` (new)
- `tests/hooks/sensitiveDataGuard.test.js` (existing — must stay green)

## Verification Commands

```bash
yarn test tests/hooks/sensitiveDataGuardModule.test.js tests/hooks/sensitiveDataGuard.test.js
```

## Acceptance Criteria

- [ ] All Test Cases PASS (RED first).
- [ ] Verdict bytes identical between `.sh` and `.mjs` on the shared corpus.
- [ ] `.sh` remains functional standalone (staging, salvage env, telemetry).
- [ ] `.claude/` mirrors byte-identical.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none) — contract from SPEC §8; does NOT touch the runner, settings.json, or bridge.

## Interfaces

- Consumes: `sensitive-value-scanner.mjs` (`scanText`, `isSensitiveDataGateEnabled`,
  `loadSensitiveAllowlist`); SPEC §8 `runHook` signature.
- Produces:
  - `templates/.claude/hooks/sensitive-data-guard.mjs` → `runHook(ctx)`,
    `export const hookFailClosed = true`, `isDirectRun()` CLI mode
    (env contract identical to today's heredoc: `INPUT_FILE PROJECT_ROOT SCRIPT_PATH
    UKIT_HOOK_DEADLINE_MS UKIT_SALVAGE_ACTIVE UKIT_SALVAGED_EVENT
    UKIT_SALVAGED_TOOL_NAME UKIT_SALVAGED_FIELD_NAME UKIT_SALVAGED_FIELD_VALUE`).
  - `ukit/runtime/hook-field-salvage.mjs` →
    `export function salvageField(text, dotPath) → { complete: boolean, value: string|null }`
    (consumed by TASK-003 for `tool_input.command` salvage).
