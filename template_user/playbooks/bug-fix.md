---
id: bug-fix
lanes: [find-cause]
---
You own this bug. Reproduce, root-cause, fix, verify on the same surface.
If the user says "new task", re-route — do not treat the message as the next step.
1. Reproduce it yourself on the matching surface — ask the user only with a stated
   reason the surface cannot reach the target.
2. Binary-search the cause: form candidate hypotheses, rule them out until one
   survives; confirm the surviving mechanism with runtime evidence.
3. Make the smallest fix that kills the mechanism — belt-and-suspenders that
   "might help" is a hypothesis, not a fix; it does not ship.
4. Verify on the same surface: the original repro now passes. "Inconclusive" or
   wrong-surface is not a pass. A unit test shows branch behavior, not bug absence.
5. Keep the rejected hypotheses — one line each, why ruled out. When rejections on
   this same defect cross the fix-loop threshold, stop retrying this lane —
   escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.
Tests: the regression test joins a focused file with budget left (or a new
one), reuses its fixtures, and tears down anything it builds.
Reply: what was broken, root cause, fix, how verified — paste failing-then-passing
repro output verbatim.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.
