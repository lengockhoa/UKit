# Code Mode: architecture inventory (Section 01, requirements 001-020)

Inventory of what UKit already had before Code Mode, taken from source in the `v5/cap23-code-mode` worktree. Every row cites
`path:line` (repo-root relative, re-verified against the worktree when written; `tests/codemode/docs-evidence.test.js` checks that
each cited path exists and that the line number is inside the file). Rows describe what exists, not what works live.
`T` below means `template_project/.claude/ukit` (the runtime that ships to user projects, mirrored at `.claude/ukit` and `.codex/ukit`).

Tags: **source** = read in source only; **tested** = a repo test covers it; nothing here is a live-host claim
(see `COMPATIBILITY.md` for verified/simulated/unverified).

## 001 Runtime architecture

| Layer | Evidence |
|---|---|
| Install/update pipeline (writes templates, merges config) | `src/core/runInstallPipeline.js`, `src/core/update.js`, `src/core/runtimeConfigMerge.js:19` |
| Hooks (Claude Code events, node scripts) | `template_project/.claude/settings.json:62` (PreToolUse), `template_project/.claude/hooks/owner-stop-gate.mjs` |
| Shared runtime (ledger, STOP, telemetry, memory, mission) | `template_project/.claude/ukit/runtime/execution-ledger.mjs:374`, `template_project/.claude/ukit/runtime/stop-coordinator.mjs:2760`, `template_project/.claude/ukit/runtime/mission/plan.mjs:222` |
| Index and verification (UVE) | `template_project/.claude/ukit/index/uve-slots.mjs:207`, `template_project/.claude/ukit/index/lib/native.mjs:115` |
| Rust native binary | `native/crates/ukit-native/src/main.rs:1`, `native/crates/ukit-core/src/lib.rs` |
| Code Mode (this capability) | `template_project/.claude/ukit/codemode/run.mjs:72`, `template_project/.claude/ukit/codemode/server.mjs:1` |

## 002 Supported coding-agent integrations

Three engines: Claude Code, Codex, omp (Oh My Pi). Templates: `template_project/.claude/`, `template_project/.codex/settings.json`,
`template_project/.omp/config.yml`. Owner rule: every change must work on all three (`PROJECT_IMPORTANT.md` section 3).
The gateway (9Router or the UNIC gateway) is not an engine; see `GATEWAY.md`.

## 003 Claude Code integration points

- Hooks registered in `template_project/.claude/settings.json:62` (PreToolUse, matcher `.*` at line 64, so MCP tools `mcp__*` pass the same chain).
- Hook scripts: `template_project/.claude/hooks/protect-files.mjs:451`, `template_project/.claude/hooks/sensitive-data-guard.mjs:2104`, `template_project/.claude/hooks/block-dangerous.mjs:1379`, `template_project/.claude/hooks/owner-stop-gate.mjs:4`.
- Gateway env defaults: `src/core/gatewayResilienceEnv.js:34`.
- Agents/commands/skills under `template_project/.claude/{agents,commands,skills}`.

## 004 omp integration points

- `template_project/.omp/config.yml:1` (model roles smol/default/slow/vision), `template_project/.omp/hooks`, `template_project/.omp/agents`.
- Guards: `template_project/.claude/ukit/runtime/omp-bash-call-guard.mjs:26`, `template_project/.claude/ukit/runtime/omp-task-dispatch-guard.mjs`.
- Config merge: `src/core/ompConfigMerge.js:13`, `src/core/ompProjectConfig.js:30`.
- omp reads skills through its `claude` provider and the project `.mcp.json` (upstream fact, `COMPATIBILITY.md`).

## 005 Codex integration points

- `template_project/.codex/settings.json:1` (profile `ukit-codex-safe-auto`, index cache), `.codex/ukit` linked to `.claude/ukit`.
- `src/core/codexPlugin.js:15` (Claude invocation helper), `src/core/codexAdvisor.js:44`, `src/core/codexWindowConfig.js`.
- Codex has no hooks: guards run through explicit commands (`CLAUDE.md` "Codex has no hooks"), so nested Code Mode calls rely on the broker's own checks.

## 006 MCP integration mechanisms

- Before Code Mode UKit shipped **no MCP server**: MCP appears only as detection `template_project/.claude/ukit/security/discover.mjs:21` (library regex) and `:137` (`.mcp.json` files), a remark that third-party MCP tools are invisible to the file guard `template_project/.claude/hooks/protect-files.mjs:18`, the STOP gate covering MCP calls `template_project/.claude/hooks/owner-stop-gate.mjs:4`, and a removed legacy setup script `src/core/migrateLegacy.js:104`.
- Code Mode adds the only server, `template_project/.claude/ukit/codemode/server.mjs:1`, and registers it in `src/core/codeModeRegistration.js:9` (`.mcp.json` for Claude Code/omp, `.codex/config.toml` for Codex).

## 007 Rust-native components

- Crates: `native/crates/ukit-core` (ops: `grep.rs`, `impact.rs`, `schedule.rs`, `process.rs`, ...), `native/crates/ukit-native/src/main.rs:1` (NDJSON v1/v2 transport with cancel line), `native/crates/ukit-codemode/src/lib.rs` (QuickJS, added by Code Mode, routed from `main.rs:7`).
- Build/prebuild: `.github/workflows/native-prebuilds.yml`, `.github/workflows/native-rust-ci.yml`; JS loader `template_project/.claude/ukit/index/lib/native.mjs:115` (`resolveNativeBackend`, checksum/protocol check) and `:546` (`openNativeSession`, two-way frames). JS fallback exists for every op.
- Rust dependency added for Code Mode: `rquickjs 0.15.0` (`native/Cargo.lock:155`).

## 008 JavaScript execution environments

| Environment | Evidence | Sandbox? |
|---|---|---|
| Node processes (hooks, CLI, runtime) | `template_project/.claude/ukit/runtime/hook-process.mjs`, `src/cli/index.js` | no |
| Plan VM (IR interpreter, not a JS engine) | `src/core/agentRuntime/vmEngine.js:115`, side-effect classes `src/core/agentRuntime/contract.js:50` | interprets a fixed IR only |
| `node:vm` / `isolated-vm` / WASM | no `node:vm`, `isolated-vm` or WASM use found in `src/` or `template_project/.claude` (a search for `node:vm`/`new Function(` hits only the dev scripts `scripts/dev/benchmark-verification-currency.mjs:13` and `scripts/bench/uve-semantic-live.mjs:22`, which are not shipped runtime) | n/a |
| QuickJS (Code Mode) | `native/crates/ukit-codemode/src/lib.rs:437` (heap), `:438` (stack), `:447` (interrupt) | yes, own OS process |

## 009 Subprocess management utilities

`src/core/npmCommand.js`, `src/core/agentRuntime/supervisor.js:122` (`createSupervisor`), `template_project/.claude/ukit/runtime/hook-process.mjs`, `template_project/.claude/ukit/runtime/mission/hostproc.mjs:16` (process identity/liveness, `/proc`), `template_project/.claude/ukit/index/lib/native.mjs:546` (detached child, kill), `template_project/.claude/ukit/index/uve-worker-hygiene.mjs`. Code Mode reuses `hostproc` for identity (`template_project/.claude/ukit/codemode/scheduler.mjs:11`) and adds its own child registry and orphan sweep (`scheduler.mjs:148`, `:186`).

## 010 Background task supervisors

`template_project/.claude/ukit/runtime/task-watchdog.mjs:19`, `template_project/.claude/ukit/runtime/shell-watch.mjs:43`, `src/core/agentRuntime/supervisor.js:122`, `template_project/.claude/ukit/runtime/worktree-allocation.mjs:13`, `template_project/.claude/ukit/runtime/rescue/rollover.mjs:103` (executeRollover). None run for Code Mode; the MCP server is a host-owned stdio child whose lifetime the host controls (EOF aborts runs, `server.mjs`).

## 011 Tool invocation abstractions

- Agent-runtime tool profiles: `src/core/agentRuntime/adapters.js:63` (`generic`, `vitest`); plan side-effect classes `src/core/agentRuntime/contract.js:50`.
- Hook chain: `template_project/.claude/ukit/runtime/hook-chain-runner.mjs` (PreToolUse command at `settings.json:68`).
- Code Mode tools: `template_project/.claude/ukit/codemode/tools.mjs:358` (`createToolSet`), broker `template_project/.claude/ukit/codemode/broker.mjs:131` (`createBroker`).

## 012 Tool result serialization paths

`template_project/.claude/ukit/runtime/bash-result-bound.mjs:11` (8000-char bound), `template_project/.claude/ukit/runtime/output-compression.mjs`, `template_project/.claude/ukit/runtime/hook-payload-store.mjs:58` (payload references), NDJSON frames in `native/crates/ukit-native/src/main.rs:1`, Code Mode result cap 32 KiB (`README.md`, `server.mjs`).

## 013 Execution history storage

Execution ledger `template_project/.claude/ukit/runtime/execution-ledger.mjs:322` (`readRouteState`), mission JSONL store `template_project/.claude/ukit/runtime/mission/store.mjs:179` (`appendJsonlSync`) with torn-tail repair `:314`, observability segments `src/core/observability/segments/retention.js`, event store `src/core/agentRuntime/eventStore.js:44`, usage capture `template_project/.claude/ukit/runtime/usage-capture.mjs:55`. Code Mode: `journal.mjs:106` (bounded per-session JSONL) and `telemetry.mjs:51`.

## 014 Resource monitoring

`template_project/.claude/ukit/index/uve-slots.mjs:106` (`readMemory`), `:124` (`memoryAdmits`), `:137` (`recordRss`), `:29` (`maxSlots`); `template_project/.claude/ukit/index/uve-resources.mjs:22`; `template_project/.claude/ukit/runtime/context-capacity.mjs:108`. Code Mode adds `scheduler.mjs:24` (`adaptiveLimit`: cpus and free memory).

## 015 Model routing abstractions

Tier aliases `src/core/runtimeConfig.js:561` (lite/code/smart, omp roles), `src/index/tierSelection.js:4` (re-export of `template_project/.claude/ukit/index/tier-selection.mjs`), `template_project/.omp/config.yml:1`, observed model record `template_project/.claude/ukit/runtime/dispatch-record.mjs:37` (`buildObservedRecord`, `UNKNOWN` when unobserved). Code Mode keeps its own identity registry keyed by integration/provider/model (`registry.mjs:25`), never guessing a model.

## 016 Authorization enforcement points

| Point | Evidence |
|---|---|
| File guard (pure function) | `template_project/.claude/hooks/protect-files.mjs:451` (`evaluateFileGuard`) |
| Sensitive data guard (in-process, fail-closed) | `template_project/.claude/hooks/sensitive-data-guard.mjs:2104` |
| Dangerous command guard | `template_project/.claude/hooks/block-dangerous.mjs:1379` |
| Owner STOP gate (all tools incl. MCP) | `template_project/.claude/hooks/owner-stop-gate.mjs:4` |
| Permission policy/doctor | `src/core/permissionPolicy.js`, `src/core/permissionDoctor.js` |
| Code Mode broker (per nested op) | `template_project/.claude/ukit/codemode/broker.mjs:98` (`loadPermissionRules`), `:131` |

Host hooks do not see subprocess or nested MCP reads, which is why the broker re-applies these checks (`protect-files.mjs:18`).

## 017 STOP propagation

`template_project/.claude/ukit/runtime/execution-ledger.mjs:374` (`ownerStopGovernsStart`), `template_project/.claude/ukit/runtime/stop-coordinator.mjs:2760` (`ownerStopState`), `template_project/.claude/ukit/runtime/owner-stop-cancel.mjs`, gate `template_project/.claude/hooks/owner-stop-gate.mjs:4`. Code Mode: broker checks before each nested dispatch; MCP `notifications/cancelled` aborts the run (`README.md`).

## 018 Execution recovery mechanisms

Intent/receipt `template_project/.claude/ukit/runtime/mission/plan.mjs:222` (`intendMutation`) and `:256` (`confirmMutation`); torn-tail repair `template_project/.claude/ukit/runtime/mission/store.mjs:314`; owned-operation reconcile `src/core/agentRuntime/recovery.js:107`; resumable runs `template_project/.claude/ukit/runtime/resumable-run.mjs:35`; rollover `template_project/.claude/ukit/runtime/rescue/rollover.mjs:103`. Code Mode: `journal.mjs:154` (`reconcileSession`), `scheduler.mjs:186` (orphan sweep).

## 019 Reusable components (before adding dependencies)

| Need | Reused | Not reused (reason) |
|---|---|---|
| Native transport and prebuilds | `ukit-native` op routing, `native.mjs:115/546`, 8-target prebuild workflow | none needed |
| Process identity | `hostproc.mjs:16` | |
| Bounded JSONL | pattern of `mission/store.mjs:179` | journal is per-session with own states |
| Redaction | `template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs:147` (`redactText`) | |
| Config validate/merge | `src/core/runtimeConfig.js:384`, `src/core/runtimeConfigMerge.js:19` | |
| JS sandbox | none existed | new dependency `rquickjs` (MIT), see `RESEARCH.md` |

## 020 Evidence-backed inventory

This file is the deliverable for item 020 (requirement text: `docs/design/code-mode/requirements.txt:22`); items 001-019 above each carry `path:line` evidence. Known limits: line numbers move with edits (the
docs-evidence test catches missing files and out-of-range lines, not drift inside a file); "source" tags are not runtime proof.

## Adjacent requirements answered here

- **621 UVE architecture**: verification engine under `template_project/.claude/ukit/index/uve-*.mjs` (slots `uve-slots.mjs:207`, resources `uve-resources.mjs:22`, worker protocol `uve-worker-protocol.mjs`, candidates `uve-candidate.mjs`); design docs `docs/design/UVE-ACCELERATION.md`, `docs/design/UVE-INVARIANTS.md`, `docs/design/UVE-THREAT-MODEL.md`.
- **629 UVE scheduling reuse**: decision = do **not** reuse `uve-slots.mjs` directly. It is keyed to UVE kinds (`cpu/mem/io/external-wait`, `uve-slots.mjs:18`), priorities and a 2048 MB default memory estimate (`:19`) that do not fit a sub-second, 2 MB-RSS run; `scheduler.mjs:97` is a small cross-process slot scheduler that copies the same pattern (exclusive-write slot files, stale owner reclaim via process identity) and reuses `hostproc`. Revisit if the two need one admission policy (status: documented decision, not a shared implementation).
- **630 UVE native test primitives**: the native crate uses the existing `ukit-native` binary and `native-rust-ci.yml`; UVE test primitives are JS-side (`uve-worker-hygiene.mjs`) and are not reused by `native/crates/ukit-codemode` tests (status: not reused, reason recorded).
- **641 Capability 22**: there is no Capability 22 document in `docs/design`; the release trace ledger row is `docs/release/v5-trace/G22.json` (goal 22, prompt completion, see `docs/WORKLOG.md:54`). No behaviour of it is relied on by Code Mode. Status: inspected by reference only; a deeper read is not needed for Code Mode scope.
- **642 UKit 3.9.2 behaviour**: 3.9.2 was the uiux fix release (`docs/WORKLOG.md:85`, `docs/release/v4-acceptance-matrix.md:3`); no 3.9.2 runtime behaviour constrains Code Mode. Status: checked by reference; no impact found.
