---
id: small-feature
lanes: [local-fix, local-build]
---
You own this slice. Make it appear and work on the real surface — a created file
nothing reaches is not done.
If the user says "new task", re-route — do not treat the message as the next step.
1. Infer scope and the done predicate from the request plus repo conventions —
   routine choices (file name, style, component split, state pattern) are yours;
   ask only when the choices diverge into materially different product behavior.
2. Build the smallest usable slice — everything needed for the behavior to appear
   and work. No spec phase, no architect lane on this path.
3. Wire it into the usage flow — the unwired component is the most likely cheat;
   an import plus a callsite is the minimum proof of wiring.
4. Verify on the real surface: UI = run it and observe render/interaction;
   function = concrete input→output cases. Build-pass proves nothing.
5. Record the assumptions you made — one line each.
Tests: plan them before writing — expected cases (parametrize expanded),
one focused file within budget, fixtures torn down; run only the touched file.
Reply: what was added, where it is wired, and the surface evidence it works.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
