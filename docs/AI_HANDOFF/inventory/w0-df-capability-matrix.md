# Host Data-Foundation Capability Matrix (C70 W0 G0 / G0-FR02)

Provenance: hand-authored mirror of `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml` — edit both files together.
Consistency enforced by `tests/consistency/w0Inventory.test.js` (TASK-002).
Baseline: `4e5dcdef` (main). Cells verbatim from the yaml — `unknown` is never rendered as `0` or as support.

**Scope note.** This matrix covers the **data-foundation axis** — what each
host exposes for measurement evidence: model/token usage events, tool/span
events, prompt-cache signal, completion events, hook surface, and filesystem
guarantees. It is a different axis from `operation-capability-matrix.md`
(process handles/cancel/resume) and `docs/HOST_CAPABILITY_MATRIX.md` (UKit
feature surface). A host can ship hooks (feature) while exposing no usage
telemetry (DF capability).

| Capability | Claude Code | Codex | omp |
|---|---|---|---|
| model-token-usage-events | unknown | unknown | unknown |
| tool-span-events | observed | unsupported | tested |
| prompt-cache-signal | unknown | unknown | unknown |
| completion-event | observed | unsupported | tested |
| hook-surface | observed | unsupported | observed |
| filesystem-guarantees | observed | observed | tested |

## Legend

- **tested** — live-probed on this host during C70. Only omp cells can be `tested`: it is the host this executor runs on.
- **observed** — installed settings/hook files or repo docs evidence the surface; not live-probed. claude-code and codex are capped here.
- **unsupported** — repo evidence states the host lacks the surface (honest negative; a valid terminal state).
- **unknown** — no evidence found. Reported verbatim; never rendered as `0`, `N/A`, or support.

## Evidence log

| Ref | Kind | Detail |
|---|---|---|
| file-claude-settings | file | `template_project/.claude/settings.json` — hook event map + per-hook timeouts |
| file-claude-completion-gate | file | `template_project/.claude/hooks/completion-gate.sh` — Stop consumer → execution-ledger |
| file-hook-telemetry | file | `template_project/.claude/ukit/runtime/hook-telemetry.mjs:39` — TELEMETRY_VERSION + per-hook span records |
| file-omp-bridge | file | `template_project/.omp/hooks/pre/ukit-bridge.js` — omp → .claude hook bridge |
| file-fileops | file | `src/core/fileOps.js` + `template_project/.claude/ukit/runtime/async-lock.mjs` — tmp+rename + file-lock discipline |
| file-token-index | file | `src/core/token/index.js:24` — `estimateTokenCount`, the only in-repo token counter (ESTIMATED source) |
| doc-engine-conformance | doc | `docs/ENGINE_CONFORMANCE.md` — codex "no hook surface" / "no Stop hook" rows |
| probe-omp-tool-events | probe | 2026-09-25, this host: tool invocations observed as live turn events; journal semantics vs `agentRuntime/supervisor.js:173` |
| probe-omp-completion | probe | 2026-09-25: completion/cancel notices injected without polling (C56 probe lineage, same delivery path) |
| probe-omp-fs | probe | 2026-09-25: durable worktree-local writes + proc:// / agent:// persisted state on APFS; network FS not tested |

## Explicit unknowns

- `model-token-usage-events` — `unknown` on **all three engines**. No repo
  evidence of provider-reported usage on any host; the only counter is the
  local `estimateTokenCount` (ESTIMATED token source per
  `benchmark/w0-metric-definitions.md` `tokens_to_success` vocabulary).
- `prompt-cache-signal` — `unknown` on all three engines. UKit's prompt cache
  is a UKit-side artifact, not host cache telemetry.
- `filesystem-guarantees` — `tested`/`observed` for **local FS only**;
  network-FS durability is an explicit unknown (SPEC §7).
- codex `tool-span-events`, `completion-event`, `hook-surface` are
  `unsupported` — grounded in ENGINE_CONFORMANCE "no hook surface" rows: a
  documented negative, not an absence of looking.

## Notes for the G0 verdict

- omp is the only engine with `tested` DF cells (tool-span, completion,
  filesystem-local). It still has two `unknown` rows — omp is not
  automatically "full coverage."
- claude-code exposes the richest *non-omp* DF channel (hook surface →
  ledger/telemetry files) but has zero `tested` cells — no live probe was run.
- codex's DF evidence path is files-only (diagnostics readers + sync helper
  exec); three `unsupported` cells are honest negatives.
