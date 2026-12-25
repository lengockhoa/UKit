# Mission plan: contract of the exported calls

Source: `template_project/.claude/ukit/runtime/mission/plan.mjs`. Kept here so that the installed runtime stays small.

```text
setPlan({projectRoot, missionId, objective, scope?, revision?, milestones:[{id,title,acceptance?,status?,after?}], maxJobAttempts?})
     after: optional milestone ids this milestone depends on (used only to offer a ready branch during a running job)
     roleSignals?|roleFlow?: V5-05 role flow (roleflow.mjs selectRoleFlow) persisted on the plan as st.roleFlow
updateMilestone({..., id, status, note?, evidenceRefs?})       status: pending|in_progress|partial|done|unknown|blocked
setCandidate({..., id, version?, ref?})                          changing it marks candidate-bound evidence/jobs stale
addEvidence({..., kind, ref, ok=true, summary?, candidate?})     candidate defaults to the current candidate ('' = unbound)
addRoleEvidence({..., role, scope, kind, ref, ok?, summary?})     a role's scoped evidence -> st.roleEvidence only (never Director state)
startJob({..., jobId, kind, candidate?, key?, hostId?, blocks?, deadlineMs?, owner?, now?}) -> {ok, reason?, attempt}
     jobs are identified by kind+candidate+key (key separates independent jobs of one kind). Refuses while owner
     STOP is active, a job with that identity is running, or one timed out without an endJob (the deadline is
     not proof the worker stopped: reconcile it first). hostId = the host-issued task/agent id; blocks = the
     next action that depends on this job.
endJob({..., jobId, outcome, ref?})   outcome: success|failure|timeout|cancelled — applied once; a late result after
     a derived timeout is still applied (the stored job is running until endJob), a second endJob is ignored.
intendMutation({..., id, action, target?}) / confirmMutation({..., id, outcome, ref?})
     side effects (commit/tag/publish/upload) are recorded as intent BEFORE execution and receipt AFTER. An intent
     without a receipt is UNKNOWN: nextStep demands reconciliation against the real target, never a replay.
     intendMutation refuses on owner STOP, an effect the owner's prompts forbid, an unreconciled intent, or an already-succeeded id (no replay). Intent and
     receipt are keyed on id+attempt (racing duplicates collapse to one); the intent records the candidate it was made
     on and, for a session caller, its producer {session, generation?} (receipt: receiptBy).
recordDecision({..., id, decision, scope?, rejected?, taskId?, reqId?, candidate?})   scoped decisions incl. rejected (binds the task revision)
decisionValidity({projectRoot, missionId, decisionScope?}) -> [{id, valid, reasons}]   stale after candidate / task-revision / requirement change
     experiments; bound to the task/requirement it serves and the candidate it was made on (default: current), so a
     later candidate change marks it stale (read-time) instead of silently reusing it.
recordRelease({..., version, tag?, gitHead?, gitTags?, integrity?, candidate?, verifiedRef?, consumerRef?})   idempotent per version+tag;
     gitHead/gitTags = Git commit and the tags pointing at it (source provenance of the released candidate)
     verifiedRef = post-publish verification evidence (artifact matches the qualified candidate)
grantRelease({..., action, version, candidate?, by?, channel?})  V5-14 candidate-bound grant (evidence kind
     'release-grant', ref '<action>@<version>' = latest channel, '<action>@<version>#<channel>' = that dist-tag only).
     Required only when the plan's releaseGates name 'release-grant'; a grant for another version, action, channel or
     candidate never authorizes this one. An identical standing grant is reused ({ok, reused}), not recorded twice.
releaseAuthority(state, {action?, version, candidate?, channel?}) -> {reuse, grant, differs[]}   exact-match reuse
setPlan exclusions[]/effects[]   side effects the task must not / may cause; intendMutation and guardCommand refuse the rest
proposeExpansion({..., id, title, evidence?, modules?, value?, scope?}) / decideExpansion({..., id, decision})
     V5-15 optional broader work found mid-task. A proposal never enters milestones, nextStep or closure (the
     accepted scope is not held open); only an owner 'accepted' decision appends it as milestone 'x-<id>'.
suspend({..., reason})   honest suspended state when the host stops with work left; cleared by the next plan event
setNext({..., action, verified?, result?})                       last verified action + next eligible action. When
     `verified` is given and a Next was recorded before, a trace entry links that recorded Next to the action actually
     executed and its result (ok|fail; default ok; result without verified = invalid-result; pre-5.2.33 events
     without a result show 'unknown'): st.trace (newest last, capped 20). G22-H019 — no hook involved.
setPlanBlocker({..., id, cause, prerequisite, milestone?}) / clearPlanBlocker({..., id})
     a milestone-scoped blocker parks only that milestone; independent milestones keep running
readPlan(projectRoot, missionId, {now?}) -> state | null
nextStep(state) -> {kind:'stopped'|'blocked'|'await-job'|'recover-job'|'action'|'milestone'|'complete', ...}
     await-job carries ready:{milestone, action} when every running job gates a named milestone (blocks = id) and
     another open milestone provably does not depend on them: its declared `after` ids are all done, or (no `after`)
     it comes before every waiting milestone in plan order. Independence is never guessed from "no job names it".
publishDecision(state, {version, registryVersion?, requiredEvidence?}) ->
     {decision:'already-published'|'published-unverified'|'stopped'|'eligible'|'not-eligible', missing[]}
     Evidence kinds come from the plan's releaseGates (default release-verify + review). The review evidence must be
     the receipt the project's real publish guard accepts (observed model, independence, candidate binding) — an
     advisor opinion is not a receipt.
reconcile(state, {candidate?, registryVersion?, version?, liveJobIds?, head?, destination?}) -> {mismatches[], actions[]}
     destination (V5-01/02:452) = {cwd, packageName?, git?, registry?} — when bound (the CLI binds
     destinationFromProject(projectRoot)), uncertain operations are reconciled against the ACTUAL
     destination state before any repeat is advised: a tag intent is probed with the real git binary,
     a publish intent and the release record are probed with `npm view`; the mismatch names what the
     destination shows and the action follows it (confirm success / confirm absent) instead of a blind
     repeat. Without a destination the text is unchanged.
renderPlan(state, maxChars=900) -> string
```
