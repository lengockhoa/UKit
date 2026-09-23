# Engine Conformance

Provenance: hand-authored mirror of `manifests/engineConformance.yaml` (M05.2 rescope,
V3_RESHAPE §5). Consistency enforced by `tests/consistency/engineConformance.test.js` —
edit both files together.

## The rescope gate

The M05.2 gate is rescoped to: **same logical route on all 3 engines; same completion
semantics where the host supports blocking; documented degradation elsewhere.** It is
not a claim that every engine can enforce every behavior — Codex has no hook surface,
so its cells are `degraded` with a note instead of pretending parity.

## Route-parity mechanism

All engines route through a single `route-task.mjs`:

- **claude-code** installs it at `.claude/ukit/index/route-task.mjs`
  (manifest item `ukit-index-route-task-script`).
- **codex** symlinks `.codex/ukit → .claude/ukit` (manifest item
  `multi-codex-ukit-link`), so the same file serves both engines.
- **omp**'s bridge (`template_project/.omp/hooks/pre/ukit-bridge.js`) imports
  `../../../.claude/ukit/runtime/execution-ledger.mjs` and instructs the same helper.

## Classes

### host-enforced

Hook can hard-block (PreToolUse deny, Stop gate, hook deadlines).

| Host | Support | Evidence / degradation |
|---|---|---|
| claude-code | enforced | tests/hooks/blockDangerous.test.js |
| codex | degraded | no PreToolUse hook surface; deny rules are advisory text in AGENTS.md/settings |
| omp | enforced | tests/hooks/ompHookBridge.test.js |

### state-checked

Persisted state a gate reads (completionEvidence, ledger counters, riskEscalation).

| Host | Support | Evidence / degradation |
|---|---|---|
| claude-code | enforced | tests/hooks/executionLedgerRiskGate.test.js |
| codex | degraded | no Stop hook; completionEvidence is advisory in .codex/README.md |
| omp | enforced | tests/hooks/ompHookBridge.test.js |

### advisory

Stdout/prompt text the model is asked to respect (routes, suppress, budgets).

| Host | Support | Evidence / degradation |
|---|---|---|
| claude-code | advisory | — |
| codex | advisory | — |
| omp | advisory | — |

## Legend

- **enforced** — the host can hard-block or a gate reads persisted state; the manifest
  cell names the evidence test file.
- **degraded** — the mechanism exists only as advisory text on this host; the manifest
  cell carries a `note` explaining the gap.
- **advisory** — stdout/prompt text the model is asked to respect; no enforcement
  expected on any host.
