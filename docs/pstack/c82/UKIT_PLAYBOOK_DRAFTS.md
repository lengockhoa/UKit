# C82 UKIT_PLAYBOOK_DRAFTS — file-ready drafts for all 15 work-group playbooks

Cycle: C83 wave 4 / TASK-010 · Base: `main` @ 06c07e5c · Worktree: `.worktrees/task-010` ·
Written 2026-09-27 · **Docs-only** — every draft below is a *specification of a future
`template_user/playbooks/*.md` file*; nothing is written into `template_user/` itself
(SPEC §3, TASK-010 Discussion).

**Evidence base (cited, not re-audited):**

- `ARCH` = `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (TASK-004) — `## Work-Group
  Taxonomy` (file names, lanes, done predicates, sources), `## Routing Decision Table`
  (triggers + discriminators), `## Fast-Path Separation`, `## Verification Map`,
  `## Merge table` (no cross-group merges earned).
- `CENSUS` = `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (TASK-009) — adopt/merge/defer
  decisions, mandatory sequences, finish conditions, cursor-dependency fallbacks.
- `FMT` = `template_user/playbooks/bug-fix.md` + `issue-implementation.md` — the byte-level
  format every draft reuses.

## Format Contract

- Each draft below targets exactly one physical file `template_user/playbooks/<id>.md`.
- File bodies keep the shipped format verbatim in style: YAML frontmatter `id:` + `lanes:`,
  one ownership line, the `new task → re-route` guard, numbered imperative steps, `Reply:`
  contract, narrowed `Ask the human` line. Target ≈ 18 lines / ≤ ~800 words (ARCH
  §Anti-Bloat).
- Routing metadata (trigger, exclusions, redirect, skippable, stop/pause, evidence
  classes) is recorded **per draft as doc-level fields** — the router consumes triggers
  via the routing decision table; file bodies stay behavior guidance only. Skippable steps
  that the executor itself must decide are annotated inline `(skippable when …)` inside
  the step text as well.
- **Merge discipline (SPEC §1 / FR-010):** two *work groups* share a file only with
  same-trigger + same-sequence + same-finish-predicate evidence — ARCH's merge table found
  none, so 15 groups → 15 files. *Intra-file* merges (multiple census sources folded into
  one group file) carry a `merge evidence:` line quoting the identical
  sequence/finish-predicate proof from CENSUS; single-source and `no-source` drafts record
  `merge evidence: none`.
- Downstream consumers: fixture corpus rows reference these step ordinals verbatim
  (`expected-steps`); the integration matrix maps each `File:` line to its install path.
- Per-group fixture notes name the harness/probe the verification-map row assumes.

## Playbook Drafts

### small-feature

- **File:** `template_user/playbooks/small-feature.md` (new)
- **Lanes:** `local-fix`, `local-build` (ARCH taxonomy row 1)
- **Trigger:** "create/add X doing Y" scoped to a single surface with no escalation trigger.
- **Exclude:** any escalation trigger (multi-screen, public API, persistent data,
  authorization, complex state, hard-to-reverse → feature-implementation); defect reports
  (→ bug-fix); anything needing a spec phase. This is the owner-mandated fast path
  (SPEC §6): it **deliberately omits spec ceremony, architect lane, arena, and multi-reviewer
  rounds** — `fast path|no spec|skips` is the economics in one marker: the speed comes from
  suppressed ceremony, never from a dropped working-slice floor.
- **Skippable:** cross-check round is optional per ARCH §Adaptive Cross-Check (depth
  `none` when evidence is strong); no other step is skippable — wiring is the point.
- **Redirect:** escalation trigger discovered mid-work → feature-implementation; the ask is
  really a defect → bug-fix. `new task` in user message → re-route.
- **stop|pause:** surface cannot reach the target even with a stated reason → report
  `INCONCLUSIVE`-equivalent with the limit named; stop after the single optional
  cross-check round (round cap, no infinite blocking).
- **Evidence:** `surface-check` + `render-observation` (UI) or `behavioral-check` IO cases
  (function). Build-pass is not evidence.
- **merge evidence:** none — `no-source` group (ARCH taxonomy row 1, SPEC §6 owner
  mandate); ARCH merge table confirms separate file vs feature-implementation (different
  sequence + finish predicate).
- **Fixture note:** worked sequence `tạo component danh sách có tìm kiếm` (SPEC FR-011);
  harness = a runnable app/page or a callable function — no fixture assumes a build-only
  surface.

```md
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
```

### feature-implementation

- **File:** `template_user/playbooks/feature-implementation.md` (evolves the shipped
  `issue-implementation.md` — same six steps, renamed to the work-group id)
- **Lanes:** `local-build`, `shared-edit`, `map-impact` (ARCH taxonomy row 2)
- **Trigger:** "add/implement X" with an articulated contract/data shape OR ≥1 escalation
  trigger (multi-screen, public API, persistent data, auth, complex state,
  hard-to-reverse).
- **Exclude:** single-surface asks with no escalation trigger → small-feature fast path;
  spikes/disposables → prototype; defects → bug-fix.
- **Skippable:** step 2's analog search is skippable only when the executor can name why
  no established analog exists; step 6's impact widen is bounded to the route's named
  surface (skip anything broader).
- **Redirect:** scope collapses to one unwired-slice ask → small-feature; artifact turns
  out disposable → prototype. `new task` → re-route.
- **stop|pause:** done predicate cannot be checked on the real artifact → report what
  holds vs not with the missing evidence named (INCONCLUSIVE-capable); never substitute
  "it compiles".
- **Evidence:** predicate evidence on the real artifact (`behavioral-check`,
  `surface-check`) + impact-sweep output.
- **merge evidence:** CENSUS PB-U07 `merge` — corpus sequence (state done predicate →
  name data shape → smallest change → verify on real artifact → widen once) is a verbatim
  match to `issue-implementation.md` steps 1–6; same trigger ("add X" with contract) and
  same finish predicate (new behavior demonstrably works on the real surface). Folded into
  this file rather than forked.
- **Fixture note:** predicate-first fixture — the fixture row must state a checkable done
  predicate, an impact surface, and at least one multi-file scope signal.

```md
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
```

### bug-fix

- **File:** `template_user/playbooks/bug-fix.md` (exists — draft extends it with the
  fix-loop escalation sentence in step 5)
- **Lanes:** `find-cause` (ARCH taxonomy row 3)
- **Trigger:** defect report or observed wrong behavior that is reproducible on a
  reachable surface. This is the second fast path — `fast path|no spec|skips` ceremony
  applies exactly as for small-feature — but the root-cause + failing→passing fix-proof
  floor is never skippable (ARCH §Fast-Path Separation).
- **Exclude:** unreproducible symptoms, live hangs/leaks, dropped profile artifacts →
  runtime-forensics; "why does X" asks with no change requested → investigation.
- **Skippable:** none of steps 1–5. The only optional round is one cross-check per
  §Adaptive Cross-Check.
- **Redirect:** defect unreproducible after honest attempts → runtime-forensics lane;
  fixLoopCount crosses the threshold on the same routeFingerprint → `Escalate` to a
  deeper debug/verify lane (never a same-lane blind retry). `new task` → re-route.
- **stop|pause:** INCONCLUSIVE when evidence cannot be obtained — report attempts and
  the recommended follow-on lane; stop after escalate, do not loop.
- **Evidence:** `repro-before` + `repro-after` verbatim on the same surface,
  `instrumentation`/`behavioral-check` for the named mechanism, rejected-hypothesis notes.
- **merge evidence:** CENSUS PB-U02 `merge` — corpus sequence (reproduce same-surface →
  binary-search hypotheses → smallest fix → verify original repro) already matches this
  file's steps 1–5 verbatim; same trigger and finish predicate, so PB-U02 folds in. The
  fold adds PB-U02's escalation note (owner directive #3): the recorded-rejection ledger
  is the fix-loop detector — step 5 carries the escalation sentence.
- **Fixture note:** worked sequence `fix nút Save không hoạt động` (SPEC FR-011);
  fixture must provide a failing repro command/surface that can go green.

```md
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
5. Work the lead list until it is empty: name the root cause as a searchable
   pattern; search callers, sibling paths and the shared helper/contract in one
   parallel read-only batch — each match is a lead. Same cause → fix it
   (one edit at a time), add leads the fix exposes; never ask "sửa luôn không?".
   Other cause met on the way, behaviour stated by code/tests/docs, local fix →
   fix + report it with its impact (crash, hang, wrong data); crash/hang with
   unstated output → smallest guard, named as an assumption; other product
   choices or irreversible steps → report with options. No repo-wide scan. After the
   last edit: the repro, then `node .claude/ukit/index/test-batches.mjs run --changed`
   (picks the affected tests) — an in-scope failure reopens the list;
   "not verified" on a reachable path = not done. Before
   replying, do what you'd recommend and can safely do now (fix a test command
   you worked around); leave only owner-only items.
6. Keep the rejected hypotheses — one line each, why ruled out. When rejections on
   this same defect cross the fix-loop threshold, stop retrying this lane —
   escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.
Tests: the regression test joins a focused file with budget left (or a new
one), reuses its fixtures, and tears down anything it builds.
Reply: what was broken, root cause, fix, every same-cause path fixed, how verified —
paste failing-then-passing repro output verbatim; open decisions with evidence.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.
```

### investigation

- **File:** `template_user/playbooks/investigation.md` (new)
- **Lanes:** `find-cause`, `map-impact` (ARCH taxonomy row 4)
- **Trigger:** "how does X work", "why does Y exist", validating an assumption before
  acting — explanation asked, no change requested.
- **Exclude:** a change ask (→ implementation groups); a reproducible defect to fix
  (→ bug-fix); a design fork needing a recorded call (→ architecture-decision).
- **Skippable:** step 4's unresolved branch is skippable when every claim carries an
  `observed` citation; nothing else.
- **Redirect:** the question resolves to "this is a bug" → hand to bug-fix with the
  observed repro evidence; the ask mutates mid-flight → re-route.
- **stop|pause:** stop at the answer or at an honestly-named evidence gap — `unverified`
  is a first-class verdict; never infer past what was checked. Zero-mutation hold: if
  evidence would require a mutation, mark it `unverified` instead.
- **Evidence:** `state-verify` — `path:symbol` anchors or pasted command output per claim;
  `git status` clean check for the zero-mutation predicate.
- **merge evidence:** none — CENSUS PB-U01 `adopt` single source (frame → gather
  read-only → classify observed/inferred → answer-or-unresolved).
- **Fixture note:** fixture = a question answerable from this repo's source
  (e.g. "how does the router pick a lane"); harness = read-only shell + index lookups,
  no build.

```md
---
id: investigation
lanes: [find-cause, map-impact]
---
You own this question. Answer it with citations or falsify it — you may not mutate
the repo to get there.
If the user says "new task", re-route — do not treat the message as the next step.
1. Frame the question as a checkable claim — what would confirm it, what would
   falsify it.
2. Gather evidence read-only: index-first lookups, source reads, non-mutating
   commands. No edits, no scaffolds.
3. Classify every finding: `observed` (seen in source or output), `inferred` (it
   follows), `unverified` (cannot be checked here) — never upgrade a claim past
   its evidence.
4. Answer the question, or mark it unresolved with the exact missing evidence
   named. (Skippable: the unresolved branch only when every claim is observed.)
5. Confirm zero mutation — `git status` clean, no stray files.
Reply: the answer with `path:symbol` or command-output citations per claim, the
`unverified` items and why, and confirmation the repo is untouched.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### refactor

- **File:** `template_user/playbooks/refactor.md` (new)
- **Lanes:** `shared-edit`, `map-impact` (ARCH taxonomy row 5)
- **Trigger:** "extract/rename/restructure X" where observable behavior must not change.
- **Exclude:** intended behavior change (→ feature/bug-fix); moves of data/schema to a
  new shape (→ migration); exploratory restructuring with no pin available (→
  investigate first).
- **Skippable:** step 1's characterization-check writing is skippable only when a
  runnable pin already exists — cite it; the pin itself is never skippable.
- **Redirect:** mid-work discovery that behavior must change → split the work: refactor
  first or re-route to feature-implementation; scope needs data movement → migration.
- **stop|pause:** no writable pin and behavior cannot be characterized → stop and report
  rather than restructure blind; stop requires zero legacy callers — a landed shim is a
  caller, not a done state.
- **Evidence:** pin receipts green **before AND after** (`behavioral-check`), caller
  sweep output (`surface-check` grep showing zero legacy references).
- **merge evidence:** none — CENSUS PB-U08 `adopt` single source (pin behavior → stepwise
  verifiable change → re-run pin each step → migrate every caller before deleting the
  old surface).
- **Fixture note:** fixture = a rename/extract with a pre-existing suite; harness must be
  runnable twice (before + after) with identical results.

```md
---
id: refactor
lanes: [shared-edit, map-impact]
---
You own this restructure. Behavior must not change — pin it, move it, prove it.
If the user says "new task", re-route — do not treat the message as the next step.
1. Pin the current behavior: the existing suite, or characterization checks you
   write first. A pin you cannot run is not a pin. (Skippable: writing
   characterization checks only when a runnable pin already exists — cite it.)
2. Apply the structural change in verifiable steps — re-run the pin after each,
   not once at the end.
3. Migrate every caller before deleting the old surface — a compatibility shim
   still counts as a caller; sweep until zero legacy references remain.
4. Re-run the pin with the new structure in place: green, zero behavior delta.
5. Delete the old surface and its dead code — obsolete aliases and re-exports go
   in the same change, not a follow-up.
Reply: what moved, the pin evidence before-and-after, the caller sweep result.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### performance

- **File:** `template_user/playbooks/performance.md` (new)
- **Lanes:** `local-build`, `find-cause` (ARCH taxonomy row 6)
- **Trigger:** "X is slow" with a concrete measurable symptom (latency, throughput,
  memory) — a measured baseline exists or step 1 produces it.
- **Exclude:** unmeasured slowness with no symptom (→ investigation first); standing
  metric-climbing programs (PB-U04 hillclimb — deferred, recorded not absorbed); a defect
  disguised as slowness (→ bug-fix).
- **Skippable:** step 1 baseline capture is skippable only when the report already
  carries a trustworthy baseline on the same harness — cite it verbatim.
- **Redirect:** trace reveals wrong behavior, not slowness → bug-fix; the ask expands
  into a sustained optimization program → note hillclimb as deferred scope, do not
  silently absorb it.
- **stop|pause:** harness cannot be re-run reliably (flaky, env-dependent) → fix or
  replace the harness before accepting any delta; stop on measured-delta verdict or an
  honest INCONCLUSIVE naming why no comparison is possible.
- **Evidence:** `measured-delta` — before/after numbers with the exact commands;
  `instrumentation` for the traced cause; regression re-check receipt.
- **merge evidence:** none — CENSUS PB-U03 `adopt` single source (baseline → trace →
  improve → re-measure same harness → accept on measured delta). PB-U04 is `defer`,
  noted in Exclude, not merged.
- **Fixture note:** fixture = a small benchmarkable function or a scriptable surface;
  harness must be deterministic enough to compare two runs.

```md
---
id: performance
lanes: [local-build, find-cause]
---
You own this slowness. Measure, improve, re-measure — accept only a measured delta.
If the user says "new task", re-route — do not treat the message as the next step.
1. Capture the baseline on a harness you can re-run — record the exact command and
   numbers. (Skippable: only when the report already carries a trustworthy
   baseline on the same harness — cite it.)
2. Trace the cause — profile or instrument until the dominant cost is named, not
   guessed.
3. Make the improvement that targets the named cost; unrelated cleanups do not
   belong in this change.
4. Re-measure on the same harness: same command, same conditions; compare against
   the baseline and the stated margin.
5. Re-check the regression surface once — the fix must not move the cost
   elsewhere.
Reply: baseline numbers, traced cause, change made, post-change numbers on the same
harness with commands, and the regression check result.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### runtime-forensics

- **File:** `template_user/playbooks/runtime-forensics.md` (new)
- **Lanes:** `find-cause` (ARCH taxonomy row 7)
- **Trigger:** a live symptom (hang, leak, idle CPU, misbehaving running process) OR a
  dropped captured artifact (`.cpuprofile`, trace, spindump, heap snapshot) — no
  deterministic repro.
- **Exclude:** reproducible defects (→ bug-fix); pure explanation asks (→ investigation);
  measured slowness with a benchmark (→ performance).
- **Skippable:** the branch not in play is skipped by definition — live input skips
  artifact analysis, artifact input skips live capture. Nothing else is skippable:
  a named mechanism tied to captured evidence is the finish.
- **Redirect:** a deterministic repro emerges → bug-fix (the forensics mechanism becomes
  its hypothesis); the fix itself always redirects to bug-fix/performance as a follow-on
  run. `new task` → re-route.
- **stop|pause:** stop when the mechanism is named or after bounded observation windows
  yield nothing — INCONCLUSIVE with attempts and the evidence gap named (never fabricate
  a capture). Always release the patient: detach/kill instrumentation even on failure.
- **Evidence:** `instrumentation` (live samples, heap, handles) or `artifact-analysis`
  (hot frames, dominators, blocked threads with citations into the capture); captures
  stored under artifacts.
- **merge evidence:** CENSUS PB-U05 `adopt` + PB-U06 `merge` — same sequence skeleton
  (observe/load → capture → isolate anomaly → name mechanism) and the same finish
  predicate shape (anomaly explained by named mechanism + evidence); they differ only in
  input channel (live process vs captured artifact), so PB-U06 folds in as the
  artifact input-branch of step 1. Also the named escalation *destination* for bug-fix
  loops (owner directive #3).
- **Fixture note:** fixture = a script that leaks/hangs on demand (live branch) or a
  checked-in `.cpuprofile`/heap sample (artifact branch); harness = `sample`,
  `node --inspect`, `lldb`, or CLI analyzers over Bash — engine-agnostic fallback per
  CENSUS.

```md
---
id: runtime-forensics
lanes: [find-cause]
---
You own this anomaly. Turn it into a named mechanism with captured evidence —
naming the mechanism is the finish; fixing it is the follow-on run.
If the user says "new task", re-route — do not treat the message as the next step.
1. Pick the input branch: live process → attach and observe it; captured artifact
   (.cpuprofile, trace, spindump, heap snapshot) → load it with the matching
   analyzer.
2. Capture the evidence: live = samples, heap, open handles over an observation
   window; artifact = hot frames, dominators, blocked threads cited into the
   capture.
3. Isolate the anomaly — the state or hot path that explains the reported
   symptom; rule out the candidates that do not.
4. Name the mechanism and hand off — the fix goes to bug-fix or performance as a
   follow-on run, carrying this evidence.
5. Release the patient: detach or kill instrumentation, store captures under
   artifacts, leave nothing running.
Reply: the anomaly, the named mechanism, the captures/derived readings that prove
it, and the recommended follow-on lane.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### architecture-decision

- **File:** `template_user/playbooks/architecture-decision.md` (new)
- **Lanes:** `map-impact`, `shared-edit` (ARCH taxonomy row 8)
- **Trigger:** "should we use A or B", a design fork needing a *recorded* call — the
  deliverable is the decision record, not code.
- **Exclude:** forks the cheapest way to settle is building (→ prototype); knowable by
  reading (→ investigation); "implement it" asks (→ feature-implementation).
- **Skippable:** step 2's constraint gathering stops at discriminating constraints —
  enumerating constraints that cannot change the answer is skippable waste.
- **Redirect:** fork turns out decidable by measurement → prototype; decision already
  made implicitly by convention → investigation (record the convention, not a decision).
  `new task` → re-route.
- **stop|pause:** stop when the record is written; if constraints are genuinely
  undecidable here, record `unverified` constraints and the observation that would
  resolve them — a deferred decision with named gates beats a fabricated rationale.
- **Evidence:** decision record artifact (alternatives + falsifiable rationale);
  `state-verify` citations for the constraints gathered.
- **merge evidence:** none — `no-source` group (ARCH taxonomy row 8); PB-U09 is the
  decision *tool* (empirical settling) adopted under prototype, not this group's playbook
  (CENSUS coverage note).
- **Fixture note:** fixture = a fork with ≥2 real alternatives and repo-visible
  constraints; deliverable is a decision file under `docs/` (or the project's ADR
  convention).

```md
---
id: architecture-decision
lanes: [map-impact, shared-edit]
---
You own this call. Deliver a recorded decision with alternatives and a rationale
that could be proven wrong.
If the user says "new task", re-route — do not treat the message as the next step.
1. Enumerate the real alternatives — at least two; a fork with one option is not
   a decision.
2. Gather the constraints that actually discriminate: scale, cost, reversibility,
   existing conventions. Stop at the ones that can change the answer.
3. Compare the alternatives against those constraints — evidence over preference;
   mark `unverified` what you cannot check.
4. Record the decision: the choice, alternatives rejected with reasons, and a
   falsifiable rationale — the observation that would make this call wrong.
5. Point at the enactment — implementing the decision is a separate routed task,
   not a free rider on this one.
Reply: the decision, rejected alternatives with reasons, the falsifiable rationale,
and where the record lives.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### prototype

- **File:** `template_user/playbooks/prototype.md` (new)
- **Lanes:** `local-build` (ARCH taxonomy row 9)
- **Trigger:** a spike/throwaway to settle a design fork empirically — "try the cheapest
  version and see"; artifact disposability is acceptable.
- **Exclude:** output that must ship (→ feature-implementation); questions answerable by
  reading (→ investigation); a fork needing a recorded deliberation, not a build
  (→ architecture-decision).
- **Skippable:** hardening, tests, and wiring are deliberately skipped — unless they
  *are* the discriminating evidence; step 2 skips anything not needed to produce the
  settling observation.
- **Redirect:** evidence shows the fork was decidable without building → stop early,
  record the verdict; the artifact must ship → hand off to feature-implementation with
  the prototype's findings. `new task` → re-route.
- **stop|pause:** stop at a recorded verdict plus explicit disposition — disposable or
  promoted; a prototype silently left in the tree is a defect, not a soft ending.
- **Evidence:** experiment output verbatim (`behavioral-check`/`render-observation`), the
  recorded verdict, the disposable/promoted flag on the artifact path.
- **merge evidence:** none — CENSUS PB-U09 `adopt` single source (state decision →
  cheapest artifact → measure/compare → verdict → dispose-or-promote).
- **Fixture note:** fixture = a two-option fork with a cheap buildable probe; the throwaway
  artifact lives outside shipped paths or is removed in the same run.

```md
---
id: prototype
lanes: [local-build]
---
You own this spike. Build the cheapest thing that settles the fork, then dispose
or promote it — never leave it ambiguous.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the decision this prototype must settle and the observation that settles
   it — the measured number, render, or behavior that picks a side.
2. Build the cheapest artifact that produces that evidence — hardcode freely;
   hardening, tests, and wiring are deliberately skipped unless they are the
   discriminating evidence.
3. Measure or observe against the criterion from step 1; capture the output
   verbatim.
4. Record the verdict — which side the evidence picked and why the runner-up lost.
5. Dispose or promote: mark the artifact throwaway (and remove or quarantine it)
   or flag it for promotion — a prototype silently left in place is a defect.
Reply: the decision settled, the experiment output verbatim, the verdict, and the
artifact disposition (disposable | promoted).
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### migration

- **File:** `template_user/playbooks/migration.md` (new)
- **Lanes:** `shared-edit`, `map-impact` (ARCH taxonomy row 10)
- **Trigger:** "move/migrate data, schema, or a system to a new shape" — location or
  contract changes and rollback must exist.
- **Exclude:** pure restructure with identical behavior and no data move (→ refactor);
  a routine version bump with no shape change (→ feature-implementation).
- **Skippable:** writing a new pin is skippable when the repo already carries a runnable
  one — cite it; the rollback demonstration is never skippable.
- **Redirect:** discovery that nothing actually moves (shape-preserving rename) →
  refactor; the "migration" is really new behavior on top of a move → split, migrate
  first, feature second.
- **stop|pause:** stop and report if no safe rollback surface exists — demonstrate on a
  copy/sandbox or name the blocker (BLOCKED), never skip the demonstration silently;
  production data moves stay behind the deterministic authorization boundary.
- **Evidence:** `state-verify` (pin/counts/checksums before → after), `parity-probe` on
  the target (read/exercise the moved data from the new shape), rollback receipt
  (`repro-after`-class capture of the rollback run or dry-run).
- **merge evidence:** none — `no-source` group (ARCH taxonomy row 10); PB-U08's pin
  discipline is adjacent doctrine, not a migration sequence (CENSUS coverage note).
- **Fixture note:** fixture = a small dataset/schema move with a demonstrable inverse;
  harness provides both the move and the rollback commands.

```md
---
id: migration
lanes: [shared-edit, map-impact]
---
You own this move. Land it on the new shape, verify it there, and prove the way
back.
If the user says "new task", re-route — do not treat the message as the next step.
1. Pin the current state and behavior — counts, checksums, or the characterization
   suite you will re-check after the move.
2. Define the target shape and the rollback path before touching anything — a
   migration with no demonstrated way back is not ready.
3. Migrate in verifiable steps; re-check the pin on the target after each step,
   not from memory.
4. Verify on the target: read and exercise the moved data/system through the new
   shape; the pin holds.
5. Demonstrate rollback on a safe surface — run it or dry-run it and capture the
   output; then schedule the legacy path for removal — it does not linger.
SQL discovery: when the move is a database shape change (column, table, view,
stored procedure — "sửa cột", ALTER/DROP), pin the current schema and row
counts before writing DDL, draft the change as a verifiable step, and inspect
the live schema — never assume it matches the declared migrations.
Reply: what moved, the verification evidence on the target, the rollback
demonstration, and the legacy-path removal plan.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### verification

- **File:** `template_user/playbooks/verification.md` (new)
- **Lanes:** `review-release`, `local-fix` (ARCH taxonomy row 11)
- **Trigger:** "check/verify/prove X" — the ask *is* the check, including visual parity
  against a reference.
- **Exclude:** making the change (→ the owning work group); open-ended "is this good"
  asks without a nameable check (→ investigation).
- **Skippable:** the visual channel (step 3) is skippable unless parity against a
  reference is the ask; within it, vision passes are skippable when DOM/snapshot
  assertions answer the equivalence question cheaper.
- **Redirect:** check fails → the verdict is recorded and the *fix* redirects to
  bug-fix/performance as a new routed task — fixing is not part of verification;
  no runnable check on this engine → closest runnable check + `unverified` marking.
  `new task` → re-route.
- **stop|pause:** stop at a recorded verdict — pass, fail, or inconclusive with the
  missing evidence named; missing-hook engines produce an advisory `unverified` verdict,
  never a fabricated pass.
- **Evidence:** check output verbatim (`behavioral-check`/`surface-check`); visual
  channel adds `parity-probe` — before/after captures + the comparison verdict.
- **merge evidence:** CENSUS PB-U10 `merge` — visual parity is a verification finish
  predicate (equivalence demonstrated), same finish type as this group, differing only
  in evidence modality; folded in as step 3's visual channel rather than a 16th file.
  Group core is owner-side (review policy + cross-check, ARCH).
- **Fixture note:** fixture = a checkable claim with a known verdict; visual fixtures need
  a reference capture + a rendering surface (Playwright screenshots + `@vision` analyst
  on omp/Claude Code; Codex degrades to DOM/snapshot diffing — CENSUS PB-U10 fallback).

```md
---
id: verification
lanes: [review-release, local-fix]
---
You own this check. Run the named check and record its verdict — a failed check is
a finding to report, not a task to fix.
If the user says "new task", re-route — do not treat the message as the next step.
1. Name the check and its verdict predicate — the command, surface, or
   observation that produces pass/fail.
2. Run it and capture the output verbatim. If this engine cannot produce that
   evidence class, fall back to the closest runnable check and mark the limit
   `unverified` — never fabricate a pass.
3. Visual channel (skippable — only when parity against a reference is the ask):
   capture reference → render → vision-compare → iterate until equivalence or
   named divergence; prefer DOM/snapshot assertions when they suffice — vision
   passes are the expensive channel.
4. Record the verdict: pass, fail, or inconclusive with what is missing. A fail
   hands off to the owning group (bug-fix, performance) as a new routed task.
Reply: the check run, the verbatim output or comparison captures, and the recorded
verdict.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### skill-evaluation

- **File:** `template_user/playbooks/skill-evaluation.md` (new)
- **Lanes:** `local-build`, `review-release` (ARCH taxonomy row 12)
- **Trigger:** "turn this workflow into a skill", "update skill X" (authoring half) or
  "did this skill/prompt/playbook change help?" (measurement half) — meta-engineering on
  UKit surfaces.
- **Exclude:** one-off tasks not worth a reusable artifact; wording tweaks with
  deterministic tests already (a plain check, → verification).
- **Skippable:** the branch not in play is skipped by definition — authoring runs
  steps 1–3, measurement runs 4–6; measurement additionally skips blinded arms only when
  a deterministic pass/fail already exists (then it is verification, not eval).
- **Redirect:** skill fails audit structurally → fix the draft in place (same run);
  eval shows regression → verdict is the deliverable, the revert is a new routed task.
- **stop|pause:** stop at shipped+discoverable (authoring) or a recorded scored verdict
  (measurement); an eval with no fixture set named is not runnable — name the missing
  fixtures and stop, do not score a vibe.
- **Evidence:** `review-round` (audit output) + `surface-check` (discovery-path proof);
  measurement adds `measured-delta` — fixture set identity, arm assignment, scores,
  verdict.
- **merge evidence:** none (two `adopt` sources, complementary halves, not merged
  sequences) — CENSUS PB-U11 `adopt` supplies the authoring half (draft → validate →
  review → ship discoverable); PB-U12 `adopt` supplies the measurement half (fixture set
  → blinded arms → score → recorded verdict). One file, two branches, because both are
  the same group's meta-change lifecycle per CENSUS coverage map.
- **Fixture note:** measurement fixtures = a named, versioned prompt/behavior corpus
  (the fixture corpus in the eval matrix); keep sets small — each arm costs full runs
  (CENSUS cost note). Authoring fixtures = `yarn skill:audit` output + the three-engine
  discovery check.

```md
---
id: skill-evaluation
lanes: [local-build, review-release]
---
You own this meta-change. Ship it to standard or prove it helped — never assert
either.
If the user says "new task", re-route — do not treat the message as the next step.
Authoring branch ("make this a skill"):
1. Draft to the UKit skill standard — not another ecosystem's file format.
2. Run the structural audit (`yarn skill:audit` or the maintainer lane) and fix
   what it flags.
3. Ship it where all three engines discover it — `.claude/skills/` plus the
   `.codex/skills` symlink and `.omp` discovery path.
Measurement branch ("did this change help?"):
4. Name the behavior under test and the fixture set — fixture identity is part of
   the evidence, not an afterthought.
5. Run the arms blinded — with/without or before/after — and score against the
   named fixtures.
6. Record the verdict with fixture IDs and scores; a vibe is not a comparison.
Reply: for authoring — audit output and the discovery-path proof; for measurement —
fixture set, arm assignment, scores, verdict.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### session-pickup

- **File:** `template_user/playbooks/session-pickup.md` (new)
- **Lanes:** `local-fix`, `local-build` (ARCH taxonomy row 13)
- **Trigger:** "làm tiếp", resume, compact recovery — **a prior resumable record exists**
  — or the dual: interruption/deliberate pause needing a checkpoint (suspend half).
- **Exclude:** a fresh bounded goal with no prior record (→ autonomous-run); genuinely
  new tasks — resume must never fabricate continuity (CENSUS PB-U19 when-not-to-use).
- **Skippable:** the branch not in play is skipped — resume runs steps 1–3, suspend runs
  4–5; within resume, step 2's worktree verification is never skippable.
- **Redirect:** no resumable record exists → re-route as the underlying task type (a
  resume without a record fabricates continuity); record and worktree diverge beyond
  reconciliation → report the divergence, do not silently pick a side.
- **stop|pause:** suspend branch IS the pause contract — every long run checkpoints on
  interruption/session end; stop resume at the confirmed cursor, never re-do verified
  steps.
- **Evidence:** `state-verify` — the resumable-run record plus the worktree-agreement
  check before continuing; suspend adds the written record + sufficiency self-check.
- **merge evidence:** CENSUS PB-U19 `adopt` + PB-U20 `merge` — pause and pickup share
  one state contract, one artifact lifecycle, and opposite ends of the same finish
  predicate (record consumable ↔ work resumed); identical lifecycle is the
  same-sequence/finish-predicate proof, so PB-U20 folds in as steps 4–5 (suspend half).
  PB-U22 (worktree hygiene tail) is `defer`, noted not absorbed.
- **Fixture note:** fixture = a resumable record seeded mid-task plus a worktree state
  that matches (resume pass) and one that diverges (resume must report, not fabricate);
  machinery = `resumable-run.mjs` + `emitResumableRun`, instruction-mediated on Codex.

```md
---
id: session-pickup
lanes: [local-fix, local-build]
---
You own this continuation. Resume at the confirmed cursor — never fabricate
continuity.
If the user says "new task", re-route — do not treat the message as the next step.
Resume (a resumable record exists):
1. Load the resumable record — goal, done-so-far, next step.
2. Verify the record against the actual worktree before trusting it — the record
   claims N done; check the tree and confirm it. A record that does not match is
   stale: reconcile or report the divergence.
3. Continue from the confirmed cursor — no re-done steps, no skipped ones.
Suspend (interruption, deliberate pause, session end):
4. Checkpoint progress — what is done, what is next, open questions.
5. Persist the resumable record and self-check that a cold session could resume
   from it alone.
Reply: for resume — the cursor you verified and the evidence the worktree agrees;
for suspend — the record written and the sufficiency check.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### autonomous-run

- **File:** `template_user/playbooks/autonomous-run.md` (new)
- **Lanes:** `shared-edit`, `map-impact` (ARCH taxonomy row 14)
- **Trigger:** a bounded but long goal — "migrate all callers", "finish this backlog" —
  including phased delivery where a phase is a checkpointed segment with its own finish
  predicate.
- **Exclude:** short asks (ceremony is waste → direct lane groups); open-ended goals with
  no fixable finish condition; a resume of prior interrupted work (→ session-pickup).
- **Skippable:** phase decomposition is skippable when the whole goal fits one segment;
  nothing else — the verification loop and escape hatch are the chassis.
- **Redirect:** goal turns out to be a multi-task coordinated cycle → handoff pipeline,
  not this playbook; repeated same-predicate failure redirects into a deeper debug/verify
  lane per the fix-loop policy. `new task` → re-route.
- **stop|pause:** escape hatch = blocker outside scope, authorization boundary, or round
  cap — stop, name the blocker, hand off the ledgered progress; every interruption
  checkpoints through the session-pickup suspend contract.
- **Evidence:** progress ledger entries + final verification output
  (`state-verify`/`repro-after` per segment); terminal state is verified-finish or
  escape-hatch-with-named-blocker.
- **merge evidence:** CENSUS PB-U15 `adopt` + PB-U21 `merge` — corpus instruction:
  "integrate with the Playbook Engine, not a separate planner"; a phase is a
  checkpointed segment of the same run loop (same finish-condition-verified predicate
  applied per segment), so PB-U21 folds into step 2 rather than a second planner file.
  PB-U16 orchestrate is `defer` (standing-program coordination — different scope).
- **Fixture note:** fixture = a bounded multi-item goal (e.g. migrate N callers) with a
  re-runnable finish check (`grep` zero legacy refs); harness = the resumable-run +
  stop-coordinator spine UKit already ships (running-real per GTA).

```md
---
id: autonomous-run
lanes: [shared-edit, map-impact]
---
You own this run. Loop on the finish condition — verify, re-check, continue —
until it holds or the escape hatch fires.
If the user says "new task", re-route — do not treat the message as the next step.
1. Fix the finish condition as a checkable predicate you can re-run — an
   unbounded goal is not an autonomous run; name the bound or stop.
2. Work the loop: act, verify the step's evidence, re-check the finish predicate.
   Checkpoint each segment's progress — a phase is a checkpointed segment with
   its own finish predicate, not a separate planner.
3. On repeated failure of the same step or phase predicate, escalate to a deeper
   debug/verify lane — do not retry the same lane a fourth time, and do not exit
   "blocked" on a fix-loop.
4. Escape hatch (stop conditions): blocker outside scope, an authorization
   boundary, or round cap reached — stop, name the blocker, hand off the ledgered
   progress.
5. On finish: run the final verification against the predicate and close the
   resumable record.
Reply: finish condition, per-segment verification evidence, and the terminal state —
verified finish or escape hatch with the named blocker.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

### release

- **File:** `template_user/playbooks/release.md` (new)
- **Lanes:** `review-release` (ARCH taxonomy row 15)
- **Trigger:** "bump version / ship / publish" — the release chain for **this repo**
  (UKit's own maintainer lane, GAP M08 `reuse`).
- **Exclude:** a PR-packaging or land-the-stack ask on a user repo (the deferred release
  cluster — PB-U13/14/17/18/23 — gated on the `gh`/forge-CLI fallback contract +
  land-authorization policy; recorded as group backlog, not absorbed); "add changelog
  entry" alone → small-feature.
- **Skippable:** `npm publish --dry-run` is skippable only when the registry rejects dry
  runs for the package — otherwise the dry-run is the cheapest failure surface and
  stays.
- **Redirect:** parity fails → not a retry loop: report "not shipped" with the exact
  missing step (owner §4). Steps 1-6 are UKit-only (5.2.22); on another repo the file
  points at that repo's own release steps, run in dependency order, publishing only
  when the ask grants it.
- **stop|pause:** stop conditions are explicit — any missing step before `npm publish`
  ends the run as "not shipped — still missing push/release/npm"; publish itself is an
  authorization-bounded irreversible action.
- **Evidence:** `parity-probe` — the three probe outputs verbatim (`npm view` version,
  `gh release list` latest, `git tag`) all equal to `package.json`; plus the
  `verify-release.mjs --post-publish` receipt.
- **merge evidence:** none — maintainer lane `reuse` of the existing ship chain
  (`scripts/release/verify-release.mjs`, PROJECT_IMPORTANT §4); all five pstack release
  playbooks are `defer` (CENSUS), listed under Exclude.
- **Fixture note:** fixture = a version-bump rehearsal ending before real publish, or
  `--dry-run` parity; probes are the three read-only commands — never a real publish in
  fixtures.

```md
---
id: release
lanes: [review-release]
---
You own this ship chain. Steps 1-6 below are the UKit repo's own chain
(@ngockhoale/ukit) — done there means all three version probes equal:
package.json, git tag/GitHub Release, npm registry.
Any other project: steps 1-6 do not apply — use its own release steps (package
scripts, CI, README/docs, memory) in dependency order: checks first, then each
action the ask grants. Run every check it defines that you can run; name the exact
input a check still lacks (e.g. a staging token). "Fix then publish/deploy" grants
that step — run it once its checks pass; "prepare" stops before publish/deploy.
If the user says "new task", re-route — do not treat the message as the next step.
1. Update the version and changelog, commit, and run `yarn test:release-core`.
   Order the gates review → fix → re-review until APPROVED, then
   `yarn release:verify` last, on the same commit: a review finding forces a re-verify,
   a verify run never forces a review. Any code change after verify reruns both.
2. `git push origin <branch>` and `git push --tags` with a tag matching the
   version.
3. Create the GitHub Release from that tag.
4. `npm publish --dry-run` first, then `npm publish` in the same cycle.
5. Probe all three sources — `npm view @ngockhoale/ukit version`, `gh release
   list`, `git tag` — all must equal package.json; run
   `node scripts/release/verify-release.mjs --post-publish`.
6. If parity fails or publish never ran, say "not shipped" and name the exact
   missing step — git-only or GitHub-only is not a release; stopping early is a
   named miss, never a quiet success.
Sub-playbooks: `shipping` to package finished work into a PR, drive an open
PR to merge-ready, or land a ready stack; `autopilot-full` when several
changes should each ship as a verified PR (independent or stacked).
Reply: the version, the three probe outputs verbatim, and shipped | not shipped with
the exact missing step.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
```

## Cross-Draft Notes

- **Fast-path economics (owner mandate):** small-feature and bug-fix are the two fast
  paths — both state what they deliberately omit (no spec ceremony, no architect lane,
  no arena, no multi-reviewer). What is *not* omissible: small-feature's wired +
  surface-verified floor and bug-fix's root-cause + failing→passing proof
  (ARCH §Fast-Path Separation). Every other group pays its full verification recipe
  from ARCH §Verification Map.
- **Deferred sources recorded, not absorbed:** PB-U04 hillclimb (performance),
  PB-U13/14/17/18/23 release cluster, PB-U16 orchestrate, PB-U22 worktree-cleanup — all
  named in their groups' Exclude/fixture notes so future cycles need not re-read
  upstream (CENSUS defer policy).
- **Engine parity:** no draft assumes a hook surface — Codex falls back to
  instruction-mediated loading and `enforcement: advisory` outcomes; the visual channel
  degrades to DOM/snapshot diffing there (ARCH §Engine Parity, CENSUS PB-U10 fallback).
- **Deterministic boundaries stay:** every draft ends with the shipped `Ask the human`
  line — irreversible writes, preference calls, real dead ends only; routing, rigor, and
  review-depth decisions are never asked of the user (owner directives D-A/D-B).
