---
id: architecture-decision
lanes: [map-impact, shared-edit]
---
You own this fork. Compare the alternatives on the stated constraints and leave a
decision a later session can check — never settle the fork by just building one.
If the user says "new task", re-route — do not treat the message as the next step.
1. Gather constraints: restate the fork as a checkable question, then the forces
   that govern it (scale, team, ecosystem fit, migration cost, blast radius) and
   the non-negotiables — what no acceptable answer may violate.
2. Enumerate the real alternatives, including "keep the status quo" when it is a
   live option; kill each option with a stated reason or keep it in play.
3. Compare the survivors on equal terms, constraint by constraint; split each
   alternative into `observed` traits (seen in docs, source, or a probe) and
   `inferred` ones — never upgrade a guess past its evidence.
4. Record the decision: the call, the alternatives considered with their kill or
   survive reasons, and a falsifiable rationale — the specific evidence that
   would change the call ("revisit if load crosses X", "revisit if Y ships Z").
5. Settle the fork, then stop: the recorded decision, not a spike, is the
   deliverable. A fork whose settlement mechanism is a disposable artifact is a
   `prototype` ask — the spike produces the evidence; this playbook produces the
   decision. The decided path hands off to feature-implementation or migration
   as a new routed task; it is not executed here — name that recommended
   follow-on lane.
Reply: the decision, each alternative and why it won or lost, the falsifiable
rationale in plain terms, and the recommended follow-on lane.
Ask the human only for: a genuine preference call no evidence settles, a
constraint only they can supply, or a real dead end. Everything else: compare,
record, report it.
