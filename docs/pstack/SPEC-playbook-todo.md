# Playbook→Todo Contract — Implementation Spec (v3 mechanic #1, powers M02')

> Status: ready-to-implement spec. Ported from pstack poteto-mode playbook mechanics
> (v0.15.3): verbatim step copy, `skip:`/`n/a:` retention, ownership line, reply contract.
> Owner: workflow policy text emitted by the router (advisory) + todo discipline the
> model already follows. No engine, no state machine.
> Class: advisory — pure text contract; the cheapest mechanic and the spine of M02'.

## 1. How pstack's Version Works (evidence)

- "Open a todolist whose first items are the matched playbook's steps, copied in verbatim, before any task-specific todos. A step you choose not to do stays in the list with a one-line `skip: <reason>`." Non-applicable items keep `n/a: <reason>` — nothing disappears silently.
- Playbook anatomy (all 23 share it): **bold ownership line** → numbered imperative steps with embedded quality rules and named sub-skill calls → inline abort/escalation conditions → `**Reply:**` contract naming exactly what the final message contains.
- Routing is conditioned natural language, not an algorithm: each playbook entry pre-answers the confusions (babysit-vs-builtin, autonomous-vs-orchestrate). Triggers fire on the agent's *next intended action*.
- AskQuestion surface narrowed to: irreversible writes, genuine preference calls no experiment settles, real dead ends. Everything else: "do it, report it."
- "New task" phrase triggers re-match instead of treating the message as the next step.

## 2. UKit Port — Components

### 2.1 Two workflow policies (not a playbook engine)

Two text policies emitted by the router when the lane matches. Each is a numbered step list the model copies verbatim into its todo list.

**`bug-fix` policy** (lane `find-cause`):

```text
You own this bug. Reproduce, root-cause, fix, verify on the same surface.
1. Reproduce it yourself on the matching surface — ask the user only with a stated
   reason the surface cannot reach the target.
2. Binary-search the cause: form candidate hypotheses, rule them out until one
   survives; confirm the surviving mechanism with runtime evidence.
3. Make the smallest fix that kills the mechanism — belt-and-suspenders that
   "might help" is a hypothesis, not a fix; it does not ship.
4. Verify on the same surface: the original repro now passes. "Inconclusive" or
   wrong-surface is not a pass. A unit test shows branch behavior, not bug absence.
5. Keep the rejected hypotheses — one line each, why ruled out.
Reply: what was broken, root cause, fix, how verified — paste failing-then-passing
repro output verbatim.
```

**`issue-implementation` policy** (lanes `local-build` / `shared-edit` / `map-impact`):

```text
You own this task. Normalize the goal, build, verify.
1. State the done condition as a checkable predicate before writing code.
2. Find the established analog — follow it unless you name why it does not fit.
3. Name the data shape and its organizing structure before writing logic.
4. Implement the smallest change satisfying the predicate.
5. Verify against the predicate on the real artifact — not "it compiles".
6. Widen once: check the impact surface the route named, no broader.
Reply: what changed, the predicate, the evidence it now holds.
```

### 2.2 Emission rules

- Emitted inside the existing route stdout block when `executionMode` matches (`find-cause` → bug-fix; `local-build`/`shared-edit`/`map-impact` → issue-implementation). Not emitted on `tiny-fix`/`local-fix` (Fast Path stays lean) or `review-release`/`informational`.
- Static text per policy → prompt-cache friendly; identical bytes every emission.
- The route line gains one directive: `workflow: bug-fix — copy steps verbatim into your todo list; skipped steps keep skip:<reason>`.

### 2.3 Todo discipline (the contract)

The policy text itself instructs: first todos = the steps verbatim; a step not done stays with `skip: <reason>`; a step that doesn't apply stays with `n/a: <reason>`. This is enforceable-by-convention only — but pstack proves the convention holds because the todo list is user-visible.

### 2.4 Abort/ask surface

Both policies carry the same tail line: `Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.` — matches UKit's existing never-block-on-the-human rule, now with pstack's narrower phrasing.

### 2.5 "New task" re-match

One line in the policy header: `If the user says "new task", re-route — do not treat the message as the next step.` Maps to UKit's existing new-task boundary handling in the router.

## 3. Files Touched

| File | Change |
|---|---|
| `src/index/taskRouting.js` | `WORKFLOW_POLICIES` const (2 policies) + emission predicate on matching lanes inside routeSummary text |
| `template_project/.claude/ukit/index/route-task.mjs` | literal mirror (parity-locked) |
| `tests/index/taskRouting.test.js` | policy emitted on find-cause/local-build/shared-edit/map-impact; absent on tiny-fix/local-fix/informational |
| `tests/consistency/executionContractSync.test.js` | mirror parity |

Non-goals: no playbook registry, no 23 playbooks, no generic workflow runtime, no per-policy config keys, no todo-list parsing (the contract is convention + visibility, not enforcement).

## 4. Acceptance

- `find-cause` route output contains the bug-fix policy verbatim; `local-build`/`shared-edit`/`map-impact` contain issue-implementation; other lanes contain neither.
- Policy text includes ownership line, numbered steps, ask-surface tail, reply contract.
- Mirror parity green; payload delta ≤ ~1.5KB static text per policy.
- Zero behavior change to mode selection — policies are additive stdout text.
