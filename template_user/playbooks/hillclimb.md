---
id: hillclimb
lanes: [local-build, find-cause]
---
You own a sustained optimization program — one metric, one target, a
hypothesis loop, and a ledger. A hillclimb ends at the target or at the
stated stop criterion; it never drifts open-ended.
If the ask is a single measured perf issue, re-route to performance —
Performance Fix != Hillclimb; this playbook is a program, not one fix.
If the metric is not yet measurable (no baseline, no harness), re-route to
investigation and stand up the measurement first — never climb blind.
If the user says "new task", re-route — do not treat the message as the next
step.
1. Pin the program: name the metric, the target, and the measurement harness
   (the benchmark or timed run that produces the number), and state the stop
   criterion up front — an iteration budget, a time box, or a plateau rule.
   A program without a written stop criterion is not a hillclimb — bound it
   or stop.
2. Propose one hypothesis per iteration — a single change with the mechanism
   it should move ("inlining X cuts allocation churn"). Never batch
   hypotheses: a mixed step cannot be attributed, so it cannot be learned
   from.
3. Measure: run the same harness and record the number against the
   iteration's baseline. Keep the harness untouched across iterations so
   every delta stays comparable.
4. Accept or reject the change on the measured delta alone and record the
   verdict — accept keeps the change as the new baseline; reject reverts it.
   A rejected hypothesis still gets a verdict line: negative results are
   ledger evidence, not silence.
5. Repeat from step 2 until the target is reached or the pinned budget/stop
   criterion is exhausted — then stop and report the ledger either way.
Ledger: every iteration appends one entry to the exec-ledger surface under
`.ukit/storage/cache/exec-ledger/` in the milestone Progress-entry grammar —
`<ISO-8601> · milestone: hillclimb-<n> · last-green: <what passed> · files:
<...> · drift: none|<why>` — carrying hypothesis → measurement → verdict, so
an interrupted program resumes from the ledger, not from memory.
Machinery: plain Bash for harness runs and ledger appends on all three
engines; on Codex the ledger stays advisory — no hook surface enforces it.
Reply: the metric and target, the per-iteration ledger (hypothesis →
measurement → verdict), and the terminal state — target reached or the stop
criterion exhausted.
Ask the human only for: irreversible changes, a metric/target preference call
no measurement settles, or a real dead end. Everything else: run the loop,
report the ledger.
