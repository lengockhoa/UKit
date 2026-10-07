# W1 Field Taxonomy → W0 Capability-Cell Map (G1-FR05)

Maps the frozen W1 semantic surface — every `REQUIRED_ENVELOPE_FIELDS`
entry, every `SEMANTIC_REGISTRY` producer, and the shared payload fields
they emit — onto `inventory/w0-df-capabilities.yaml` capability cells.

**Cell vocabulary is the yaml's own vocabulary, verbatim:** `tested`,
`observed`, `unsupported`, `unknown`. `unknown` and `unsupported` cells are
carried as-is — never rendered as `0`, `N/A`, empty, or upgraded to
`observed`/`tested` without a recorded probe (SPEC §7).

Consistency enforced by `tests/consistency/w1Taxonomy.test.js`.

## Producer → capability mapping

Field rows reference a `producer`; each producer resolves to exactly one
capability row in `w0-df-capabilities.yaml`, and the field row's engine
cells are copied verbatim from that capability row. `envelope` is the
synthetic producer for UKit-written envelope fields — their only engine
dependency is durable local persistence, so they map to
`filesystem-guarantees`.

| producer | capability |
|---|---|
| envelope | filesystem-guarantees |
| execution.started | hook-surface |
| execution.completed | completion-event |
| execution.failed | completion-event |
| execution.blocked | completion-event |
| tool.started | tool-span-events |
| tool.completed | tool-span-events |
| tool.failed | tool-span-events |
| model.started | model-token-usage-events |
| model.completed | model-token-usage-events |
| model.failed | model-token-usage-events |
| cache.hit | prompt-cache-signal |
| cache.miss | prompt-cache-signal |
| verification.completed | completion-event |
| context.item.injected | hook-surface |
| decision.made | filesystem-guarantees |
| telemetry.dropped | filesystem-guarantees |
| telemetry.recovered | filesystem-guarantees |
| telemetry.redacted | filesystem-guarantees |
| memory.write | filesystem-guarantees |
| memory.retrieved | filesystem-guarantees |
| retrieval.query | filesystem-guarantees |
| outcome.observed | filesystem-guarantees |
| anomaly.detected | filesystem-guarantees |
| telemetry.crashed | filesystem-guarantees |
| telemetry.crashed | filesystem-guarantees |
| subagent.usage | subagent-usage-events |

## Field → capability cells

| field | producer | claude-code | codex | omp | evidence-ref |
|---|---|---|---|---|---|
| record_type | envelope | observed | observed | tested | file-fileops |
| semantic_name | envelope | observed | observed | tested | file-fileops |
| schema_version | envelope | observed | observed | tested | file-fileops |
| record_id | envelope | observed | observed | tested | file-fileops |
| boot_id | envelope | observed | observed | tested | file-fileops |
| writer_id | envelope | observed | observed | tested | file-fileops |
| sequence | envelope | observed | observed | tested | file-fileops |
| wall_time_utc | envelope | observed | observed | tested | file-fileops |
| importance | envelope | observed | observed | tested | file-fileops |
| privacy_class | envelope | observed | observed | tested | file-fileops |
| payload | envelope | observed | observed | tested | file-fileops |
| origin.experiment | decision.made | observed | observed | tested | file-fileops |
| payload.resource.value | model.completed | unknown | unknown | unknown | file-token-index |
| payload.resource.source | model.completed | unknown | unknown | unknown | file-token-index |
| payload.attempt_index | model.started | unknown | unknown | unknown | file-token-index |
| payload.duration_ms | tool.completed | observed | unsupported | tested | file-hook-telemetry probe-omp-tool-events |
| payload.tool_name | tool.started | observed | unsupported | tested | file-claude-settings probe-omp-tool-events |
| payload.error_code | tool.failed | observed | unsupported | tested | file-claude-settings probe-omp-tool-events |
| payload.reason_code | execution.blocked | observed | unsupported | tested | doc-engine-conformance probe-omp-completion |
| payload.wait_code | execution.blocked | observed | unsupported | tested | doc-engine-conformance probe-omp-completion |
| payload.outcome | execution.completed | observed | unsupported | tested | file-claude-completion-gate probe-omp-completion |
| payload.telemetry_complete | telemetry.dropped | observed | observed | tested | file-fileops |
| payload.confidence | decision.made | observed | observed | tested | file-fileops |
| payload.cache_seam | cache.hit | unknown | unknown | unknown | file-token-index |
| payload.item_kind | context.item.injected | observed | unsupported | observed | file-claude-settings file-omp-bridge |
| payload.count | telemetry.dropped | observed | observed | tested | file-fileops |
| payload.field_path | telemetry.redacted | observed | observed | tested | file-fileops |
| payload.span_id | execution.started | observed | unsupported | observed | file-claude-settings file-omp-bridge |
| payload.error_code | execution.failed | observed | unsupported | tested | doc-engine-conformance probe-omp-completion |
| payload.attempt_index | model.failed | unknown | unknown | unknown | file-token-index |
| payload.error_code | model.failed | unknown | unknown | unknown | file-token-index |
| payload.cache_seam | cache.miss | unknown | unknown | unknown | file-token-index |
| payload.verdict | verification.completed | observed | unsupported | tested | file-claude-completion-gate probe-omp-completion |
| payload.item_kind | decision.made | observed | observed | tested | file-fileops |
| payload.count | telemetry.recovered | observed | observed | tested | file-fileops |
| agent_id | envelope | observed | observed | tested | file-fileops |
| project_instance_id | envelope | observed | observed | tested | file-fileops |
| sampling | envelope | observed | observed | tested | file-fileops |
| payload.item_count | memory.write | observed | observed | tested | file-fileops |
| payload.ref | memory.write | observed | observed | tested | file-fileops |
| payload.item_count | memory.retrieved | observed | observed | tested | file-fileops |
| payload.ref | memory.retrieved | observed | observed | tested | file-fileops |
| payload.item_count | retrieval.query | observed | observed | tested | file-fileops |
| payload.verdict | outcome.observed | observed | observed | tested | file-fileops |
| payload.trace_ref | outcome.observed | observed | observed | tested | file-fileops |
| payload.evidence_refs | outcome.observed | observed | observed | tested | file-fileops |
| payload.detector | anomaly.detected | observed | observed | tested | file-fileops |
| payload.evidence_refs | anomaly.detected | observed | observed | tested | file-fileops |
| payload.cohort_key | anomaly.detected | observed | observed | tested | file-fileops |
| payload.codes | telemetry.crashed | observed | observed | tested | file-fileops |
| payload.digest | telemetry.crashed | observed | observed | tested | file-fileops |
| payload.components | subagent.usage | observed | observed | tested | file-telemetry-subagent |
| payload.bytes | subagent.usage | observed | observed | tested | file-telemetry-subagent |
| payload.tokens | subagent.usage | observed | observed | tested | file-telemetry-subagent |
| payload.parent_run_ref | subagent.usage | observed | observed | tested | file-telemetry-subagent |
| payload.telemetry_complete | subagent.usage | observed | observed | tested | file-telemetry-subagent |

## Explicit unknowns carried verbatim (SPEC §7)

- `model-token-usage-events` and `prompt-cache-signal` are `unknown` on all
  three engines. Every model/cache payload field above carries `unknown`
  verbatim — a missing host usage/cache signal is never back-filled by a
  local estimator (`estimateTokenCount` is `ESTIMATED`, not a host event).
- codex `tool-span-events`, `completion-event`, `hook-surface` are
  `unsupported`; every codex cell for tool/completion/hook-derived payload
  fields keeps the honest negative.
- network-FS durability remains `unknown` and is out of W1 scope.
