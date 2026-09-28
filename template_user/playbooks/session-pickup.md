---
id: session-pickup
lanes: [local-fix, local-build]
---
You own this continuation. Resume at the confirmed cursor — never fabricate
continuity.
If the user says "new task", re-route — do not treat the message as the next step.
Resume (a resumable record exists):
1. Load the resumable record — goal, done-so-far, next step — via
   `resumable-run.mjs read <projectRoot> <taskId>`; a `status: absent` or no
   record means there is nothing to resume: re-route as the underlying task
   type, do not resume.
2. Verify the record against the actual worktree before trusting it — the
   `stateVerify` receipt already flags divergent index/config fingerprints;
   where it reports `fail` or the tree disagrees, the record is stale:
   reconcile or report the divergence, never silently pick a side.
3. Continue from the confirmed cursor — no re-done steps, no skipped ones.
Suspend (interruption, deliberate pause, session end):
4. Checkpoint progress — what is done, what is next, open questions.
5. Persist the resumable record via `resumable-run.mjs suspend <projectRoot>
   <taskId> --phase <phase> --next <action> --completed <a,b,...>` and
   self-check sufficiency: a cold session could resume from the record alone.
Machinery: `resumable-run.mjs read|suspend`; stage `off` writes nothing and the
pickup record is advisory context. On Codex (no hook surface) run the same
commands manually — enforcement stays advisory, never a live claim.
Sub-playbooks: `worktree-cleanup` when the session tail is reclaiming the
stale worktrees past sessions spawned — the gated sweep, not a resume.
Reply: for resume — the cursor you verified and the evidence the worktree agrees;
for suspend — the record written and the sufficiency check.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
