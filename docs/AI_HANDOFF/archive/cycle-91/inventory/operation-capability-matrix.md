# Host Operation-Capability Matrix (C56 G0 / FR-003)

Provenance: hand-authored mirror of `docs/AI_HANDOFF/inventory/operation-capabilities.yaml`.
Consistency enforced by `tests/consistency/operationCapabilityMatrix.test.js` — edit both files together.

**Scope note.** This matrix covers the **operation-runtime axis** — what each host
exposes for owned-process handles, completion events, cancellation, resume, and
session state across compaction. It is a different axis from
`docs/HOST_CAPABILITY_MATRIX.md` / `manifests/hostCapabilities.yaml`, which covers
**UKit feature surface** (skills, hooks, subagents, settings). A host can ship a
feature (e.g. hooks) while still lacking an operation capability (e.g. a pollable
handle for a spawned process).

| Capability | Claude Code | Codex | omp |
|---|---|---|---|
| spawn-owned-process | observed | observed | tested |
| operation-handle | unknown | unknown | tested |
| completion-event | observed | unsupported | tested |
| cancel-operation | observed | unknown | tested |
| resume-continuation | observed | observed | observed |
| session-state-across-compact | observed | observed | observed |

## Legend

- **tested** — live-probed on this host during C56. Only omp cells can be `tested`:
  it is the host this executor runs on. Probe commands/results are recorded in the
  manifest `evidence:` map.
- **observed** — installed settings/hook files or repo docs evidence the surface;
  not live-probed. claude-code and codex are capped at `observed` — never simulated.
- **unsupported** — repo evidence states the host lacks the surface (honest
  negative; a valid terminal state per SPEC §14).
- **unknown** — no evidence found. `unknown` is never rendered as support anywhere
  in this document.

## Evidence log

| Ref | Kind | Detail |
|---|---|---|
| file-claude-settings | file | `template_project/.claude/settings.json` — hook event map (PreToolUse/PostToolUse/Stop/PreCompact/SessionStart/SessionEnd), per-hook `timeout` fields, `autoCompactEnabled`, `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` |
| file-claude-completion-gate | file | `template_project/.claude/hooks/completion-gate.sh` — Stop-event consumer |
| file-claude-handoff-resume | file | `template_project/.claude/hooks/handoff-resume.sh` — SessionStart resume injector |
| file-resumable-run-test | file | `tests/hooks/resumableRunWiring.test.js` — resumable-run wiring coverage |
| file-reinject-test | file | `tests/hooks/reinjectContextHook.test.js` — compact reinjection coverage |
| file-codex-settings | file | `template_project/.codex/settings.json` — helper commands (sync exec), `smallTaskModel.codexContext` soft-handoff compact config |
| file-codex-readme | doc | `template_project/.codex/README.md` — codex runtime contract, compact handoff notes |
| file-omp-config | file | `template_project/.omp/config.yml` — `compaction.thresholdTokens` auto-compact |
| file-omp-rules | file | `template_project/.omp/RULES.md` — sticky rules re-attached near every turn |
| doc-engine-conformance | doc | `docs/ENGINE_CONFORMANCE.md` — codex "no hook surface" / "no Stop hook" / resumable-run-state degraded rows |
| probe-omp-spawn | probe | 2026-09-24, this host: `bash` `async: true` ran `sleep 60` → `Backgrounded as job bg_20` |
| probe-omp-handle | probe | 2026-09-24: `read proc://bg_20` → `bg_20 [bash] — running — sleep 60` |
| probe-omp-cancel | probe | 2026-09-24: `write proc://bg_20/kill` → `Cancelled background job bg_20` + injected `## Completed (1) — cancelled` notice |
| probe-omp-history | probe | 2026-09-24: `read history://` → registry of 22 agents (running/idle/parked); parked subs resume via `agent://<id>` messages |

## Explicit unknowns

- `claude-code.operation-handle` — no repo evidence of a host-side handle an agent
  can poll for a spawned operation.
- `codex.operation-handle` — same gap; no handle surface evidenced.
- `codex.cancel-operation` — no evidence of programmatic cancel of an in-flight
  operation.
- `omp.resume-continuation` is `observed`, not `tested`: the registry/probe shows
  parked agents and `proc://` persist mode, but a full respawn-and-continue probe
  was not run (it would consume a live sub-agent for a docs task).
- `omp.session-state-across-compact` is `observed`, not `tested`: compaction cannot
  be forced from inside a turn; evidence is config + contract docs.

## Notes for G0 verdict (TASK-005)

- omp is the only host with `tested` handle+event+cancel coverage; its
  `resume-continuation` is `observed`. FR-007's `supported_path_found` bar
  (handle+event+resume at `tested`/`observed` for ≥1 host) is met by omp only.
- codex `completion-event: unsupported` is grounded in ENGINE_CONFORMANCE's
  "no hook surface" rows — a documented negative, not an absence of looking.
