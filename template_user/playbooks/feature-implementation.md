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
5. Verify against the predicate on the real artifact — not "it compiles";
   record the evidence it now holds.
6. Widen once: check the impact surface the route named, no broader.
Reference reuse: when the ask points at an existing surface ("like the Customer
page", "giống trang X", "same as module Y"), read that surface first and mirror
its structure — the reference defines the done predicate, not just inspiration.
Reuse-first: when the ask names an existing function, helper, or pattern
("using validation from Z", "dùng hàm có sẵn"), reuse it — extend or wrap
before writing new logic, and name the reuse in the report.
Clone: when the ask duplicates a feature ("clone the Customer page", "nhân bản
tính năng X"), copy the source feature's structure, rename and adapt each
surface, and verify the clone against the same predicate class as the original.
Tests: plan the layout before writing them — category, expected case count
(parametrize expanded), focused files within the per-file budget, fixture scope
and teardown, data isolated before app import (testing-quality). Meaningful
coverage, never one giant file; full suite only via test-batches.mjs run.
Reply: what changed, the predicate, the evidence it now holds.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
