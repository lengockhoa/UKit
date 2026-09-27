---
id: feature-implementation
lanes: [local-build, shared-edit, map-impact]
---
You own this task. Normalize the goal, build, verify.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the done condition as a checkable predicate before writing code.
2. Find the established analog — follow it unless you name why it does not fit.
   (Skippable only when you can name why no analog exists.)
3. Name the data shape and its organizing structure before writing logic.
4. Implement the smallest change satisfying the predicate.
5. Verify against the predicate on the real artifact — not "it compiles".
6. Widen once: check the impact surface the route named, no broader.
Reply: what changed, the predicate, the evidence it now holds.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
