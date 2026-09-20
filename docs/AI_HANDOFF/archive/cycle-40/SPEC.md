# SPEC — C40: PERFORMANCE residual fix (P3, P4, P5, P6)

Source: `docs/AI_REPORT/archive/2026-09-20-PERFORMANCE.md` (P1/P2/P6-partial already fixed in C39).
Mandatory constraints (report §Constraints): every hook still runs, same order, same verdicts,
same timeouts, same telemetry; fail-closed gates never fail-open; per-script `:N` honored.

## 1. Problem and context

Every tool call pays 3 spawns per hook row (bash wrapper + node child + telemetry finish node
child ≈ 40–75ms floor). `hook-chain-runner.mjs` already collapses each settings.json matcher
group into ONE node process, but each `.sh` child still re-spawns bash+node internally.
Residual open items:

- **P3** record-execution: `perf-findings.json` REFUTED the "×3 fires per Edit" hypothesis —
  the 3 matcher groups are mutually exclusive, so it fires exactly once per call. The real
  cost is breadth: a full 3-spawn row (~75–110ms) on every PostToolUse of every tool kind.
- **P4** `block-dangerous.sh` p50=89ms — heaviest single hook; its cost is bash + a `node -e`
  JSON-extraction child (jq absent on stock macOS) + telemetry child. `sensitive-data-guard.sh`
  (~60ms) pays the same shape: bash + `node <<NODE` heredoc child that imports
  `sensitive-value-scanner.mjs`.
- **P5** no budget/cap on hooks per event; hot vs cold path undifferentiated.
- **P6** outer `timeout` in settings.json is hand-written (Σ:N + 10s); env knobs
  `UKIT_HOOK_*_MS` could in theory violate outer>inner.

## 2. Goals

- In-proc "module steps" (`.mjs` chain args) in `hook-chain-runner.mjs`: zero extra spawns per
  step, identical order/verdict/timeout/telemetry semantics.
- `record-execution`, `sensitive-data-guard`, `block-dangerous` run as module steps on both
  hosts (Claude settings.json chains AND omp `ukit-bridge.js` lists).
- A static guard test makes hook-count budget + outer≥Σ:N+10s margin + settings↔bridge
  mirror fail loudly on drift.
- Measurable: PreToolUse Bash chain loses 2 script children (~130ms p50 → target <220ms);
  every PostToolUse loses the record-execution spawn (~38ms + ~20ms telemetry child).

## 3. Non-goals

- Merging matcher groups (rejected: loses granularity, zero measured gain — see §14).
- Runner-level cross-event dedupe (rejected: already fires once per call).
- Merging advisory hooks into one telemetry sink (deferred — no such hooks exist beyond
  record-execution; recorded as convention instead).
- SessionEnd chain spawn reduction (report already deferred).
- Porting other .sh hooks (compress-output, task-watchdog, etc.) — only the 3 named.

## 4. User journeys

- Claude Code session: tool call → settings.json group → `hook-chain-runner.mjs
  --emit-verdict -` → .sh children AND .mjs module steps execute in declared order →
  identical verdict bytes on stdout/exit code.
- omp session: `ukit-bridge.js` → same runner (JSON mode, no --emit-verdict) → same steps.
- Direct/debug invocation of `.sh` hooks keeps working — all three `.sh` files become
  thin wrappers delegating to the `.mjs` modules (single source of truth; see §14).

## 5. Functional requirements

### FR-001 Module-step grammar in the runner

- A chain arg ending in `.mjs` (with optional `:N` suffix, same parser) is an in-proc step;
  `.sh` stays a child process. `.mjs` files live in `.claude/hooks/` so the omp bridge's
  `path.join(projectRoot, '.claude/hooks', name)` resolves unchanged.
- Runner `await import(pathToFileURL(scriptPath))`, then calls
  `await mod.runHook(ctx)` where:
  ```js
  ctx = { payload, payloadText, projectRoot, env, deadlineMs, signal } // env = child env the .sh would have seen
  // returns { code: number, stdout: string, stderr: string }
  ```
- Execution semantics identical to script children: same `results[]` entry shape
  (`scriptName` = basename incl. `.mjs`), same break conditions (code 2 / killed /
  fail-closed non-zero), same `--emit-verdict` replay (hookSpecificOutput detection,
  context-stdout concatenation, skippedFailClosed), same `:N` per-step budget via
  `Promise.race` against `Math.min(childBudgets[i], remainingMs)` + AbortSignal.
- Throw → `failureKind:'error'`; deadline → `failureKind:'timeout'`, `killed:true`.
  Result `code` on infra failure: `2` when the step is fail-closed else `1`.
- Runner scrubs `UKIT_HOOK_DEADLINE_MS` from env before importing a module step (module-level
  self-deadlines calling `process.exit` must never arm inside the runner); the deadline is
  passed explicitly via `ctx.deadlineMs`/`ctx.signal`.
- Module steps MUST NOT call `process.exit` or write fd 1/2 directly; they return
  stdout/stderr. Contract enforced by review + test, not sandboxed.

### FR-002 Fail-closed registry

- Runner `FAIL_CLOSED_SCRIPTS` gains `sensitive-data-guard.mjs`, `block-dangerous.mjs`
  in TASK-001 — TASK-001 is the sole writer of `hook-chain-runner.mjs`; TASK-005 only
  verifies the set when swapping args, never edits the runner. (Matches omp bridge which
  already lists `sensitive-data-guard.sh` fail-closed; the runner's static set is
  authoritative for .mjs steps.)
- Modules SHOULD `export const hookFailClosed = true` for self-documentation; runner's static
  set decides (an import that never finishes cannot declare anything).

### FR-003 Per-step telemetry parity

- `.sh` children write their own hook-latency row via `hook-telemetry.sh --finish` (a node
  child). `.mjs` steps cannot; the runner emits an equivalent row per module step through
  `recordHookTiming` (hook-telemetry.mjs): `hook` = basename `.mjs`, `elapsedMs`, `outcome`
  from the existing chain taxonomy, `event`/`tool`/`toolUseId` from payload. Row schema is
  the same `buildTimingRow` shape. Hook-name extension changes `.sh`→`.mjs` — deliberate,
  documented, honest attribution.

### FR-004 record-execution.mjs (P3)

- New `templates/.claude/hooks/record-execution.mjs` (+ `.claude/hooks/` mirror). Advisory,
  always `code:0`. `runHook` dynamically imports `ukit/runtime/execution-ledger.mjs` and
  calls `recordExecutionReceipt({projectRoot, payload, toolName: payload.tool_name,
  harness: env.UKIT_HARNESS || 'claude-code'})`.
- Message parity with the .sh: import/throw → stdout `{"systemMessage":"UKit record
  execution: runtime script failed — run: ukit install"}`; nothing on success.
- `execution-ledger.mjs` gains `export function setLedgerMessageEmitter(fn|null)`;
  `noteSweepFailure`'s `fsSync.writeSync(1, …)` routes through the emitter when set so
  sweep-failure systemMessages land in the step's returned stdout instead of the runner's
  verdict channel. Step sets it during its call, resets in `finally`.
- `record-execution.mjs` is dual-mode: `runHook(ctx)` for chains AND an `isDirectRun()`
  CLI mode replicating the `.sh` contract (`--record` flag + `INPUT_FILE`/env inputs).
- `record-execution.sh` becomes a thin wrapper (staging + env + `node record-execution.mjs`)
  — unified `.sh`-fallback strategy across all three hooks (see §14).

### FR-005 sensitive-data-guard.mjs (P4a)

- Port the `.sh` node heredoc + bash salvage glue into
  `templates/.claude/hooks/sensitive-data-guard.mjs` (+mirror), dual-mode:
  `export async function runHook(ctx)` for chains AND an `isDirectRun()` CLI mode so the
  `.sh` becomes a thin wrapper (`node "$HOOK_DIR/sensitive-data-guard.mjs"` with the same
  env contract: `INPUT_FILE PROJECT_ROOT SCRIPT_PATH UKIT_HOOK_DEADLINE_MS UKIT_SALVAGE_*`).
- Verdict parity byte-for-byte: detection → `code:2` + identical stderr BLOCKED lines +
  identical `systemMessage` JSON; crash/timeout → same fail-closed refusal; nothing-to-scan
  → pass. Salvage semantics preserved via FR-007 helper.
- `sensitive-data-guard.sh` kept as thin wrapper (staging + salvage env + delegate).

### FR-006 block-dangerous.mjs (P4b)

- Port `block-dangerous.sh` to `templates/.claude/hooks/block-dangerous.mjs` (+mirror),
  dual-mode (`runHook` + `isDirectRun()` CLI): extract `tool_input.command`,
  SAFE_TEXT_CMD quoted-span scrub, PIPE_TO_SHELL guard, the DANGEROUS_PATTERNS table
  (byte-identical semantics), salvage path (`UKIT_SALVAGED_COMMAND`), deny output bytes
  identical (stderr + exit 2 contract).
- `block-dangerous.sh` becomes a thin wrapper (staging + env + `node block-dangerous.mjs`)
  — unified `.sh`-fallback strategy across all three hooks (see §14).

### FR-007 hook-field-salvage.mjs (shared helper)

- New `templates/.claude/ukit/runtime/hook-field-salvage.mjs` (+mirror):
  `export function salvageField(text, dotPath) → { complete: boolean, value: string|null }`
  — ports `ukit_salvage_tool_field` semantics from `hook-input.sh`: recover a JSON string
  field from truncated payload text only when the field's string is provably complete.
- Created by TASK-002; consumed by TASK-002 and TASK-003.

### FR-008 Chain wiring (both hosts)

- `templates/.claude/settings.json` + installed `.claude/settings.json`: replace
  `sensitive-data-guard.sh:8` → `.mjs:8`, `block-dangerous.sh:8` → `.mjs:8`,
  `record-execution.sh:8` → `.mjs:8` (same :N, same positions). Installed file keeps its
  extra env vars; only hook args change.
- `templates/.omp/hooks/pre/ukit-bridge.js` + `.omp` mirror: HOOK_EVENT_MAP names swap
  `.sh`→`.mjs` for the three hooks; `FAIL_CLOSED_SCRIPTS` += `sensitive-data-guard.mjs`,
  `block-dangerous.mjs` (keep the .sh names too — fallback path); `ADVISORY_SCRIPTS` +=
  `record-execution.mjs`.

### FR-009 Budget/margin guard (P5 + P6 residual)

- New `tests/hooks/hookChainBudget.test.js`:
  a) every group: `outer timeout ≥ Σ(:N) + 10` (margin convention already true: all groups
     currently carry +10s) — template (rendered) AND installed settings.
  b) every chain arg carries `:N` > 0 — `SCRIPT_ARG_RE` extension to `.mjs` args lands in
     TASK-005 (single owner, same commit as the arg swap); this guard reuses it read-only.
  c) step count per group ≤ 8 (budget cap; current max is 6).
  d) settings↔bridge mirror: HOOK_EVENT_MAP lists equal settings.json chain args 1:1
     per event/matcher (tool_call↔PreToolUse, tool_result↔PostToolUse,
     before_agent_start↔UserPromptSubmit, session_start↔SessionStart).
  e) mutation cases prove the guard fails (dropped suffix, shrunk outer, 9th step).
- `docs/UKIT_INTERNALS.md` gains a "Hook budget" note: cap=8 steps/group, margin=+10s,
  hot-path advisory hooks MUST be added as `.mjs` module steps; env knobs `UKIT_HOOK_*_MS`
  only affect fallback budgets — all-declared settings chains keep inner=Σ:N≤outer−10s
  regardless of env (invariant preserved by construction; bridge path shares
  `hook-chain-budget.mjs` resolver per TASK-018).

## 6. Fullstack scope

N/A — internal hook runtime; no API/DB/UI. Mirrors: every `templates/` change is duplicated
byte-identical to the installed `.claude/` / `.omp/` trees (dogfood), except
`.claude/settings.json` which keeps its own env block.

## 7. Data model

Telemetry row (unchanged schema): `{v, ts, hook, elapsedMs, outcome, event, tool, toolUseId}`.
Ledger emitter: `setLedgerMessageEmitter((msg:string)=>void|null)` module-level singleton.

## 8. API contract

Pinned signatures (cross-task contract — do not drift):

```js
// .claude/hooks/<name>.mjs
export const hookFailClosed = true|false;      // advisory; runner static set authoritative
export async function runHook(ctx) -> { code, stdout, stderr }
// ctx = { payload:object, payloadText:string, projectRoot:string,
//         env:object, deadlineMs:number, signal:AbortSignal }

// .claude/ukit/runtime/hook-field-salvage.mjs
export function salvageField(text:string, dotPath:string) -> { complete:boolean, value:string|null }

// .claude/ukit/runtime/execution-ledger.mjs (addition)
export function setLedgerMessageEmitter(fn:((msg:string)=>void)|null) -> void
```

## 9. UI behavior

N/A — no UI. User-visible surface is unchanged hook verdict/systemMessage bytes.

## 10. Edge cases

- Module step import hangs/throws → runner maps to 'error'/'timeout'; fail-closed → code 2.
- stdin truncated + fail-closed `.mjs` in chain → runner's existing stdinTruncated deny must
  fire (FAIL_CLOSED set must match `.mjs` basenames — strip `:N` before lookup, existing code).
- `record-execution.mjs` on malformed payload → same silent pass as .sh (advisory).
- Ledger sweep failure inside module step → emitter routes to step stdout, never fd 1.
- Mixed `.sh`+`.mjs` chain: order preserved; an .mjs throw must not corrupt later verdicts.
- Installed vs template settings env divergence — wiring edits must not clobber env block.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| runner module steps | run/order/stdout replay, throw→error, timeout→killed, fail-closed skip, :N budget, telemetry row | `tests/hooks/hookChainModuleSteps.test.js` (new) |
| sensitive guard module | detection block parity, clean pass, crash fail-closed, salvage-complete, salvage-incomplete, direct CLI mode | `tests/hooks/sensitiveDataGuardModule.test.js` (new) + existing `sensitiveDataGuard.test.js` must stay green |
| block-dangerous module | each pattern blocks, safe-text scrub pass, pipe-to-shell blocks, empty/missing command pass, salvage path, stderr parity vs .sh | `tests/hooks/blockDangerousModule.test.js` (new) + existing `blockDangerous.test.js` green |
| record-exec module | receipt written, malformed payload pass, ledger import fail → systemMessage, emitter capture | `tests/hooks/recordExecutionModule.test.js` (new) |
| wiring | group args swapped, :N preserved, bridge mirror 1:1, end-to-end `--emit-verdict` parity, `.mjs:N` regex acceptance | `tests/hooks/chainWiringModuleSteps.test.js` (new) + `chainTimeoutSuffixes.test.js` regex updated by TASK-005 |
| budget + margin | outer≥Σ+10, cap≤8, :N>0 all args, bridge mirror, mutation failures | `tests/hooks/hookChainBudget.test.js` (new — TASK-006 sole writer) |

## 12. Acceptance criteria

- [ ] All new + existing hook tests green; `yarn test` full suite green at wave boundaries.
- [ ] Byte-identical verdicts: dangerous-payload corpus through old .sh vs new .mjs steps.
- [ ] Telemetry rows exist per module step (hook=`<name>.mjs`) in `.ukit/storage/cache/hook-latency/`.
- [ ] P3 decision recorded (§14); P5 cap + P6 margin enforced by test, documented in UKIT_INTERNALS.
- [ ] Version bumped + CHANGELOG + report archived to `docs/AI_HANDOFF/archive/cycle-40/`.

## 13. Migration / upgrade steps

Ships via `ukit update` (npm). Installed `.sh` hooks remain as thin wrappers delegating
to the `.mjs` modules; no user action.
Rollback: revert settings/bridge arg swap (wrappers still execute the same logic); to
restore the pre-port `.sh` implementations, git-revert the wrapper commits.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| P3: merge matcher groups vs accept vs dedupe? | **None of the two — in-proc `.mjs` step** | perf-findings refuted ×3 (mutually exclusive matchers → fires once). Merging loses granularity for zero gain; dedupe is a no-op. Module step removes the whole 3-spawn row (~60–110ms/call) with identical semantics. |
| Port block-dangerous too, or only the scanner? | **Port both** | The scanner is already a module — the reported ~89ms is block-dangerous's own 3-spawn row; porting only the scanner's caller (sensitive-data-guard) leaves the heaviest hook untouched. |
| P5 fix shape? | **Budget cap test + documented convention** | Proportionate: no second telemetry sink exists to merge into; a hard cap (8) + margin guard + ".mjs-first for hot-path advisory" rule prevents recurrence. |
| P6 residual fix shape? | **Guard test (outer ≥ Σ:N + 10s), not derive outer** | settings.json `timeout` is host-enforced and cannot be computed at runtime; a failing test is the enforcement point for "forgot to update outer". Env knobs can't violate it on all-declared chains (inner=Σ:N by construction). |
| Module step files location? | `.claude/hooks/*.mjs` | Bridge path-join unchanged; install already copies the dir; extension alone selects in-proc execution. |
| Telemetry hook name for module steps? | basename `.mjs` (not the old `.sh` name) | Honest attribution; documented change. |
| `.sh` fallback strategy? | **Thin wrapper for all three** — `.mjs` is the single source of truth; `.sh` = staging + env + `node <name>.mjs` | A full duplicate `.sh` copy (initially specced for block-dangerous) guarantees deny-path drift between two implementations of the same fail-closed gate. Wrapper preserves direct/debug invocation + a git-revert rollback path while keeping one verdict implementation. |

## 15. Review checklist

- [x] Mọi FR testable.
- [x] Fullstack N/A có lý do (internal runtime; mirrors declared).
- [x] Dependencies: T001 contract → T002/T003/T004 modules → T005 wiring → T006 guard → T007 finalize.
- [x] Phase-0 sweep: no unfinished prior-cycle work (INDEX empty, C39 archived).
