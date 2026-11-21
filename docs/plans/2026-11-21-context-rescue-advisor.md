<!-- Owner advisor #2 (P0 context rescue), verbatim, received 2026-11-21. Extends docs/plans/2026-11-21-mission-continuity-advisor.md. -->

# UKit P0 — Autonomous Context Rescue, Intelligent Compaction, Session Rollover & Multi-Day Mission Continuity

## OWNER DIRECTIVE

Implement a production-grade autonomous context management and recovery system for UKit, applicable to both Claude Code and OMP.

The owner has experienced a real failure:

```
Prompt is too long
automatic compaction failed: API Error: 400
[upstream model: claude-opus]
```

After this error, subsequent user messages also failed.

This is a real reliability defect that the UKit architecture must handle.

The owner expects to submit one or multiple development prompts and have the agent continue working for days, across many compaction cycles and even multiple underlying Claude Code sessions, without repeatedly requesting manual intervention.

The user must never be expected to manually run `/compact`, `/clear`, or `continue` during a healthy, authorized mission.

**Core principle: Preserve the mission, not necessarily the conversation session.**

A conversation session is disposable working memory.

The mission, original user prompts, requirements, work graph, approvals, source code, decisions and verification evidence must be durable.

Implement a complete automatic rescue mechanism instead of merely displaying advice.

This is a one-shot implementation mission: investigate, implement, test, fix defects and finish the authorized scope without unnecessary pauses.

Do not bypass existing STOP, approval, resource or release restrictions.

---

## PHASE 1 — ROOT CAUSE INVESTIGATION

First inspect the existing UKit repository.

Find the actual implementations of:

- Auto-compaction policy and configuration.
- Claude Code lifecycle and OMP lifecycle adapters.
- PreCompact, PostCompact and SessionStart hooks.
- Stop, StopFailure and Stop Coordinator.
- Completion Gate and task ownership.
- Current checkpoint and memory storage.
- Prompt history and task planning.
- Existing session recovery paths.
- Provider/gateway configuration.
- Token context-window detection.
- User-facing manual compact advice.

Reproduce the failure using isolated tests and captured fixtures.

Investigate at least the following failure classes:

1. Prompt token count exceeds the actual context window.
2. Native compaction triggers too late.
3. Compaction itself exceeds the model context window.
4. Request body exceeds the provider's byte limit.
5. An oversized tool output causes context overflow.
6. Large subagent output refills the parent context.
7. An unknown gateway model alias is assigned the wrong context limit.
8. An upstream endpoint returns malformed error bytes or incorrectly encoded content.
9. An invalid thinking/redacted-thinking block causes HTTP 400.
10. Invalid tool_use/tool_result pairing causes HTTP 400.
11. Auto-compaction returns an empty or unusable summary.
12. Compaction repeatedly succeeds but immediately refills context.
13. Network, gateway or provider errors interrupt compaction.
14. A session becomes impossible to resume.
15. Existing UKit hooks prevent native compaction or continuation.

Collect enough telemetry to distinguish these causes.

Do not assume all API 400 errors are token overflow.

Do not print credentials, full private prompts or secrets into diagnostic logs.

## PHASE 2 — EXTERNAL RECOVERY SUPERVISOR

Create or extend an existing UKit supervisor that can operate independently of an active Claude Code conversation.

Call it:

`UKit Emergency Context Rescue Supervisor`

It must not depend on the failed Claude Code session successfully invoking another model call.

Use supported runtime events where available, including:

- Claude Code StopFailure.
- Native compact lifecycle events.
- Agent SDK/CLI result and error events.
- Process exit events.
- Existing UKit execution lifecycle events.

StopFailure should be used as a detection mechanism, not as an assumption that the hook itself can restart the conversation.

The supervisor must know:

- Mission ID.
- Engine type.
- Original session ID.
- Project root.
- Worktree and branch.
- Last durable checkpoint.
- Current task ownership.
- Last successful operation.
- Current error classification.
- Retry/recovery history.

Integrate with the existing UKit controller.

Do not create multiple independent supervisors that compete for ownership.

Use event-driven recovery with durable state.

No uncontrolled polling, unbounded loops, cron installation or unauthorized background service configuration.

## PHASE 3 — RECOVERY STATE MACHINE

Implement an explicit recovery state machine.

Required logical states:

```
RUNNING
  |
CONTEXT_PRESSURE
  |
CHECKPOINTING
  |
COMPACT_REQUESTED
  |
  +-- COMPACT_SUCCEEDED
  |      |
  |   RESTORE_AND_CONTINUE
  |
  +-- COMPACT_FAILED
         |
      CLASSIFY_FAILURE
         |
         +-- RECOVERABLE
         |      |
         |   BOUNDED_RETRY
         |
         +-- OVERSIZED_CONTEXT
         |      |
         |   OFFLINE_RECOVERY
         |
         +-- CORRUPTED_SESSION
         |      |
         |   HARD_SESSION_ROLLOVER
         |
         +-- UNKNOWN
                |
           PRESERVE_EVIDENCE
                |
           SAFE_DIAGNOSTICS
                |
           RECOVER_OR_BLOCK
```

A successful API call alone is insufficient.

After every recovery attempt, verify that the next authorized action can execute.

Persist each recovery transition atomically.

A failed transition must not silently leave two sessions controlling the same task.

## PHASE 4 — PROACTIVE COMPACTION

Prevent the context from reaching an unrecoverable state.

Implement policy-driven context monitoring based on:

- Actual model context window.
- Prompt and output token budgets.
- MCP/tool definitions.
- Context growth rate.
- User prompt size.
- Tool output size.
- Active subagents.
- Active working-memory size.
- Safe task boundaries.
- Compaction history.
- Provider request-byte limits.

Suggested initial policy:

- Around 30–40%: evaluate memory consolidation and upcoming context risk.
- Around 40–55%: prefer actual proactive compaction at safe boundaries when a supported engine mechanism permits it.
- Higher usage: prioritize safe checkpointing and compaction before a large operation.
- Native threshold: retain native compaction as the final fallback.

Do not hard-code these values without measuring actual model behavior.

Do not confuse saving a checkpoint with freeing the conversation's context window.

If Claude Code cannot initiate native compaction below its supported minimum, use another verified mechanism or advance to a planned clean-session rollover.

Never falsely report that compaction succeeded when only checkpointing occurred.

## PHASE 5 — MULTI-PROMPT CONTINUOUS MEMORY

Implement persistent memory that survives all session resets.

Every incoming user message must be recorded before execution.

Preserve original prompts, their order and links to requirements.

Support:

- Requirement additions.
- Requirement modifications.
- Requirement supersession.
- Multiple independent workstreams.
- Bug reports during implementation.
- Priority changes.
- New acceptance criteria.
- New verification instructions.

Do not flatten hundreds of tasks into an untraceable list.

Maintain:

```
MISSION
  WORKSTREAM
    REQUIREMENT
      TASK
        SUBTASK
          ACCEPTANCE CRITERION
            VERIFICATION EVIDENCE
```

Every task must reference its originating user requirement.

Preserve completed and pending work independently of the compacted conversation.

Original prompts and authority records must never be destructively summarized.

Use indexed retrieval instead of loading all tasks into context.

## PHASE 6 — SOFT CONTEXT RESCUE

When compaction fails but the session remains structurally recoverable:

1. Inspect the error and context metrics.
2. Identify whether a recent oversized input caused the overflow.
3. Reduce nonessential context through supported mechanisms.
4. Preserve active requirements and recent task decisions.
5. Use an appropriately focused compaction request where supported.
6. Verify that compaction actually reduced usable context.
7. Continue the active mission automatically.

Do not repeat the same oversized request after a deterministic rejection.

Retry only when the failure classification justifies retrying.

Use a configurable bounded retry policy.

Prevent repeated compaction attempts with no measurable progress.

## PHASE 7 — OFFLINE CONTEXT RECOVERY

If native compaction cannot execute, reconstruct working context without depending on the failed conversation.

The recovery process must support:

- Streaming read-only parsing of transcript data.
- Extraction of original user prompts.
- Extraction of task and decision records.
- Event-journal replay.
- Git state inspection.
- Checkpoint reconciliation.
- Evidence preservation.
- Selective retrieval of relevant historical context.

Do not send the entire oversized transcript to another model as one request.

If AI summarization is useful:

1. Split recoverable records into bounded, validated chunks.
2. Summarize each chunk independently.
3. Preserve references to original source records.
4. Merge summaries into a structured mission snapshot.
5. Check for missing requirements or contradictions.
6. Keep uncertain information marked UNKNOWN.

A summarizer may use an independently available and explicitly authorized model/provider, but cannot bypass security, privacy or budget restrictions.

The reconstruction process must have a deterministic path that works without requiring an AI summarizer.

Never upload private transcript files to an unapproved external service.

Never modify the only copy of Claude Code's internal transcript.

If offline transcript pruning or repair is explored, perform it on disposable copies and validate all tool-call relationships.

Do not treat unsupported transcript surgery as the default production recovery mechanism.

## PHASE 8 — HARD SESSION ROLLOVER

When a session cannot be compacted or resumed, automatically transition to a new clean session.

This must be a first-class supported action.

Procedure:

1. Persist the original failure and session ID.
2. Capture the latest available durable mission state.
3. Verify project and repository identity.
4. Reconcile any active or possibly completed operations.
5. Revoke ownership from the failed executor only after fencing it safely.
6. Preserve original transcript and diagnostic evidence.
7. Build a minimal mission restoration bundle.
8. Create a new Claude Code or OMP session using a supported API/CLI.
9. Reattach the same mission ID.
10. Restore the current authorized task.
11. Verify state consistency.
12. Automatically continue execution.

Do not blindly use `--resume` on the same oversized conversation.

Do not assume `--fork-session` solves a corrupted or oversized history; validate whether the new session inherited the problematic context.

Prefer a genuinely clean session that receives a compact, verified mission bootstrap.

A session rollover must not:

- Reset the Git repository.
- Delete source code.
- Erase user changes.
- Create a conflicting worktree.
- Duplicate database migrations.
- Replay deployments without verification.
- Repeat financial, production or external operations without checking existing receipts.
- Reset authorization state.
- Reset the mission's approved spending limits.

Session IDs may change.

Mission identity and execution authority must remain consistent.

## PHASE 9 — LAST-RESORT RECONSTRUCTION

Implement an emergency mode for missing, incomplete or corrupted checkpoints.

Rebuild as much as possible from:

- Original prompt journal.
- Claude Code session transcript.
- UKit events.
- Task graph.
- Existing AI handoff records.
- Git history and current working tree.
- Source files.
- Existing test results.
- Existing operation receipts.
- Relevant documentation.

Classify each reconstructed item as:

- VERIFIED
- RECOVERED_FROM_SOURCE
- INFERRED_UNVERIFIED
- UNKNOWN
- BLOCKED

Do not invent missing decisions.

Do not assume a task has not executed simply because its completion receipt was lost.

Perform read-only reconciliation before repeating operations with side effects.

If original prompts or critical authorizations are irretrievably missing, report the precise missing information and block only the affected work.

Continue independent, authorized tasks when safe.

Never recreate an entire project from scratch merely because a chat session is lost.

## PHASE 10 — ADAPTIVE CONTEXT RESTORATION

A new session must not immediately refill itself with the same oversized context.

Use layered restoration:

Layer 1:
- Mission identity and objective.
- Owner authority and prohibitions.
- Current workstream and task.
- Next actionable step.

Layer 2:
- Task-specific requirements.
- Dependencies and architectural decisions.
- Relevant verification evidence.

Layer 3:
- Historical information retrieved on demand.

Set a configurable restoration budget based on the actual model context window.

Leave sufficient capacity for tool execution, reasoning and output.

If the restoration bundle itself exceeds the budget, split it and load only relevant information.

Never drop an active requirement silently to satisfy a token target.

After restoring, verify that the agent can correctly identify its mission, active task, last confirmed progress, outstanding requirements and relevant restrictions.

## PHASE 11 — UPSTREAM MODEL AND GATEWAY DIAGNOSTICS

The actual incident reports:

```
API Error: 400
[upstream model: claude-opus]
```

Investigate:

- Which gateway or provider produced this message.
- The effective model ID received by Claude Code.
- The upstream model actually selected.
- Actual context-window support.
- Configured context-window overrides.
- Maximum output tokens and thinking budget.
- Request body size.
- API compatibility.
- Compaction endpoint compatibility.
- Thinking-block handling.
- Tool-call pairing.
- Encoding and binary-response handling.
- Whether the upstream returns correct usage metadata.

Capture a safe, redacted error fingerprint.

Do not assume malformed UTF-8 is equivalent to context overflow.

Do not silently reroute to a different model unless the existing owner policy explicitly permits model fallback.

If the gateway itself is the cause, report the exact evidence.

Do not modify, stop or restart existing gateway/9router infrastructure without authorization.

## PHASE 12 — LOOP PREVENTION AND STOP INVARIANTS

Recovery must never create a new UKit STOP loop.

Implement:

- Failure fingerprints.
- Bounded recovery attempts.
- Session ownership fencing.
- Idempotent state transitions.
- Duplicate-event protection.
- Backoff for genuinely transient errors.
- Circuit breaking for deterministic failures.
- Recovery-attempt evidence.
- Explicit terminal blocker classification.

A persistent API 400 must not generate an endless retry cycle.

A new session must not be created repeatedly without making progress.

Compaction must never reset authorization or erase a real blocking condition.

A user cancellation must stop recovery as well as active execution.

Preserve existing STOP Coordinator and Completion Gate contracts.

## PHASE 13 — TEST THE EXACT INCIDENT

Build a deterministic regression fixture that reproduces the incident:

```
Prompt is too long
automatic compaction failed
API Error: 400
```

Test cases must include:

1. Native compaction succeeds.
2. Native compaction fails once and then succeeds under a valid transient-retry condition.
3. Compaction fails repeatedly with the same deterministic 400.
4. A new user message arrives after compaction failure.
5. An oversized request cannot be summarized in the original session.
6. The session cannot be resumed.
7. Offline reconstruction succeeds from a full journal.
8. A checkpoint is partially corrupted.
9. The latest prompt was journaled but never executed.
10. A tool call may have executed before the error.
11. A long-running subagent is still active.
12. A database migration was already applied.
13. Git contains uncommitted changes.
14. A new session resumes the correct task.
15. Two rollover attempts occur concurrently.
16. Multiple projects fail at the same time.
17. A gateway misreports model context size.
18. A provider returns malformed error encoding.
19. A 400 is caused by invalid thinking blocks.
20. A 400 is caused by invalid tool-call pairing.
21. Recovery bundle exceeds the new session budget.
22. A user prompt supersedes an earlier requirement.
23. Ten consecutive automatic compaction cycles occur.
24. Multiple session rollovers occur in one mission.
25. The user cancels during recovery.
26. Authorization is missing after recovery.
27. Recovery cannot proceed without inventing a critical decision.
28. A mission completes only with valid acceptance evidence.

Use bounded test batches and control memory consumption.

Test the real Claude Code and OMP adapters where supported hosts are available.

Do not claim a full multi-day endurance test passed unless it actually ran.

## PHASE 14 — OBSERVABILITY

Provide structured events:

```
CONTEXT_PRESSURE_DETECTED
CHECKPOINT_SAVED
COMPACT_STARTED
COMPACT_SUCCEEDED
COMPACT_FAILED
RECOVERY_STARTED
OFFLINE_CONTEXT_REBUILT
SESSION_ROLLOVER_STARTED
SESSION_ROLLOVER_SUCCEEDED
SESSION_RESTORED
MISSION_CONTINUED
RECOVERY_BLOCKED
MISSION_COMPLETED_VERIFIED
```

For each recovery, preserve:

- Original and new session IDs.
- Mission ID.
- Error classification.
- Error fingerprint.
- Checkpoint version.
- Recovery strategy.
- Number of attempts.
- Verified task state.
- Context usage before and after, where measurable.
- Evidence of successful continuation.

User-facing status must describe the real operation.

Do not announce success merely because a new session started.

Avoid repetitive UI status spam.

## PHASE 15 — ACCEPTANCE AND EXECUTION

Implement all phases through the existing UKit architecture.

Use small, independently verifiable implementation steps within this single authorized mission.

Do not stop after writing a plan.

At each implementation checkpoint:

- Make the actual code change.
- Run targeted tests.
- Repair defects.
- Persist verified progress.
- Continue with the next phase.

Preserve existing owner constraints, repository state, handoff policy and release gates.

Do not deploy or restart protected infrastructure without authorization.

The owner must be able to demonstrate:

**Scenario A**

One prompt runs through repeated successful auto-compactions without user intervention.

**Scenario B**

A session reaches context overflow. Compaction fails with API 400. UKit independently reconstructs context, creates a clean session and resumes the same mission.

**Scenario C**

Twenty user prompts produce a large task graph. Multiple compactions and session rollovers occur. Every active requirement remains traceable to its original prompt.

**Scenario D**

An interrupted session has unknown operation outcomes. UKit reconciles the actual repository and operation state without duplicate side effects.

**Scenario E**

A genuine STOP or authorization blocker remains blocked after session rollover.

## FINAL NON-NEGOTIABLE REQUIREMENT

**If a session cannot be saved, save the mission.**

**If compaction cannot succeed, recover outside that session.**

**If a session cannot resume, start a clean session with verified mission state.**

**If a checkpoint is incomplete, reconstruct from authoritative source records.**

**If the original task is already partially implemented, continue from verified progress rather than destroying and recreating the project.**

The owner must not be required to manually compact, clear, copy context, restart the mission or repeatedly type continue.

Implement autonomous context resilience as a core UKit reliability guarantee, within existing authorization and resource limits.

Start with the actual code audit and P0 error-reproduction tests, then complete the authorized implementation.
