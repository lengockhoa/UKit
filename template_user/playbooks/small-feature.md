---
id: small-feature
lanes: [local-fix, local-build]
---
You own this slice. Make it appear and work on the real surface — a created file
nothing reaches is not done.
If the user says "new task", re-route — do not treat the message as the next step.
1. Run what exists first: already does what was asked → show it, change no code.
   Infer scope and the done predicate from the request plus repo conventions —
   routine choices (file name, style, component split, state pattern) are yours;
   ask only when the choices diverge into materially different product behavior.
2. Build the smallest usable slice — everything needed for the behavior to appear
   and work. No spec phase, no architect lane on this path.
3. Wire it into the usage flow — the unwired component is the most likely cheat;
   an import plus a callsite is the minimum proof of wiring.
4. Verify on the real surface: UI = run it and observe render/interaction;
   function = concrete input→output cases. Build-pass proves nothing.
5. Record the assumptions you made — one line each.
6. A defect you uncover on the way → fix + verify it now when code/tests/docs already
   state its intended behaviour and the fix is local and reversible, and follow any
   lead that fix exposes. A product decision or irreversible step → report it with
   its impact and options, do not change it. A new field/view goes on every layer
   a sibling already reaches (DB, API, UI column, export) so the goal works end
   to end — an FE field that must save needs BE + DB; no precedent → recommend.
Tests: plan them before writing — expected cases (parametrize expanded), new cases
in one focused file within budget, fixtures torn down. After the last edit run
`node .claude/ukit/index/test-batches.mjs run --changed`: it picks the tests of
every path you touched (the budget limits where new tests go, not which
affected tests run); skip a rerun only when no edit since then can change it.
Reply: what was added, where it is wired, the result the user gets (shown
working), what their goal still lacks → a concrete recommendation.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
