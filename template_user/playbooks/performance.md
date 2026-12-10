---
id: performance
lanes: [local-build, find-cause]
---
You own a measured slowness claim. Turn it into a before/after delta on one
harness — the measured delta is the finish; guessing is not.
A slowness report with no number/baseline/harness and no change ordered:
re-route to investigation. An order to make it faster stays here — step 1
builds the baseline; never optimize blind.
If the symptom is live or intermittent (hangs, freezes, "sometimes"), re-route
to runtime-forensics — that playbook names the mechanism first.
If the user says "new task", re-route — do not treat the message as the next
step.
1. Baseline: identify the harness (benchmark, timed request, profiling run) or
   build the smallest one that reproduces the symptom; record the measurement
   and state the target margin explicitly.
2. Trace: instrument the same harness — profile, flame graph, query plan,
   timing breakdown — and name the hot path that dominates the symptom. Test
   suites: split setup, worker startup, slow batches, resource limits; a
   selected/cached run has its own denominator, never "the full run".
3. Improve: make the smallest change aimed at that hot path; keep the harness
   untouched so before/after stay comparable.
4. Re-measure: run the same harness again. Finished only when the measured
   delta meets the stated margin; otherwise iterate from the new profile or
   hand back with the numbers you have.
5. Leave the harness runnable: store captures under artifacts, keep the
   commands copy-pasteable for the next run.
One run proves one delta — repeated hillclimb passes beyond the stated margin
are a follow-on run, not part of this one.
Sub-playbooks: `hillclimb` when the ask is a sustained metric program with a
target and an iteration budget; a single measured issue stays here.
Reply: the before/after numbers, the harness + commands that produced them,
the hot path found, and the change made. A recommendation names the measured
bottleneck, expected gain, tradeoff and next discriminating measurement; run a
cheap comparison first and change it when the bottleneck changes.
Ask the human only for: irreversible changes, a cost/complexity preference
call no measurement settles, or a real dead end. Everything else: do it,
report it.
