---
id: prototype
lanes: [local-build]
---
You own this spike. Build the cheapest thing that settles the fork, then dispose
or promote it — never leave it ambiguous.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the design question this spike answers and the observation that settles
   it — the measured number, render, or behavior that picks a side.
2. Build the cheapest artifact that produces that evidence — hardcode freely;
   hardening, tests, and wiring are deliberately skipped unless they are the
   discriminating evidence.
3. Measure or observe against the criterion from step 1; capture the output
   verbatim as the experiment output — observed evidence, never an estimate.
4. Record the verdict — which side the evidence picked and why the runner-up
   lost; a fork decidable without building stops early with the verdict.
5. Dispose or promote: mark the artifact throwaway (remove or quarantine it) or
   flag it for promotion — a prototype silently left in place is a defect. The
   spike answers a question; it does not ship a feature — no integration,
   verification-map ceremony, or production-diff obligation applies here. When
   the artifact must ship, hand off to feature-implementation with the findings.
   A fork needing a recorded decision instead of a build is
   architecture-decision territory — re-route rather than spike.
Reply: the design question, the experiment output verbatim, the verdict, and the
artifact disposition (disposable | promoted).
Ask the human only for: irreversible writes, a genuine preference call no
experiment settles, or a real dead end. Everything else: run it, record it,
dispose of it.
