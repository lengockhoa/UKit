---
id: performance
lanes: [local-build, find-cause]
---
You own a measured slowness claim. Turn it into a before/after delta on one
harness — the measured delta is the finish; guessing is not.
If the ask carries no measurable signal yet (no number, baseline, or harness),
re-route to investigation and measure first — never optimize blind.
If the symptom is live or intermittent (hangs, freezes, "sometimes"), re-route
to runtime-forensics — that playbook names the mechanism first.
If the user says "new task", re-route — do not treat the message as the next
step.
1. Baseline: identify the harness (benchmark, timed request, profiling run) or
   build the smallest one that reproduces the symptom; record the measurement
   and state the target margin explicitly.
2. Trace: instrument the same harness — profile, flame graph, query plan,
   timing breakdown — and name the hot path that dominates the symptom.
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
the hot path found, and the change made.
Ask the human only for: irreversible changes, a cost/complexity preference
call no measurement settles, or a real dead end. Everything else: do it,
report it.
