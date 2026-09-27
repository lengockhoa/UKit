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

All engines route through a single `route-task.mjs` / shared resolver —
`routeParity.mechanism: shared-resolver` in the manifest. **Invocation differs
per host**, so parity of the mechanism is never parity of invocation:

- **claude-code** installs it at `.claude/ukit/index/route-task.mjs`
  (manifest item `ukit-index-route-task-script`); hooks invoke it
  automatically.
- **codex** symlinks `.codex/ukit → .claude/ukit` (manifest item
  `multi-codex-ukit-link`), so the same file serves both engines — but Codex
  has no hook surface. The route is instruction-mediated: `.codex/README.md`
  directs the model to run `route-task.mjs` itself. Codex route parity is
  therefore **advisory**, not automatic.
- **omp**'s bridge (`template_project/.omp/hooks/pre/ukit-bridge.js`) imports
  `../../../.claude/ukit/runtime/execution-ledger.mjs` and instructs the same
  helper.

### Codex advisory-fallback contract

On Codex every playbook-covered ask resolves to either a measured live path or
the advisory fallback — UKit never claims enforcement it lacks:

- a routed `playbookId` resolves to the playbook file `~/.ukit/playbooks/<id>.md`;
- outcome records carry `enforcement: advisory` (emitted by TASK-005 emitters);
- the ceiling is **SHADOW/advisory** — no CX cell or surface may claim
  `PROVEN LIVE`.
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

#### decision-plane-preflight

Stage-gated decision-plane shadow/preflight at route finalize; receipts persist to
`decisions.tsv` (state a gate reads). Codex has no hook surface, so the shadow runs
only when `route-task.mjs` is invoked manually — receipts are advisory there.

| Mechanism | Host | Support | Evidence / degradation |
|---|---|---|---|
| decision-plane-preflight | claude-code | enforced | tests/decision/shadow.test.js |
| decision-plane-preflight | codex | degraded | no hook surface; route-task shadow/preflight runs only when invoked manually, receipts advisory |
| decision-plane-preflight | omp | enforced | tests/index/unicDecision.test.js |

#### resumable-run-state

Compact-resumable run record (C10): `route-task.mjs` persists it at finalize and
`reinject-context.mjs` re-injects phase/nextAction on compaction resume. Codex has
no session-start/stop hooks, so the record is advisory context, never auto-reinjected.

| Mechanism | Host | Support | Evidence / degradation |
|---|---|---|---|
| resumable-run-state | claude-code | enforced | tests/hooks/resumableRunWiring.test.js |
| resumable-run-state | codex | degraded | no session-start/stop hooks; resume record is advisory context, never auto-reinjected |
| resumable-run-state | omp | enforced | tests/hooks/reinjectContextHook.test.js |

#### learning-overlays

Delta overlays (C11) apply only approved deltas over a base contract/workflow
version; the approval gate is persisted state in the shared runtime. Codex consumes
the rendered policy without a hook gate, so the row is degraded there.

| Mechanism | Host | Support | Evidence / degradation |
|---|---|---|---|
| learning-overlays | claude-code | enforced | tests/core/deltaOverlays.test.js |
| learning-overlays | codex | degraded | overlay approval gate lives in shared runtime; codex consumes rendered policy without a hook gate |
| learning-overlays | omp | enforced | tests/core/deltaOverlays.test.js |

### advisory

Stdout/prompt text the model is asked to respect (routes, suppress, budgets).

| Host | Support | Evidence / degradation |
|---|---|---|
| claude-code | advisory | — |
| codex | advisory | — |

| omp | advisory | — |

#### experiment-flags

Deliberation/dynamic-workflow experiments behind `experiments.*` flags
(disabled-by-default). Output is advisory scorecard text on every host; no host
blocks on it.

| Mechanism | Host | Support | Evidence / degradation |
|---|---|---|---|
| experiment-flags | claude-code | advisory | — |
| experiment-flags | codex | advisory | — |
| experiment-flags | omp | advisory | — |

## Legend

- **enforced** — the host can hard-block or a gate reads persisted state; the manifest
  cell names the evidence test file.
- **degraded** — the mechanism exists only as advisory text on this host; the manifest
  cell carries a `note` explaining the gap.
- **advisory** — stdout/prompt text the model is asked to respect; no enforcement
  expected on any host.

## Promotion evidence

Each C52 mechanism row in the manifest carries a `promotionEvidence` block
`{stage, evaluatedAt, verdict, evidenceRef}` (FR-020). `verdict` ∈
`not-evaluated | net-gain | neutral | negative`; while `not-evaluated`,
`evaluatedAt` and `evidenceRef` stay `null`. All four C52 mechanisms ship at
`stage: off`, `verdict: not-evaluated` — promotion requires a `net-gain`
scorecard plus maintainer review (FR-023).
