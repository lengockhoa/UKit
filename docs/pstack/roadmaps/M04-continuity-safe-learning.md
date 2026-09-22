# M04 — Continuity & Safe Learning

## Objective and User Value

Preserve enough route and workflow state to resume correctly after interruption, compaction, or handoff, then use completed-run evidence to propose scoped improvements without silently mutating stable UKit behavior.

## Existing Owner and Baseline

Task routing already emits compact route, completion, and continuation state. Installed runtime includes execution ledger, stop coordination, compaction reinjection, and handoff behavior. `.ukit/storage/` already owns mutable runtime state. `src/core/memory/` and runtime config already support recall, hygiene, episodes, candidates, and manual promotion.

M04 extends those owners. It must not create a second run database, memory engine, learning engine, or pstack-specific home tree.

## Scope

M04 persists compact resumable workflow state, consequential hypotheses/decisions/invariants, escalation and evidence receipts, and next action. It produces candidate improvements and delta overlays through the existing learning/memory policy.

It does not persist full prompts/source/tool dumps, build a global user profile hierarchy without a concrete requirement, auto-promote behavior changes, or implement long-running program orchestration.

## Entry Gate

M01 route schema and M02/M03 workflow/evidence vocabularies are stable and versioned. Current liveness/stop/compaction invariants pass, especially asynchronous deadline behavior and serialized state mutation. Current upstream continuation/learning concepts are revalidated.

## Resumable Run Contract

The minimal persisted record is:

```js
{
  schemaVersion,
  taskId,
  taskBoundary,
  route: { routeVersion, mode, rigor, contractVersion },
  budget: { policyVersion, consumed, remaining },
  workflow: { workflowId, workflowVersion, phase, completedBlocks },
  invariants: [],
  hypotheses: [],
  decisions: [],
  evidenceRefs: [],
  escalationHistory: [],
  unresolvedFailures: [],
  nextAction,
  sourceSnapshot,
}
```

This is the canonical C10 shape from [`../CONTRACTS.md`](../CONTRACTS.md), not a second persistence schema.

Entries are bounded, redacted, and reference durable receipts where possible. `sourceSnapshot` uses source/index fingerprints sufficient to invalidate assumptions, not a copy of files. No timestamp or random identifier enters deterministic static prompt text.

A decision is persisted only when alternatives were consequential or future work would otherwise repeat analysis. A hypothesis is persisted for active investigations and rejected dead ends. An invariant is a checkable constraint such as preserving a public API or serialized writes.

## Resume Semantics

On continuation, UKit validates schema/workflow versions, task boundary, target/source fingerprint, unresolved blocker status, and remaining completion evidence. It resumes the next valid block. If source changed materially, it invalidates affected context/design/verification plans and re-resolves them through M01 rather than restarting everything. Completed write/verification receipts remain only if their freshness contract still holds.

A new explicit task resets sticky workflow state. A vague `continue` reuses state only when the task boundary remains valid. Handoff and compaction carry the same compact contract; adapters do not invent separate formats.

## State Concurrency and Liveness

All read-modify-write state uses the existing async locking/ledger discipline. No synchronous filesystem operation may enter a deadline-guarded hook path. The stop coordinator remains the single owner of stop decisions. Receipts are journaled or serialized so concurrent hooks cannot collapse counters or lose evidence. Resume logic degrades safely on unreadable/corrupt state and surfaces one concrete warning.

## Learning Candidate Contract

Completed runs can emit observations for repeated user correction, consistent capability suppression, systematic escalation, verification gaps, workflow inefficiency, and successful established patterns. Observations become candidates only after configured recurrence and cross-session evidence.

```js
{
  candidateId,
  scope: 'session' | 'project' | 'user',
  proposalType: 'preference' | 'constraint' | 'overlay' | 'knowledge',
  condition,
  proposedDelta,
  evidenceRefs,
  confidence,
  conflicts,
  status: 'proposed' | 'approved' | 'rejected' | 'expired',
}
```

Stable runtime policy never reads unapproved candidates as rules. Promotion remains manual/explicit according to existing config. Project constraints outrank user preferences. Machine capabilities are detected truth, not learned preference. Session-specific instructions are not promoted without repeated evidence.

## Delta Overlays

An overlay modifies a narrow policy field or workflow insertion/suppression. It references a base contract/workflow version and carries conditions. It never copies the full workflow. Base version mismatch invokes conflict/rebase review rather than silent application. Rollback removes or disables the delta.

Initial overlays should target measured needs such as a project requiring an adapter matrix for shared runtime changes or a user preferring stronger verification when not contradicted by project policy. Storage remains under current UKit namespaces until a proven cross-project user-scope requirement justifies expansion.

## Contradiction and Decay

Reuse memory hygiene to detect mutually incompatible unconditional proposals. Prefer conditional refinement: “minimal confirmation for normal coding” can coexist with “explicit gate for production deploy.” Candidate confidence may decay or archive when not observed, but decay is introduced only after M05 demonstrates stale-candidate load.

## Non-Functional Requirements

State is bounded, atomic/serialized, redacted, cross-engine neutral, and resilient to interruption. Sensitive values never appear in receipts or learning evidence. Resume adds less context than reconstructing from source. Learning cannot change execution, security, permission, or verification constraints without promotion and tests.

## Source and Test Surfaces

Likely surfaces include compact route serialization, execution ledger, stop coordinator, task watchdog, compaction/reinjection, handoff state, memory store/retrieval/hygiene, runtime config learning settings, and adapter hooks. Existing liveness and consistency suites are mandatory. Exact files require index/impact resolution before edits.

## Implementation Slices

### 4.1 Compact workflow state

Define versioned schema and size limits, map existing route/ledger fields, add atomic serialized writes, add freshness validation, wire compact/handoff adapters, and test resume/new-task/reset behavior. Introduce decision/hypothesis/invariant fields only after core resume works.

### 4.2 Candidate learning and overlays

Normalize observations from existing feedback/episode data, generate advisory candidates, add conflict and scope classification, define delta overlay validation, and require current manual promotion. Start with reporting only; apply approved overlays after evaluation and rollback tests.

## Verification Plan

Simulate interruption before edit, after edit, after targeted verification, during escalation, and before review. Simulate compaction, adapter handoff, source change, index refresh, stale verification receipt, corrupt state, lock contention, and hook timeout. Verify no repeated completed step and no lost required evidence.

Learning fixtures cover repeated correction across sessions, one-off task instruction, conflicting user/project preferences, machine capability changes, rejected candidates, stale base versions, secret-shaped evidence, and rollback. Cross-engine fixtures consume the same logical record.

Run liveness, stop-state race, sensitive-data, memory hygiene, compact-context, handoff, and consistency suites relevant to touched files.

## Acceptance Criteria

- Continuation resumes the correct phase with bounded context.
- Material source changes invalidate only dependent plans and stale receipts.
- State writes are serialized and deadline-safe.
- New task boundaries prevent context bleed.
- Learning remains candidate-only until promotion.
- Overlays are deltas with version/conflict checks.
- Scope classification prevents project/user/machine/session leakage.
- No secret values or full prompts are persisted.
- No parallel memory, handoff, or state subsystem is created.

## Rollout and Rollback

Persist the new schema alongside current compact fields, read old state through a compatibility adapter, and write new state behind a flag. Enable resume before learning. Candidate generation is report-only first; overlay application remains disabled until M05 gates pass. Rollback ignores new fields and preserves owner data; destructive migration is prohibited.

## Risks

Run state can become a second source of truth; mitigate by treating source/index and fresh receipts as authoritative and invalidating stale plans. Hook I/O can reintroduce hangs; preserve fully async bounded paths and registered timeout margins. Learning can encode accidental behavior; require repeated evidence, conflict checks, scope isolation, manual promotion, and evaluation.

## Companion Implementation References

Use [`../CONTRACTS.md`](../CONTRACTS.md) for C07 and C09-C11 workflow, compact-state, and learning schemas; [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) for M04 owners; [`../TEST_MATRIX.md`](../TEST_MATRIX.md) for continuation, freshness, concurrency, and learning cases; [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) for dual-read and non-destructive rollback; and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) for M04.1-M04.2 tasks. Ordering and prerequisites are authoritative in [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md).

## Deferred

A cross-project `~/.ukit` hierarchy, automatic promotion, learning decay, and program-level state remain deferred until concrete need and M05 evidence. Advanced autonomy consumes this state only in M06 experiments.
