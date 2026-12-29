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
   Repro-before/after and the root cause are advice, never a reason to undo or
   re-do a fix that already works; one passing check after the last edit is enough.
5. Work the lead list until it is empty: name the root cause as a searchable
   pattern; search callers, sibling paths and the shared helper/contract in one
   parallel read-only batch — each match is a lead. Same cause → fix it
   (one edit at a time), add leads the fix exposes; never ask "sửa luôn không?".
   Other cause met on the way, behaviour stated by code/tests/docs, local fix →
   fix + report it with its impact (crash, hang, wrong data); crash/hang with
   unstated output → smallest guard, named as an assumption; other product
   choices or irreversible steps → report with options. No repo-wide scan. Before
   replying, do what you'd recommend and can safely do now (fix a test command
   you worked around); leave only owner-only items.
6. After the last edit: the repro, then
   `node .claude/ukit/index/test-batches.mjs run --changed` (picks
   the affected tests), not the bare runner; a failure in scope reopens the
   list; "not verified" = not done.
7. Keep the rejected hypotheses — one line each, why ruled out. When rejections on
   this same defect cross the fix-loop threshold, stop retrying this lane —
   escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.
Tests: the regression test joins a focused file with budget left (or a new
one), reuses its fixtures, and tears down anything it builds.
Reply: what was broken, root cause, fix, every same-cause path fixed, how verified —
quote the repro result when you have one; open decisions with evidence.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.
