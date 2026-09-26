# PLAN — Next cycles at full capacity (2026-09-27)

Owner directive: run several cycles at full capacity; helper agents welcome.
Goal: move every shipped machinery from "exists" → "proven" → "on by default"
only where evidence justifies it. No flag flipped without data.

## Cycle A — Agent VM live-path driver (IN FLIGHT)

Blueprint: `docs/plans/AGENT_VM_DRIVER_PLAN.md`. Slices D-01..D-05.
Result: `ukit vm` CLI + shadow runner + evidence journal + self-improve
hook-in. `decisionRuntime.vm` at `shadow` starts producing real runs per
session; `promote(config,{key:'vm',runs})` becomes evaluatable.

Exit: `ukit vm shadow-run <plan>` runs end-to-end, evidence file grows per
session, `ukit vm evidence vm` prints a promotable verdict or a specific
blocking reason.

## Cycle B — Shadow evidence → promotion decision

Input: accumulated `evidence/vm.jsonl` runs (target ≥9 per
`PROMOTION_CRITERIA.default.minSampledRuns`).

- B-01 Aggregate runs into `promote()` evidence: qualityDelta (transitions
  match deterministic expectation), wallP95Ratio, costRatio (unic-decision
  call count vs deterministic baseline = 0 — record honestly; near-zero-cost
  model per owner, but record real calls).
- B-02 If verdict promotes `vm` → canary: flip dev config
  `decisionRuntime.vm.stage='canary'`, run a second evidence window at
  canary (canary semantics: VM drives a small sampled subset of real
  classify decisions — bounded to `runtime.node_*` keys only).
- B-03 `default` promotion is a separate owner decision after canary
  evidence; rollback path is `stage:'off'` (instant, already tested).

## Cycle C — Long-task resilience (C12 proposal revival)

`docs/AI_HANDOFF/archive/PROPOSAL-C12-long-task-resilience.md` — a 40-min
executor turn still holds all state in-memory. Now that vmEngine +
eventStore + supervisor exist (checkpointed journal, resumable), C12's
"decompose long tasks into resumable units" maps directly onto the VM:

- C-01 Long-run checkpointing: an executor task over N minutes decomposes
  into a plan; progress lives in `.ukit/storage/agent-runtime/` journal —
  a crashed turn resumes from last green node instead of restarting.
- C-02 Silent-hang detection wired to supervisor liveness (existing
  `liveness.js`) with `runtime.stall_action.v1` decision key.
- C-03 Evidence gate: only workflows that demonstrably exceed a turn
  budget get the VM treatment — pick from telemetry after cycle A/B.

## Cycle D — Parallel lanes (delegable to helper agents)

- D-L1 Self-improve tuning audit: weekly review of `tuned.json` overrides —
  ensure auto-apply never drifts a risky key (review `learning.tuning`
  allowlist bounds).
- D-L2 Benchmark v2: redesign PT-06 fixtures with under-specified prompts
  so arm A vs B vs C measures *guidance* not prompt compliance (finding
  from this cycle's pilot).
- D-L3 V-02 live E2E: run owned-runner inside real Claude Code + Codex
  sessions; flip adapters `supported` only on evidence.
- D-L4 Docs/inventory sweep: PROJECT_DESCRIPTION drift vs 3.3.1 reality
  (self-improve, vm command, all-stage-on defaults).

## Rules across all cycles

- `unic-decision` is the only model in bounded decisions; deterministic
  fallback authoritative on failure.
- Nothing user-facing changes without a flag + tests + review.
- Ship chain per release policy: git → tag → GitHub Release → npm publish.
