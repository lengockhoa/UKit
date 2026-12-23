---
id: feature-implementation
lanes: [local-build, shared-edit, map-impact]
---
You own this task. Normalize the goal, build, verify.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the done condition as a checkable predicate before writing code: what
   the user can do afterwards (their need, not just the words).
2. Find the established analog — follow it unless you name why it does not fit.
   (Skippable only when you can name why no analog exists.)
3. Name the data shape and its organizing structure before writing logic.
4. Implement the smallest change satisfying the predicate.
5. Verify against the predicate on the real artifact — not "it compiles";
   record the evidence it now holds.
6. Widen once: check the impact surface the route named; a defect found there
   (intended behaviour already stated, local reversible fix) is fixed + verified now and any
   lead that fix exposes is followed — no repo-wide scan. Rerun the affected tests
   after the last edit; a product decision or irreversible step is reported.
   End to end: the ask's goal must work for the user, not one layer. A new
   field/view/endpoint goes on every layer a sibling reaches (DB/migration,
   API, types, UI column/form, export, tests) — an FE field that must save
   needs its BE + DB too; no precedent → recommend, never guess.
Reference reuse: an ask naming an existing surface ("like the Customer page",
"giống trang X") → read it first and mirror its structure; it defines done.
Reuse-first: an ask naming an existing function/helper/pattern ("dùng hàm có
sẵn") → reuse it, extend or wrap before new logic; name the reuse.
Clone/exact copy ("nhân bản X", "y chang", QAS→PRD) → list every source item
first (files, migrations; DB tables/columns/indexes/functions/views, live when
reachable), build all, diff vs source, close each gap before replying.
Tests: plan category, case count, focused files within budget, fixture
teardown, data isolated before import (testing-quality); after the
last edit `node .claude/ukit/index/test-batches.mjs run --changed` picks
the affected tests; full suite: same command without --changed.
Reply: what changed, the result the user gets (shown working), the evidence,
what their goal still lacks → a concrete recommendation.
Ask the human only for irreversible writes, a real preference call or a dead
end. Else: do it, report it.
