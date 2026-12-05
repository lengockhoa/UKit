---
id: autonomous-run
lanes: [shared-edit, map-impact]
---
You own this run. Loop work → verify → re-check-finish until the condition
holds or the escape hatch fires — never fabricate a finish.
If the user says "new task", re-route — do not treat the message as the next step.
1. Bound the goal before touching anything: write the finish condition as a
   checkable predicate you can re-run (e.g. "zero legacy callers", "all N
   items verified"). An unbounded goal is not an autonomous run — name the
   bound or stop, never loop on a vague ask.
2. Work the loop: act, verify the step's evidence, re-check the finish
   predicate. A phase is a checkpointed segment of this same loop with its
   own predicate (PB-U21 merged), not a separate planner. Checkpoint each
   segment by appending a milestone Progress entry —
   `<ISO-8601> · milestone: <name> · last-green: <what passed> · files: <...>
   · drift: none|<why>` — and persist a resumable record via
   `resumable-run.mjs suspend <projectRoot> <taskId> --phase <phase> --next
   <action> --completed <a,b,...>`; an interrupted session resumes through
   session-pickup's `resumable-run.mjs read` state-verify, not this playbook.
3. On repeated failure of the same step or segment predicate, escalate into a
   deeper debug/verify lane — do not retry the same lane a fourth time, and
   do not exit "blocked" on a fix-loop.
4. Escalate (escape hatch): a blocker outside scope, an authorization
   boundary, or the round cap reached — stop the loop, name the blocker
   verbatim, and hand off the ledgered progress: the checkpointed milestone
   entries plus a suspended resumable record. "Done" is only the finish
   condition verified OR the hatch fired with its named blocker — nothing
   else is a terminal report.
5. On finish: run the final verification against the step-1 predicate and
   report it. `stop-coordinator.mjs` is the single Stop authority — this
   playbook declares no second stop/finish gate; your loop re-checks the
   predicate, the coordinator decides whether Stop holds.
Machinery: `resumable-run.mjs suspend|read` for checkpoints, the milestone
Progress-entry format for the phase ledger, `stop-coordinator.mjs` as the ONE
Stop evaluator. On Codex (no hook surface) run the same commands manually —
enforcement stays advisory, never a live claim.
Multi-workstream programs: when more than one workstream runs at once, you
are also the coordinator. Decompose into workstreams, each with a bounded goal,
a checkable predicate, and declared file boundaries; assign one executor
worktree and one `docs/AI_HANDOFF/tasks/` file per stream, registered in
`INDEX.md` with the `RUN.md` cursor on the next step. As each predicate
verifies, fold its worktree in, adjudicate conflicts, and log the call in a
coordinator decision log (resume from INDEX/RUN, not memory). Finish at
program-level acceptance — every predicate verified AND cross-stream
integration confirmed — then reconcile INDEX and drain the cursor. File-based
handoff is the whole contract: no background agents, no cross-agent messaging.
A single bounded goal, or a task set fitting one worktree wave, stays plain.
Reply: the finish predicate, per-segment verification evidence, and the
terminal state — verified finish or Escalate with the named blocker.
Ask the human only for: irreversible writes, a genuine preference call no
experiment settles, or a real dead end. Everything else: do it, report it.
