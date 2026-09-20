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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (main session)

### RED_OUTPUT (first run, before implementation)

```
yarn test tests/hooks/sensitiveDataGuardModule.test.js
 FAIL  tests/hooks/sensitiveDataGuardModule.test.js (19 tests | 19 failed)
 Error: Failed to load url .../templates/.claude/hooks/sensitive-data-guard.mjs. Does the file exist?
 Error: Failed to load url .../templates/.claude/ukit/runtime/hook-field-salvage.mjs. Does the file exist?
 Error: ENOENT: no such file or directory, open '.../.claude/hooks/sensitive-data-guard.mjs'
 Test Files  1 failed (1)
      Tests  19 failed (19)
```
(RED commit: "handoff: TASK-002 RED — sensitiveDataGuardModule tests (19 failing)")

### Verification Output

```
yarn test tests/hooks/sensitiveDataGuardModule.test.js tests/hooks/sensitiveDataGuard.test.js
 ✓ tests/hooks/sensitiveDataGuardModule.test.js (19 tests) 1374ms
   ✓ runHook parity with .sh (shared corpus) > byte-identical verdicts (code, stdout, stderr)
   ✓ direct CLI mode > matches the .sh verdict bytes on detection and pass
 ✓ tests/hooks/sensitiveDataGuard.test.js (57 tests) 16864ms
   ✓ shared scanner consumption > verdicts identical to sensitive-value-scanner.mjs corpus
   ✓ truncated payload salvage > complete salvaged secret-dumping command (cat .env) -> blocked
   ✓ truncated payload salvage > complete salvaged benign command -> clean pass
   ✓ truncated payload salvage > complete salvaged Read of a secret file -> blocked
   ✓ truncated payload salvage > complete salvaged prompt containing a secret -> blocked
   ✓ truncated payload salvage > cut INSIDE the scanned field -> fail-closed refusal
   ✓ truncated payload salvage > unrecoverable tool_name -> fail-closed refusal
 Test Files  2 passed (2)
      Tests  76 passed (76)
```

Adjacent suites (regression sweep over every test touching this hook):
c21LaneAFixes 13/13 · hookInputBounds 29/29 · hookTelemetry 11/11 ·
settingsHookCoverage 19/19 · hookWatchdogCoverage+c38NoFreezeMatrix+packageArtifact+
hookProcessTree+classifyHang 105/105 · ompHookBridge 99+hangScenarios 20 = 119/119 ·
installPipeline 140 + selectItems 23 = 163/163 — all PASS.

### Status: PASS

### Note

- `templates/.claude/hooks/sensitive-data-guard.mjs` — dual-mode port:
  `export const hookFailClosed = true`, `runHook(ctx) -> {code,stdout,stderr}`,
  `isDirectRun()` CLI mode replicating the heredoc env contract
  (INPUT_FILE/PROJECT_ROOT/SCRIPT_PATH/UKIT_HOOK_DEADLINE_MS/UKIT_SALVAGE_*).
  Verdicts byte-identical to the former .sh on a 13-entry corpus (detection,
  clean pass, envelope lane, scanner-unavailable, timeout, crash, salvage
  refusal). In-proc runHook self-salvages unparseable payloadText via
  salvageField; CLI mode keeps the original env-salvage + fail-open-on-garbage
  semantics (bash wrapper already refuses degraded input).
- `templates/.claude/ukit/runtime/hook-field-salvage.mjs` —
  `salvageField(text, dotPath) -> {complete, value}` porting
  `ukit_salvage_tool_field` semantics verbatim (boundary-proof completeness).
- `.sh` rewritten to thin wrapper: staging (hook-input.sh + inline fallback),
  bash salvage glue (UKIT_SALVAGED_* env), telemetry, then
  `node "$HOOK_DIR/sensitive-data-guard.mjs"` + the NODE_RC crash fail-closed
  block. Dead heredoc removed entirely.
- `.claude/` mirrors byte-identical (verified with cmp).
- manifest: added `hook-sensitive-data-guard-module` item (type hook,
  requires ukit-runtime-scripts) so `ukit install` ships the .mjs —
  autoDiscoverTemplates:false would otherwise leave installed projects with a
  wrapper delegating to a missing file.
- Test updates (implementation-pinning only, no behavior loosening):
  sensitiveDataGuard.test.js — heredoc regex -> thin-wrapper delegation regex;
  scanner-consumption pins re-pointed at the .mjs; staged trees now copy the
  .mjs + salvage helper so fail-closed lanes exercise the real delegation.
  c21LaneAFixes stageHookTree auto-stages a same-basename .mjs companion.
- Contract honored: runner, settings.json, and bridge untouched (TASK-005/008).

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — parity byte-identical vs pre-port .sh; dual-mode clean; findings: (4) literal `null` payload → SALVAGE_REFUSAL exit 2 vs .sh exit 0 (narrow edge); (5) unparseable in-proc payload → fail-closed vs .sh fail-open (stricter, defensible — add comment); (6) block-path stdout-before-stderr ordering nit.
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
