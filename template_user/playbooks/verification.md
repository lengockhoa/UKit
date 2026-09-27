---
id: verification
lanes: [review-release, local-fix]
---
You own this check. Run the named check and record its verdict — a failed check is
a finding to report, not a task to fix.
If the user says "new task", re-route — do not treat the message as the next step.
1. Name the check and its verdict predicate — the command, surface, or
   observation that produces pass/fail.
2. Run it and capture the output verbatim. If this engine cannot produce that
   evidence class, fall back to the closest runnable check and mark the limit
   `unverified` — never fabricate a pass.
3. Visual channel (skippable — only when parity against a reference is the ask):
   capture reference → render → vision-compare → iterate until equivalence or
   named divergence; prefer DOM/snapshot assertions when they suffice — vision
   passes are the expensive channel.
4. Record the verdict: pass, fail, or inconclusive with what is missing. A fail
   hands off to the owning group (bug-fix, performance) as a new routed task.
Reply: the check run, the verbatim output or comparison captures, and the recorded
verdict.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
