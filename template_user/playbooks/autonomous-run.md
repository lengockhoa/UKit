---
id: autonomous-run
lanes: [shared-edit, map-impact]
---
You own this run. Loop work → verify → re-check-finish until the condition
holds or the escape hatch fires.
If the user says "new task", re-route.
1. Bound the goal before touching anything: write the finish condition as a
   checkable predicate you can re-run. An unbounded goal is not an
   autonomous run — name the bound or stop.
2. Work the loop: act, verify, re-check the finish predicate. A phase is a
   checkpointed segment of this same loop with its own predicate. Checkpoint
   each segment with a milestone Progress entry:
   `<ISO-8601> · milestone: <name> · last-green: <what passed> · files: <...>
   · drift: none|<why>` — and persist a resumable record via
   `resumable-run.mjs suspend <projectRoot> <taskId> --phase <phase> --next
   <action> --completed <a,b,...>`; an interrupted session resumes via
   session-pickup's `resumable-run.mjs read`.
3. On repeated failure of a step, escalate to a deeper debug/verify lane —
   never retry the same lane a fourth time or exit "blocked" on a fix-loop.
4. Escalate (escape hatch): a blocker outside scope, an authorization
   boundary, or the round cap reached — stop, name the blocker verbatim, and
   hand off the milestones plus a suspended resumable record. "Done"
   is only the finish condition verified OR the hatch fired with a named
   blocker.
5. On finish: run the final verification against the step-1 predicate and
   report it. On Codex (no hooks) run commands manually; advisory only.
Multi-workstream programs: you also coordinate. Decompose into
workstreams (goal, predicate, file boundaries); assign one executor worktree
and one `docs/AI_HANDOFF/tasks/` file each, in `INDEX.md` with the
`RUN.md` cursor on the next step. As each predicate verifies, fold its worktree in,
adjudicate conflicts, keep a decision log (resume from INDEX/RUN, not memory).
Finish at program-level acceptance: every predicate verified AND cross-stream
integration confirmed, then reconcile INDEX and drain the cursor. File-based handoff only: no background agents, no cross-agent
messaging. A single bounded goal, or a task set fitting one worktree wave,
stays plain.
Reply: the finish predicate, per-segment evidence, and the terminal state
(verified finish or Escalate with the named blocker).
Ask the human only for: irreversible writes, a preference no experiment
settles, or a dead end. Else do it, report it.
