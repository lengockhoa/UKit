<!-- Owner advisor, verbatim, received 2026-11-21. Source of intent for the mission-continuity work. -->
# UKit — Autonomous Multi-Day Execution, Continuous Mission Memory & Adaptive Context Compaction

## 0. PRIMARY OWNER DIRECTIVE

Implement a complete, reliable, autonomous mission-continuity system for UKit.

The owner expects Claude Code and OMP to execute substantial development missions continuously, potentially for multiple days, across numerous context compactions and user messages.

The owner must NOT need to manually send `/compact`, `continue`, `resume`, or repeated instructions merely to keep development progressing.

**Core contract:**

ONE OR MORE USER PROMPTS → DURABLE MISSION → STRUCTURED TASK EXECUTION → CONTINUOUS MEMORY CAPTURE → AUTOMATIC COMPACTION → VERIFIED CONTEXT RESTORATION → AUTOMATIC CONTINUATION → VERIFIED GOAL COMPLETION.

This system must solve TWO independent problems:

1. Long-running execution stops because context fills, the agent ends a turn, or state is lost after compaction.
2. Multiple user prompts become a disorganized flat task list, causing forgotten requirements, confused priorities, repeated work, and incomplete implementation.

The second problem is just as important as the first.

Auto-compaction alone is not enough.

Implement persistent mission memory, reliable prompt provenance, structured task relationships, early context preservation, adaptive compaction and deterministic continuity.

This must become core UKit functionality, not a per-project workaround.

## 1. INVESTIGATE EXISTING UKIT BEHAVIOR

Start with a complete repository audit.

Find the actual implementations and interactions of:

- Current UKit auto-compaction.
- Claude Code and OMP lifecycle integration.
- Context/token usage observation.
- Existing prompt and session history.
- Task planning and TODO management.
- Persistent memory and checkpoints.
- STOP Coordinator and Completion Gate.
- Agent ownership and handoff.
- Hook registration and hook execution.
- Context restoration after compaction.
- Existing mission resumption.
- Provider and gateway model configuration.

Reproduce the behavior in which UKit recommends that the user manually run `/compact`.

Identify the exact source code, execution path and configuration causing that behavior.

Also investigate why tasks from multiple user prompts become flattened into a potentially disorganized list.

Do not assume that the only problem is a compaction threshold.

Document the verified root causes before modifying the runtime.

## 2. IMPLEMENT DURABLE MULTI-PROMPT MEMORY

Every user prompt must become a first-class, persistent mission event.

Create an append-only Prompt Journal.

Each prompt record must preserve:

- Stable prompt ID.
- Mission ID.
- Project and session identity.
- Original user message, preserved without lossy summarization.
- Chronological ordering.
- Timestamp.
- Parent or related prompt IDs.
- Extracted requirements.
- Explicit constraints.
- Requested changes.
- Referenced features and files.
- Priority indications.
- Links to affected tasks.
- Links to decisions and verification criteria.

NEVER overwrite or discard an earlier user prompt merely because a newer prompt exists.

NEVER treat a compacted summary as the canonical source of user intent.

New prompts may:

- Add requirements.
- Refine existing requirements.
- Change previously accepted behavior.
- Correct earlier misunderstandings.
- Supersede specific requirements.
- Introduce a new independent feature.
- Fix a bug in ongoing development.
- Change priority.
- Request additional validation.
- Ask a question without authorizing implementation changes.

Classify these relationships explicitly.

When a prompt changes a previous requirement, preserve both versions and the supersession relationship.

Do not silently assume every newer message replaces every earlier one.

If a conflict is genuinely ambiguous and changes implementation semantics materially, preserve both interpretations and request clarification only when no safe, authorized interpretation exists.

For independent work, continue other executable tasks instead of unnecessarily blocking the entire mission.

## 3. REPLACE FLAT TODO LISTS WITH A STRUCTURED MISSION TASK GRAPH

Introduce a mission-level task graph managed by UKit.

Required hierarchy:

Mission → Workstreams → Features/Issues → Tasks → Subtasks → Acceptance Criteria → Verification Evidence.

Every task must have:

- Globally stable task identity within its mission.
- Source prompt ID and requirement ID.
- Parent workstream.
- Description and intended outcome.
- Current status.
- Dependency relationships.
- Owner or executing agent.
- Relevant code paths.
- Acceptance criteria.
- Verification status.
- Evidence references.
- Last verified Git revision, where applicable.
- Blocking reason, if any.

Support relationships including:

- DEPENDS_ON
- BLOCKS
- IMPLEMENTS
- RELATES_TO
- MODIFIES
- SUPERSEDES
- REGRESSES
- VERIFIED_BY

Do not merge tasks solely because their descriptions look similar.

Only deduplicate tasks when they represent the same requirement and the existing task covers all acceptance criteria.

Preserve requirement provenance.

Use stable identifiers even when task ordering, description, priority or execution ownership changes.

Do not mark an entire workstream complete merely because one summary task has finished.

Each acceptance criterion must remain independently traceable.

The graph must support hundreds or thousands of tasks without loading the entire graph into the model context.

The current Claude Code Task tools may be used as an execution-facing interface, but they must not be the sole authoritative database.

The UKit task graph remains authoritative regardless of the current model, gateway or engine.

## 4. IMPLEMENT CONTINUOUS MEMORY CAPTURE

Memory preservation must begin immediately, not only when the context window approaches capacity.

Introduce a continuous capture pipeline.

Capture important changes at:

- Every user prompt.
- Task creation and task completion.
- Significant architectural decisions.
- Changes to existing requirements.
- Confirmed bug discoveries.
- Important tool results.
- Successful or failed verification.
- Git commits.
- Subagent handoffs.
- Task ownership transitions.
- Session and compaction boundaries.

Use a lightweight event-recording path.

Heavy summarization and semantic processing must not unnecessarily block the main coding agent.

Persist critical events durably before acknowledging them.

Use bounded background processing where appropriate.

Protect against queue growth, duplicate events, unnecessary model calls and excessive memory use.

Preserve raw source references so compressed observations can be verified later.

Do not store unredacted credentials or secrets unnecessarily.

## 5. FOUR MEMORY LEVELS

Implement distinct memory levels.

### Level A — Immutable Source Memory

Contains:

- Original user prompts.
- Original requirements and revisions.
- Authorizations and prohibitions.
- Important source event references.

This layer must not be destructively compacted.

### Level B — Durable Mission Memory

Contains:

- Current mission contract.
- Requirement graph.
- Task graph.
- Architectural decisions.
- Status and ownership.
- Verified evidence.
- Outstanding blockers.

This is the authoritative operational state.

### Level C — Active Working Memory

Contains:

- Current focus.
- Immediate goal.
- Relevant recent decisions.
- Files currently being modified.
- Pending operations.
- Next actionable step.
- Local assumptions requiring validation.

This is dynamically reconstructed.

### Level D — Recoverable Historical Memory

Contains older decisions, historical evidence, prior debugging attempts, rejected approaches and related work that may be needed again.

Provide indexed search and selective recall.

Do not inject the entire historical memory into every new context window.

Implement progressive disclosure:

1. Compact mission index.
2. Relevant task and requirement detail.
3. Full original evidence only on demand.

Ensure the model can return to the original prompt or technical evidence when needed.

## 6. ADAPTIVE PROACTIVE AUTO-COMPACTION

Implement proactive, risk-aware compaction.

The system must not simply wait until 90–95% context utilization before preserving important information.

Distinguish:

- Continuous lightweight checkpointing.
- Semantic working-memory consolidation.
- Actual context compaction.

These operations are different.

Lightweight checkpoints should happen frequently.

Actual context compaction should be triggered intelligently.

Use context pressure, task boundaries, context growth rate, active operation state, recent decisions and risk of information loss.

Suggested initial behavior, subject to measurement:

- 0–30% context: normal execution and continuous memory capture.
- 30–40%: evaluate semantic consolidation opportunities.
- 40–50%: prefer safe proactive compaction when a supported engine mechanism is available and compaction has clear value.
- 50–60%: stronger preference for compaction at the next safe boundary.
- Near the native context limit: rely on native automatic compaction as the mandatory fallback.

These are policy bands, not hard-coded universal thresholds.

Validate the current model's actual context window.

Respect Claude Code's minimum native auto-compact window and effective configuration precedence.

If an engine cannot compact at a lower token count through a supported interface, DO NOT pretend that changing a checkpoint threshold performs actual compaction.

Use supported native APIs when available.

Prefer engine-native compaction over simulated terminal input.

Do not require the owner to manually trigger compaction.

## 7. SEMANTIC COMPACTION

Compaction must preserve meaning, not merely shorten text.

Before compacting, ensure durable memory contains:

- Original mission objective.
- Every active requirement.
- Changes made by later prompts.
- Architectural constraints.
- Decisions that must not be reversed.
- Current workstream.
- Exact active task and progress.
- Completed work with evidence.
- Pending tests.
- Known failures.
- Explicit owner restrictions.
- Next authorized action.

Preserve the difference between:

- Verified fact.
- User requirement.
- Architectural decision.
- Agent hypothesis.
- Unverified assumption.
- Rejected proposal.
- Pending action.

Never promote an unverified hypothesis into a confirmed technical fact during summarization.

Never transform planned work into completed work.

Never summarize away a blocking requirement because it is old.

Preserve contradictions and unresolved decisions explicitly.

## 8. CONTEXT RESTORATION AFTER EVERY COMPACTION

After each compaction, reconstruct the active context from authoritative mission state.

Do not rely exclusively on the summary generated by Claude Code.

Use the engine's supported post-compaction/session restoration lifecycle.

For Claude Code, investigate and correctly implement:

- PreCompact checkpoint behavior.
- PreCompact summary instructions.
- PostCompact observation.
- SessionStart with compact source.
- Native auto-compaction settings.
- Supported proactive compaction APIs.
- Native goal/continuation capabilities where available.

Respect the documented limitations of each hook.

Before resuming, verify:

- Mission identity.
- Project and repository identity.
- Session identity.
- Current task ownership.
- Original objective.
- Requirement revisions.
- Workstream status.
- Most recent durable checkpoint.
- Git state.
- Pending tools and subagents.
- Authorization and STOP state.

If the restored context contradicts authoritative state, reconcile it before any mutating operation.

Avoid repeatedly injecting unchanged memory.

Only retrieve the detail needed for the current task and its dependencies.

## 9. KEEP MULTIPLE USER PROMPTS ORGANIZED

The system must handle the following scenario correctly.

Prompt 1:
"Implement Git integration."

Prompt 2:
"Also include branches and detailed commit history."

Prompt 3:
"Change the UI design to the new workspace standard."

Prompt 4:
"Add comprehensive testing."

Prompt 5:
"Fix the bug in commit detail loading."

Expected behavior:

- All five original prompts are preserved.
- The mission graph contains traceable requirements from each prompt.
- Git Integration remains the original feature.
- Branch and commit features are linked extensions.
- UI requirements are connected to affected components.
- Testing requirements apply to the correct scope.
- The bug becomes a defect linked to its source feature.
- Previously completed tasks are reevaluated if a later change invalidates their acceptance criteria.
- The agent does not confuse "feature implemented" with "all requirements verified."
- Auto-compaction does not lose any of these relationships.

The system must also handle user prompts arriving while development is already underway.

Do not abandon a partially executed operation in an unsafe state.

Replan at the next safe boundary, preserve the incoming prompt and update the task graph.

A newer user prompt should affect the relevant tasks without unnecessarily invalidating unrelated verified work.

## 10. PREVENT TASK AND MISSION DRIFT

Introduce automatic mission drift detection.

At reasonable checkpoints, compare:

- Original requirements.
- Current effective requirement revisions.
- Task graph.
- Completed implementation.
- Acceptance evidence.
- Remaining tasks.

Detect:

- Requirements with no implementing tasks.
- Tasks with no valid requirement source.
- Duplicate or contradictory tasks.
- Work incorrectly marked complete.
- Changes that invalidate earlier tests.
- Deferred work hidden inside summaries.
- Requirements omitted during compaction.
- Repeated work caused by lost memory.
- Workstream priority drift.

Use targeted evaluation rather than performing a full expensive review after every tool call.

Do not interrupt the main execution unnecessarily.

## 11. AUTONOMOUS MULTI-DAY EXECUTION

The mission should continue for hours or days without manual continuation prompts.

Distinguish:

- Context compaction.
- Agent turn completion.
- Task completion.
- Workstream completion.
- Mission completion.
- Recoverable process interruption.
- Genuine authorization blocker.

Only the verified mission completion gate may declare the mission successfully finished.

Implement continuation through supported Claude Code and OMP mechanisms.

A compacted context must not reset the mission.

A new session must not accidentally start a new mission if it is resuming an existing one.

Use explicit session IDs and durable resume cursors.

Support recoverable interruptions within the configured authorization, retry and resource budgets.

Do not bypass owner-approved execution limits.

Do not install permanent services, restart protected infrastructure or change host policies without authorization.

A context refresh must never become an authorization refresh.

## 12. PRESERVE STOP COORDINATOR AND COMPLETION GATE

Do not recreate UKit's previous STOP-loop failures.

Context management must not repeatedly block an already-approved continuation.

However, legitimate STOP decisions must remain authoritative.

Differentiate:

- Context needs compacting: handle automatically.
- A task phase ended: continue if in-scope work remains.
- A subagent is still running: reconcile ownership and await its result appropriately.
- A recoverable provider failure occurred: use authorized bounded recovery.
- Authorization is missing: remain blocked.
- Evidence is insufficient: preserve the blocker and provenance.
- User cancelled: stop.
- All requirements are verified: complete.

Never repeatedly execute an operation that has already been denied.

Never resume by inventing a new task identity to evade a blocker.

Never mark an unverified mission complete because the context summary says the agent finished.

## 13. PERFORMANCE AND COST CONTROL

A continuous-memory implementation must not create a second expensive AI workload larger than the original development task.

Use:

- Lightweight event ingestion.
- Compact structured records.
- Deduplication.
- Bounded queues.
- Token budgets for restoration.
- Selective memory recall.
- Safe retry and backpressure.
- Short-lived processing batches.
- Bounded background workers.

Instrument actual token usage and compaction frequency.

Detect compaction thrashing.

Detect large repeated context injections.

Detect repeated summarization of unchanged information.

Measure added latency and memory overhead.

Avoid scanning entire transcripts on every tool call.

Avoid loading the complete task database into context.

Ensure hundreds of tasks and repeated compactions remain manageable.

## 14. TESTING — REQUIRED SCENARIOS

Implement unit, integration, end-to-end, regression, failure-recovery and endurance tests.

At minimum, verify:

1. Single-prompt long-running mission.
2. Multi-prompt mission with 20 incoming user prompts.
3. Mission with 100+ structured tasks.
4. Multiple independent workstreams.
5. Requirement extension by a later prompt.
6. Explicit supersession of an earlier requirement.
7. Ambiguous conflict handling.
8. Reprioritization while a task is executing.
9. Completion of one workstream without completing the mission.
10. Automatic compaction without user intervention.
11. Ten consecutive compaction cycles.
12. Preservation of the earliest prompt after repeated compaction.
13. Preservation of architectural decisions.
14. Correct task graph restoration.
15. Correct dependency ordering.
16. Selective historical memory recall.
17. No repeated loading of irrelevant memory.
18. No loss of task ownership.
19. No duplicate execution after resume.
20. Correct behavior with active subagents.
21. Context overflow fallback.
22. Compaction thrashing detection.
23. Gateway model alias with an incorrect assumed context window.
24. Claude Code model with native Task tools unavailable.
25. OMP-specific compaction behavior.
26. Correct STOP handling after compaction.
27. Missing authorization remains blocked.
28. Interrupted checkpoint write and recovery.
29. Mission resumption with explicit session identity.
30. User cancellation.
31. Duplicate hook events.
32. Out-of-order event delivery.
33. Background observation queue overload.
34. Conflicting memory records.
35. Source-prompt traceability after recovery.
36. Verification evidence surviving multiple compactions.
37. No unbounded retry or polling loop.
38. No excessive test-runner memory growth.
39. No regression in existing UKit workflows.
40. Completion only after every applicable acceptance criterion is verified.

Provide deterministic test fixtures and real evidence.

Mocks are necessary but not sufficient for claiming actual Claude Code or OMP host compatibility.

Tests should run in bounded batches to avoid the test-memory blow-up problem.

An actual long-duration endurance test must not be claimed successful unless it was executed for the reported duration.

## 15. ACCEPTANCE CRITERIA

The implementation is complete only when:

- Original user prompts remain durably recoverable.
- Multiple user prompts remain traceable to their resulting tasks.
- Requirements are not silently lost during task normalization.
- UKit no longer requires manual `/compact` for routine execution.
- Automatic compaction is demonstrated using a supported engine path.
- Earlier decisions survive repeated compaction.
- Current work resumes correctly after context restoration.
- Agent progress survives recoverable session interruptions.
- Task graph remains consistent.
- No previously verified work is incorrectly repeated.
- STOP and authorization invariants remain enforced.
- Completion requires actual evidence.
- Real engine compatibility is reported accurately.

Documentation and plans alone do not satisfy this task.

## 16. IMPLEMENTATION WORKFLOW — ONE-SHOT EXECUTION

Execute this mission in one continuous authorized run.

The required sequence is:

1. Audit existing UKit implementation.
2. Identify confirmed root causes.
3. Define the minimal compatible architecture.
4. Implement durable prompt journaling.
5. Implement mission task graph and provenance.
6. Implement continuous memory capture.
7. Implement semantic working-memory consolidation.
8. Implement adaptive auto-compaction coordination.
9. Implement verified context restoration.
10. Integrate autonomous continuation and recovery.
11. Integrate existing STOP and Completion Gate.
12. Implement observability.
13. Execute targeted and regression tests.
14. Fix discovered defects.
15. Commit and release only as authorized by existing UKit policies.
16. Report actual results and remaining gaps.

Do not stop between implementation phases merely to provide a progress report.

Preserve verified progress at each phase and continue.

If one phase is blocked by an external prerequisite, continue independent authorized work when safe.

Do not silently declare a blocked phase complete.

## FINAL ENGINEERING PRINCIPLE

**Do not design UKit around the assumption that the AI model will remember everything.**

The model has temporary working context.

UKit must provide durable mission memory.

The mission graph is authoritative.

The original user prompts are preserved.

Compaction refreshes working context, not user intent.

The system must continuously preserve important information, intelligently compact when appropriate, restore the right context and autonomously continue development until the authorized mission is verified complete.

The owner should be able to issue a complex development mission, add more requirements along the way, leave Claude Code running for multiple days, and return to find the mission still progressing or completed with real evidence.

Implement this behavior in UKit's core architecture.
