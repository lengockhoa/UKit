# C82 PSTACK_PLAYBOOK_CENSUS — all 23 pstack playbooks (PB-U01..U23)

Cycle: C83 wave 2 / TASK-009 · Base: `main` @ f158c829 · Worktree: `.worktrees/task-009` @ 7a2a69a8.
Feeds: TASK-004 (taxonomy + adopted set), TASK-005 (wiring backlog), TASK-010 (drafts reuse census
fields), TASK-011 (integration matrix `source path` column).

Field notes:

- The corpus (`§551 Full 23-Playbook Intake`, lines 14937–15598) ships only Purpose + uKit mapping +
  Status per playbook. **Mandatory sequence / Finish condition / Evidence expected below are derived
  from the corpus purpose text** — they are this census's minimal reconstruction, not verbatim upstream
  prose; TASK-010 drafts may refine them.
- **Cost** = per-invocation token/latency cost of *running* the playbook (owner economics mandate),
  not implementation effort.
- Decision vocabulary is census-specific: `adopt | merge | defer | drop` — intentionally different
  from the mechanism-level `reuse|fix|wire|replace|drop` in TASK-003; keep both verbatim.
  `merge` = fold into an existing UKit playbook file or a sibling playbook in the same work-group
  file (merge allowed only where trigger/sequence/finish-predicate evidence matches, per SPEC §1).
- Corpus status mapping used: `ADOPT|ADOPT CORE` → `adopt`; `ADAPT` → `merge`;
  `ADOPT LATER|LATER|LATER / EXPERIMENT` → `defer`; ADOPT-HIGH-VALUE → `adopt` (flagged).
- UKit equivalent cells name only paths verified present in this worktree at HEAD, else `none`.
  Module-status anchors cite `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (`## Module Status`, TASK-001).

## Access Record

- Corpus accessed: **2026-09-27**.
- Primary source: `docs/pstack/uKit_pstack_Master_v6.md`, section `# 551. Full 23-Playbook Intake`,
  playbook blocks at lines 14937–15598; coverage map `# 552` lines 15602–15649.
  File last touched by commit `73dc5bab` (2026-09-22, "handoff: checkpoint before implement —
  pstack docs rewrite"); read at worktree HEAD `7a2a69a8`.
- Companion indexes: `docs/pstack/MASTER_INDEX.md` (generated inventory baseline 2026-09-23),
  `docs/pstack/TRACEABILITY.md` (F018/F020 playbook-overlay/resume items, M04 destination).
- Upstream ecosystem reference (named in corpus at line 15719):
  `https://github.com/cursor/plugins/blob/main/pstack/` — the Cursor pstack plugin repo is the
  origin of these 23 playbooks; "Cursor-specific dependency" cells below flag surfaces that exist
  there but not necessarily in UKit's three engines (Claude Code / Codex / omp).
- UKit-side anchors: `template_user/playbooks/{bug-fix,issue-implementation}.md` (the only two
  shipped playbooks), `src/core/userPlaybooks.js` (playbook loader, `ukit playbook list|show`,
  **integration exists but narrow** — router consumes `.ukit/playbooks/*.md` via `resolveWorkflowPolicy` (route-task.mjs:5584) for the 2 builtin policies only; GROUND_TRUTH_AUDIT gap #4 corrected),
  `template_project/.claude/skills/` (skill surfaces cited per row).

## Census

### PB-U01 — Investigation

- Corpus status: `ADOPT` · corpus lines 14937–14966.
- Purpose: read-only investigation — how something works, why it exists, are assumptions true.
- Trigger / example: "how does X work", "why does Y exist", validating an assumption before acting.
- Mandatory sequence: frame question → gather evidence read-only → classify evidence (observed vs
  inferred) → answer or mark unresolved.
- Finish condition: question answered with cited evidence, or assumptions explicitly confirmed /
  falsified; no repo mutation.
- Evidence expected: `path:symbol` anchors / pasted command output per claim; explicit
  `unverified` where unresolvable.
- Cost: medium — read-heavy, no build/test runs.
- When not to use: when the user asked for a change (route to implementation groups), or when a
  repro exists already (route to bug-fix).
- UKit equivalent: `template_project/.claude/skills/research/` +
  `template_project/.claude/skills/root-cause-tracing/` (skills exist; no investigation *playbook*
  in `template_user/playbooks/`); `src/index/taskRouting.js` + `query-index.mjs` supply the
  index-first evidence lane.
- Cursor dependency → fallback: none (pure read-only loop; engine-agnostic).
- Work-group: investigation.
- Decision: adopt.
- Reason: corpus ADOPT; fills a real UKit gap (no investigation playbook among the 2 shipped);
  cheap, high-frequency group; reuses existing research/root-cause skills as building blocks.

### PB-U02 — Bug Fix

- Corpus status: `ADOPT CORE` · corpus lines 14968–14990.
- Purpose: reproduce → root cause → minimal fix → runtime evidence.
- Trigger / example: a defect report or observed wrong behavior on a reachable surface.
- Mandatory sequence: reproduce on the same surface → binary-search hypotheses until one survives →
  smallest fix that kills the mechanism → verify the original repro now passes.
- Finish condition: original failing repro passes on the same surface; rejected hypotheses recorded.
- Evidence expected: failing-then-passing repro output verbatim; root-cause mechanism named.
- Cost: medium-high — repro + verify cycles dominate.
- When not to use: for new-behavior requests (feature groups) or pure explanation asks
  (investigation).
- UKit equivalent: `template_user/playbooks/bug-fix.md` (already implements this sequence:
  reproduce → binary-search → minimal fix → same-surface verify → keep rejected hypotheses);
  supporting skill `template_project/.claude/skills/systematic-debugging/`.
- Cursor dependency → fallback: none.
- Work-group: bug-fix.
- Decision: merge.
- Reason: UKit already ships a playbook with the same trigger/sequence/finish-predicate
  (`bug-fix.md` steps 1–5 ≈ corpus sequence verbatim); nothing new to adopt — fold any missing
  pstack emphases into the existing file rather than create a second bug playbook.
- Escalation note (owner directive #3, 2026-09-27): the hypothesis loop + recorded rejections is
  the census's clearest carrier of escalate-on-repeated-failure — a fix→still-broken→fix loop IS
  the named trigger ("fast becoming sloppy"); after N rejected hypotheses the playbook must route
  into a deeper unic-decision-backed debug+verify lane automatically, not retry the same lane.

### PB-U03 — Performance

- Corpus status: `ADOPT` · corpus lines 14993–15016.
- Purpose: measured slowness → trace cause → baseline → improve → compare.
- Trigger / example: a concrete latency/throughput/memory complaint with a measurable symptom.
- Mandatory sequence: capture baseline measurement → trace the cause → make the improvement →
  re-measure on the same harness → accept only on measured delta.
- Finish condition: post-change measurement on the same harness beats the baseline by a stated
  margin; regression surfaces re-checked.
- Evidence expected: before/after numbers with the exact measurement commands.
- Cost: high — at least two full measurement passes plus a diagnostic trace.
- When not to use: when slowness is not yet measured (route to investigation first), or for
  sustained metric-climbing programs (that is PB-U04 hillclimb).
- UKit equivalent: `none` — closest is domain-narrow
  `template_project/.claude/skills/sql-optimization-patterns/` (EXPLAIN ANALYZE lane, not a general
  perf playbook); `src/core/observability/` measures UKit's own hooks, not the user's code.
- Cursor dependency → fallback: none (perf harness is repo tooling, not editor surface).
- Work-group: performance.
- Decision: adopt.
- Reason: corpus ADOPT; distinct finish predicate (measured delta) from both bug-fix and hillclimb;
  no UKit equivalent exists — real coverage gap for a frequent ask type.

### PB-U04 — Hillclimb

- Corpus status: `ADOPT LATER` · corpus lines 15019–15055.
- Purpose: sustained scientific optimization — one metric, one target, hypothesis loop, before/after,
  accept or reject each change.
- Trigger / example: "keep improving metric X toward target Y" standing programs.
- Mandatory sequence: pin metric+target+measurement → propose one hypothesis → measure →
  accept/reject → repeat until target or budget exhausted.
- Finish condition: target reached or explicit budget/stop criterion exhausted; every iteration's
  accept/reject recorded.
- Evidence expected: a per-iteration ledger of hypothesis → measurement → verdict.
- Cost: very high per program — N measurement iterations; each iteration ≈ one PB-U03 pass.
- When not to use: for a single measured perf issue (PB-U03) — corpus is explicit that
  `Performance Fix != Hillclimb`.
- UKit equivalent: `none` (no metric-loop machinery; `src/learning/selfImprove.js` tunes UKit
  config, not user metrics).
- Cursor dependency → fallback: none.
- Work-group: performance (secondary coverage alongside PB-U03).
- Decision: defer.
- Reason: corpus ADOPT LATER; high per-invocation cost with low demand frequency; needs an
  iteration-ledger surface (exec-ledger could host it) that is cheaper to add after the core
  adopted set lands — defer, keep the concept captured.

### PB-U05 — Runtime Forensics

- Corpus status: `ADOPT` · corpus lines 15058–15088.
- Purpose: live symptom — memory leak, idle CPU, glitch, hang, unexpected runtime state; input is
  live instrumentation.
- Trigger / example: "the app hangs after ~10 min", "memory climbs until OOM", a misbehaving
  running process.
- Mandatory sequence: attach/observe the live process → capture live evidence (samples, heap,
  handles) → isolate the state anomaly → hand a named mechanism to fix work.
- Finish condition: the live anomaly is explained by captured runtime evidence (the *forensics*
  finish; the fix itself is a follow-on bug-fix/perf run).
- Evidence expected: instrumentation output (heap snapshots, CPU samples, open handles) tied to the
  observed symptom.
- Cost: medium-high — live captures + observation windows.
- When not to use: when the artifact is already captured offline (PB-U06), or when a deterministic
  repro exists (bug-fix).
- UKit equivalent: `template_project/.claude/skills/debugging-toolkit/` covers runtime-bug
  investigation generally but ships no dedicated live-forensics playbook — count as partial;
  UKit's own forensics (`src/core/agentRuntime/diagnostics.js`) target UKit internals.
- Cursor dependency → fallback: none for the concept (OS instrumentation via Bash);
  Cursor's integrated process inspection would be convenience only — fallback is
  `ps`/`sample`/`heap`/`dtrace`/`node --inspect` over shell.
- Work-group: runtime-forensics.
- Decision: adopt.
- Reason: corpus ADOPT; live-symptom input is a distinct trigger from both bug-fix (reproducible
  defect) and trace forensics (captured artifact); plausible high-value gap.
- Escalation note (owner directive #3): RELEVANT — live forensics is the natural escalation
  *destination* when bug-fix retries exhaust hypotheses against an unreproducible defect
  ("still broken" loop → capture live evidence instead of guessing); annotate in the
  runtime-forensics group per directive.

### PB-U06 — Trace Forensics

- Corpus status: `ADAPT` · corpus lines 15091–15122.
- Purpose: analyze a captured artifact — cpuprofile, trace, spindump, heap snapshot.
- Trigger / example: user drops a `.cpuprofile`, trace file, spindump, or heap snapshot.
- Mandatory sequence: identify artifact type → load with the matching analyzer → extract the
  anomaly signature → produce mechanism + evidence handoff.
- Finish condition: artifact read, anomaly localized, mechanism named with citations into the
  artifact.
- Evidence expected: the artifact itself + derived readings (hot frames, dominators, blocked
  threads).
- Cost: medium — single-pass artifact analysis, no live loop.
- When not to use: live symptoms (PB-U05); no artifact provided.
- UKit equivalent: `none` (no artifact-forensics playbook or skill).
- Cursor dependency → fallback: upstream may lean on editor-integrated profile viewers; fallback is
  CLI analyzers (`node --prof-process`, `speedscope`, `lldb`/`sample` for spindumps,
  `jmap`/`heapsnapshot` parsers) invoked over Bash — engine-agnostic.
- Work-group: runtime-forensics.
- Decision: merge.
- Reason: corpus ADAPT; same work-group and same *shape* of finish predicate as PB-U05 (anomaly →
  named mechanism + evidence) — differs only in input channel (captured artifact vs live process);
  fold into the runtime-forensics playbook as an input-branch, per SPEC §1 merge rule (same
  sequence skeleton, same finish type, evidence recorded here).

- Escalation note (owner directive #3): RELEVANT — same role as PB-U05 for captured-artifact
  input: when fix retries fail and a trace/profile exists, escalate into artifact forensics
  rather than another blind fix attempt.

### PB-U07 — Feature

- Corpus status: `ADOPT CORE` · corpus lines 15124–15144.
- Purpose: new or changed behavior built from an explicit data shape.
- Trigger / example: "add X doing Y" with an articulated contract/data shape; larger than the
  owner-mandated small-feature fast path.
- Mandatory sequence: state the done predicate → name the data shape + organizing structure →
  implement smallest change → verify against the predicate on the real artifact → widen once to
  named impact surface.
- Finish condition: new behavior demonstrably appears and works on the real surface (distinct from
  bug-fix's "old failure gone").
- Evidence expected: the checkable predicate + evidence it now holds (test/repro output).
- Cost: high — full build + verify cycle.
- When not to use: trivially small asks (small-feature fast path), defects (bug-fix), spikes
  (prototype).
- UKit equivalent: `template_user/playbooks/issue-implementation.md` — same predicate-first
  sequence (its steps 1–6 mirror the corpus sequence almost verbatim); lanes `[local-build,
  shared-edit, map-impact]` already cover the feature lane set.
- Cursor dependency → fallback: none.
- Work-group: feature-implementation.
- Decision: merge.
- Reason: `issue-implementation.md` already encodes this playbook; the feature-implementation work
  group should extend that file (or rename to the group name) rather than fork a second
  implementation playbook — same trigger/sequence/finish evidence per merge rule.

### PB-U08 — Refactoring

- Corpus status: `ADOPT CORE` · corpus lines 15147–15172.
- Purpose: behavior-preserving structural change; strong requirement: pin behavior first.
- Trigger / example: "extract/rename/restructure X" where observable behavior must not change.
- Mandatory sequence: pin current behavior (tests/characterization checks) → apply the structural
  change in verifiable steps → re-run the pin after each step → migrate every caller before
  deleting the old surface.
- Finish condition: the pinned behavior suite is green with the new structure in place and zero
  legacy callers remain (clean cutover).
- Evidence expected: the behavior pin (pre-existing or characterization tests) green before AND
  after; caller-migration sweep output.
- Cost: medium-high — pinning + stepwise re-verification.
- When not to use: when behavior change is intended (feature/bug-fix), or for exploratory
  restructuring with no pin available (investigate first).
- UKit equivalent: `none` as a playbook; partial coverage via principle skills
  `template_project/.claude/skills/principle-migrate-callers-then-delete-legacy-apis/` and
  `principle-sequence-verifiable-units/` — these supply the sequence doctrine but not a playbook.
- Cursor dependency → fallback: none.
- Work-group: refactor.
- Decision: adopt.
- Reason: corpus ADOPT CORE; the "pin behavior first" predicate is materially different from
  feature's "new behavior appears"; UKit's principle skills already encode the doctrine — the
  playbook wraps them, cheap to land, high frequency.

### PB-U09 — Prototype

- Corpus status: `ADOPT` · corpus lines 15175–15199.
- Purpose: cheap disposable experiment to settle a design fork empirically; "a decision tool, not
  necessarily production code."
- Trigger / example: two candidate designs/APIs and the fastest way to pick is to try one; throwaway
  spike before committing.
- Mandatory sequence: state the decision the prototype must settle → build the cheapest artifact
  that produces evidence → measure/compare → record the verdict → dispose or promote explicitly.
- Finish condition: the design fork is settled by observed evidence; artifact explicitly marked
  disposable or promoted.
- Evidence expected: the experiment output + the recorded decision; the artifact path flagged
  throwaway.
- Cost: low-medium — deliberately minimal build, one measurement.
- When not to use: when the answer is already knowable by reading (investigation), or when the
  output must ship (feature).
- UKit equivalent: `none`.
- Cursor dependency → fallback: none.
- Work-group: prototype (primary); also the only source playbook adjacent to architecture-decision
  (settling design forks) — see Work-Group Coverage note.
- Decision: adopt.
- Reason: corpus ADOPT; a real, recurring ask type with no UKit surface; cheap; its explicit
  "disposable" finish predicate prevents prototype work silently shipping.

### PB-U10 — Visual Parity

- Corpus status: `ADOPT` · corpus lines 15202–15230.
- Purpose: pixel/visual equivalence between implementations, or between reference and result;
  four-core mapping `vision → inspect · code → modify · vision → compare`.
- Trigger / example: porting a UI and requiring the result to visually match a reference
  (screenshot, Figma, prior implementation).
- Mandatory sequence: capture reference image → inspect → modify → re-render → vision-compare →
  iterate until equivalence or named divergence.
- Finish condition: vision pass confirms equivalence, or remaining diffs are listed and accepted.
- Evidence expected: before/after captures + the comparison verdict (screenshots as artifacts).
- Cost: medium-high — every iteration costs a render + vision pass (vision tokens are expensive;
  keep iterations bounded).
- When not to use: non-visual changes; where DOM/snapshot assertions are sufficient (cheaper).
- UKit equivalent: `none` as a playbook; building blocks exist —
  `template_project/.claude/skills/webapp-testing/` (Playwright lane) and the vision tier
  (`ukit-vision-analyst` agent routing, `.omp/RULES.md` §6 `@vision` lane) supply capture+compare
  primitives.
- Cursor dependency → fallback: upstream assumes a built-in vision/screenshot surface (Cursor
  agent vision); fallback = Playwright screenshots + `@vision`-tier analyst agent on omp /
  Claude Code vision input; on Codex (no confirmed vision surface) degrade to DOM/snapshot
  diffing and mark the cell degraded.
- Work-group: verification.
- Decision: merge.
- Reason: corpus ADOPT, but visual parity is a *verification finish predicate*, not a standalone
  work type — the vision→modify→compare loop is the verification playbook's visual evidence
  channel. Fold into the verification playbook (per merge rule: same finish type — equivalence
  demonstrated — differing only in evidence modality); keeps one verification file, and the
  15-group catalog has no dedicated "visual" group.

### PB-U11 — Authoring a Skill

- Corpus status: `ADOPT` · corpus lines 15233–15259.
- Purpose: create or modify a reusable skill — validate structure, review, ship; corpus caveat:
  use UKit's own skill standard, not Cursor's file format blindly.
- Trigger / example: "turn this workflow into a skill", "update skill X".
- Mandatory sequence: draft to UKit skill standard → structural validation → quality review →
  ship/register in the engine-visible skill dir.
- Finish condition: the skill validates against the standard and is discoverable by the engines
  (symlinked `.codex/skills`, `.claude/skills`, `.omp` discovery).
- Evidence expected: audit output + review record.
- Cost: medium.
- When not to use: one-off tasks not worth a reusable artifact.
- UKit equivalent: `template_project/.claude/skills/skill-quality/` (authoring-quality checklist) +
  `sharing-skills/` (upstream contribution path) + maintainer audit lane
  `src/skill/auditSkill.js` + `scripts/skill/audit-skill.mjs` (`yarn skill:audit`) — partial
  coverage exists, no playbook ties it together.
- Cursor dependency → fallback: upstream format = Cursor plugin `SKILL.md`; UKit already ships the
  cross-engine fallback (shared `.claude/skills/` + `.codex/skills` symlink + omp discovery per
  GROUND_TRUTH_AUDIT engine-adapter rows) — no additional dependency.
- Work-group: skill-evaluation.
- Decision: adopt.
- Reason: corpus ADOPT; authoring and evaluation are the meta-engineering pair for this group —
  adopt as the authoring half of the skill-evaluation playbook's scope (PB-U12 supplies the
  measurement half); UKit standard already differs from Cursor's, matching the corpus caveat.

### PB-U12 — Eval

- Corpus status: `ADOPT — HIGH VALUE` · corpus lines 15262–15292.
- Purpose: measure the effect of a skill/prompt/playbook/routing/principle change via blinded
  evaluation.
- Trigger / example: "did this skill/prompt change make things better?" — any UKit-behavior edit
  whose value is empirical.
- Mandatory sequence: define the measured behavior + fixture corpus → run arms (with/without or
  before/after, blinded) → score → record verdict + fixture identity.
- Finish condition: a scored comparison over a named fixture set exists and is recorded (not a vibe
  check).
- Evidence expected: fixture set identity, arm assignment, scores, verdict.
- Cost: high — each arm costs full runs over the fixture set; keep fixture sets small and targeted.
- When not to use: trivial wording changes; changes with deterministic pass/fail tests already.
- UKit equivalent: `src/core/experiments/deliberation.js` + `src/core/experiments/dynamicWorkflow.js`
  exist but are `coded-not-wired` by design ("evaluated by fixtures", GROUND_TRUTH_AUDIT Module
  Status "Experiments" row); fixture discipline precedent in `tests/consistency/` + self-improve's
  qualityComparison (`src/core/agentRuntime/qualityComparison.js`, shadow lane). No playbook.
- Cursor dependency → fallback: none (fixture harness is repo tooling); upstream Cursor plugin
  conventions irrelevant — UKit evals run on its own fixtures.
- Work-group: skill-evaluation.
- Decision: adopt.
- Reason: corpus marks it HIGH VALUE and it is the measurement spine for the whole playbook program
  (it is how UKit proves playbooks help — owner north-star requires cost/quality justification);
  the eval playbook also becomes the executor of the roadmap's evidence gates.

- Escalation note (owner directive #3): RELEVANT as the measurement backstop — evals are how
  UKit verifies the escalated debug lane actually fixed the loop (fix→still-broken history is a
  recorded suspicion signal, not a vibe); pairs with the review decision policy's
  "repeated fixes of same bug" signal in SPEC §5 FR-004c.

### PB-U13 — Babysit

- Corpus status: `LATER` · corpus lines 15295–15324.
- Purpose: drive a PR/stack toward merge-ready — CI status, review comments, conflicts.
- Trigger / example: an open PR with red CI or review threads to resolve.
- Mandatory sequence: read CI + review state → fix failures/comments → push → re-check until
  merge-ready.
- Finish condition: PR reports merge-ready (CI green, threads resolved, no conflicts).
- Evidence expected: CI status + review-thread state snapshots per round.
- Cost: medium-high — CI polling latency dominates; N review rounds.
- When not to use: before a PR exists; when CI/review access is unavailable.
- UKit equivalent: `none` (review lanes exist — `code-review` skill, handoff review commands — but
  no CI/review-loop playbook).
- Cursor dependency → fallback: upstream depends on a Git/CI provider connector with PR+check-run
  visibility; fallback = `gh` CLI (`gh pr checks`, `gh pr view`, review threads via API) or `git`
  + forge REST — all engines can reach the same surface through Bash; on Codex the playbook still
  works since it is helper/CLI-mediated, not hook-dependent.
- Work-group: release.
- Decision: defer.
- Contract: RCC-01 (`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`).
- Reason: corpus LATER; real value but gated on provider connectivity and repo permissions; lands
  naturally after the release group gets its first adopted playbook (PB-U23 family), and the gh-CLI
  fallback keeps it engine-portable when it does.

### PB-U14 — Shipping

- Corpus status: `LATER` · corpus lines 15327–15354.
- Purpose: independently verify a green stack and land verified contiguous changes; distinct from
  babysit (make merge-ready) — shipping is verify + land.
- Trigger / example: a stack of ready PRs/changes that must be landed in order with independent
  verification.
- Mandatory sequence: verify each unit independently → confirm stack contiguity → land in order →
  confirm final head.
- Finish condition: head ref contains all intended changes with per-unit verification recorded.
- Evidence expected: per-unit verification receipts + final-head confirmation.
- Cost: medium — verification passes dominate.
- When not to use: single unverified change still in development; repos where the agent lacks land
  permission (authorization stays deterministic/manual per owner safety bound).
- UKit equivalent: `none` for user repos; UKit's *own* release chain exists but is maintainer-only
  (`scripts/release/verify-release.mjs`, npm publish flow in PROJECT_IMPORTANT.md — different
  domain).
- Cursor dependency → fallback: upstream merge/land automation may use provider APIs; fallback =
  `gh pr merge`/`git` operations over Bash, with a hard gate: landing requires explicit user
  authorization (irreversible-write boundary per `.omp/RULES.md`).
- Work-group: release.
- Decision: defer.
- Contract: RCC-01 (`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`).
- Reason: corpus LATER; depends on the same connector surface as PB-U13 plus a stricter
  authorization story; defer until provider fallback + land-authorization policy are designed.

### PB-U15 — Autonomous Run

- Corpus status: `ADOPT` · corpus lines 15357–15380.
- Purpose: long task — keep going, finish condition, verification loop, escape hatch.
- Trigger / example: a bounded but long-running goal ("migrate all callers", "finish this backlog").
- Mandatory sequence: fix the finish condition → work → verify → re-check finish → loop until done
  or hit the escape hatch (blocker outside scope / authorization boundary).
- Finish condition: the stated finish condition verified, or the escape hatch fired with a named
  blocker.
- Evidence expected: progress ledger entries + final verification output.
- Cost: high — long horizon, but bounded by the finish predicate and ledgered resume.
- When not to use: short asks (waste of ceremony), open-ended unbounded goals (no finish condition
  → not autonomous-run).
- UKit equivalent: substantial prior art — `template_project/.claude/ukit/runtime/resumable-run.mjs`
  + `route-task.mjs emitResumableRun` (:2212), the Stop-lane finish evaluator
  `runtime/stop-coordinator.mjs` + `completion-gate.sh`, and the handoff cursor lane
  (`docs/AI_HANDOFF/RUN.md` blocking Stop until `done`/`blocked`) — i.e., the run-loop spine
  exists; a playbook would formalize agent behavior on top.
- Cursor dependency → fallback: none structural — Cursor's long-run agent mode maps onto UKit's
  existing resumable-run + stop-gate machinery; Codex lacks the Stop hook, so the finish-check is
  instruction-mediated there (degraded cell, documented).
- Work-group: autonomous-run.
- Decision: adopt.
- Reason: corpus ADOPT and UKit already owns the hard parts (resumable-run, stop-coordinator,
  handoff cursor); the playbook is a thin behavior layer over running-real machinery — cheap
  adoption, high leverage.

- Escalation note (owner directive #3): the verification loop + escape hatch is the right
  chassis for auto-escalation — a repeated-failure counter belongs inside this loop: after N
  failed fix rounds it must switch lanes (deeper debug+verify), not exit as blocked or keep
  spinning fast.

### PB-U16 — Orchestrate

- Corpus status: `LATER / EXPERIMENT` · corpus lines 15383–15417.
- Purpose: standing multi-workstream program — multi-day, many PRs, many subagents, one coordinator;
  distinct from PB-U15's one bounded goal.
- Trigger / example: an ongoing program of parallel workstreams needing a persistent coordinator.
- Mandatory sequence: decompose into workstreams → assign owners/agents → coordinate merges +
  conflicts → track program state → report.
- Finish condition: program-level acceptance across all workstreams; coordinator closes out.
- Evidence expected: per-workstream ledgers + coordinator decision log.
- Cost: very high — multiplies agent spend across parallel streams; coordination overhead per
  message.
- When not to use: single bounded goal (PB-U15); small parallel tasks that fit one worktree wave.
- UKit equivalent: partial — the handoff pipeline already coordinates waves of worktree executors
  (`.claude/commands/ukit/handoff-fullstack.md`, this very run); no standing-program coordinator.
- Cursor dependency → fallback: upstream assumes durable background agents + cross-agent messaging;
  fallback = UKit's existing worktree + task-file + file-based handoff pattern (proven in this
  cycle) instead of live multi-agent plumbing.
- Work-group: autonomous-run.
- Decision: defer.
- Reason: corpus LATER/EXPERIMENT; highest-cost playbook in the set; UKit's file-based orchestration
  already covers the bounded case — defer until per-stream cost is justified by demand.

### PB-U17 — Autopilot Full

- Corpus status: `LATER` · corpus lines 15420–15441.
- Purpose: independent PRs, one owner per PR, verify merge-ready head, land independently.
- Trigger / example: a set of independent changes that should each become its own verified PR.
- Mandatory sequence: split into independent units → assign owner per PR → verify merge-ready →
  land each independently.
- Finish condition: all units landed as independent verified heads.
- Evidence expected: per-PR verification + land receipts.
- Cost: very high — parallel agent spend + per-PR verification passes.
- When not to use: dependent/stacked changes (PB-U18), single change (feature path).
- UKit equivalent: `none` (no PR-owning agent machinery; worktree executors are one-shot, not
  PR-owning).
- Cursor dependency → fallback: same provider connector as PB-U13/14 plus parallel background
  agents; fallback = sequential worktree waves + `gh` CLI landing (loses parallelism, keeps
  correctness).
- Work-group: release.
- Decision: defer.
- Contract: RCC-01 (`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`).
- Reason: corpus LATER; parallelism is a cost optimization, not a capability — the sequential
  fallback preserves semantics; defer until orchestration (PB-U16) lands since it subsumes the
  coordination need.

### PB-U18 — Autopilot Stack

- Corpus status: `LATER` · corpus lines 15445–15466.
- Purpose: one linear base-branch stack — build + verify each layer, operator reviews/lands.
- Trigger / example: a stacked-PR series on one base branch.
- Mandatory sequence: order the stack → build+verify each layer on its parent → hand to operator for
  review/land.
- Finish condition: stack fully built, each layer verified; operator lands.
- Evidence expected: per-layer verification receipts + stack ordering record.
- Cost: high — N× verify passes, serialized by stack order.
- When not to use: independent changes (PB-U17); single changes.
- UKit equivalent: `none`.
- Cursor dependency → fallback: provider connector for stack metadata; fallback = plain `git`
  branch chaining + `gh pr create --base`; operator landing stays manual (authorization boundary).
- Work-group: release.
- Decision: defer.
- Contract: RCC-01 (`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`).
- Reason: corpus LATER; same deferral cluster as PB-U13/14/17 — needs the connector fallback +
  land-authorization design; captured here so the release group knows its full backlog.

### PB-U19 — Session Pickup

- Corpus status: `ADOPT CORE` · corpus lines 15469–15497; corpus notes it already aligns with
  PlaybookRun state, Evidence Ledger, Decision Ledger, Scope Engine.
- Purpose: resume prior in-flight work.
- Trigger / example: new session continuing a previous task — "làm tiếp", compact recovery,
  interrupted run.
- Mandatory sequence: load the resumable record → reconstruct state (goal, done-so-far, next) →
  verify the record against the actual worktree/files → continue from the confirmed cursor.
- Finish condition: work resumes at the correct continuation point with no re-done or skipped
  steps.
- Evidence expected: the resumable-run record + the state-verification check before continuing.
- Cost: low-medium — a state read + one verification pass; saves re-doing work.
- When not to use: genuinely new tasks (resume must not fabricate continuity).
- UKit equivalent: `template_project/.claude/ukit/runtime/resumable-run.mjs` +
  `route-task.mjs emitResumableRun` (:2212, `running-real` but instruction-mediated) +
  `reinject-context.mjs` (:80-110, PreCompact/`session.compacting` resume) +
  `docs/AI_HANDOFF/` progress-milestone contract — the *state machinery* is running-real; the
  agent-facing pickup playbook is absent.
- Cursor dependency → fallback: none — the machinery is UKit's own; Codex consumes it only via
  instruction-mediated route-task (documented degraded lane per GROUND_TRUTH_AUDIT).
- Work-group: session-pickup.
- Decision: adopt.
- Reason: corpus ADOPT CORE with explicit alignment to already-shipped UKit state; the playbook is
  a thin contract over running-real primitives — highest reuse ratio in the census.

### PB-U20 — Pause Safely

- Corpus status: `ADOPT CORE` · corpus lines 15500–15520.
- Purpose: suspend work, leave resumable state.
- Trigger / example: interruption, session end, deliberate pause before a risky step.
- Mandatory sequence: checkpoint progress (what's done, what's next, open questions) → persist the
  resumable record → verify it is sufficient for a cold resume.
- Finish condition: a resumable record exists that PB-U19's pickup can consume and verify.
- Evidence expected: the written record + a sufficiency self-check.
- Cost: low — one state write at pause time.
- When not to use: nothing — it is the dual of pickup; every autonomous/long run needs it on exit.
- UKit equivalent: same machinery as PB-U19 — `resumable-run.mjs`, exec-ledger
  (`execution-ledger.mjs`), handoff `## Progress` milestone format
  (`src/core/taskProgressGuard.js` parses it) — pause is the write side of the same contract.
- Cursor dependency → fallback: none.
- Work-group: session-pickup.
- Decision: merge.
- Reason: corpus ADOPT CORE, but pause and pickup share one state contract, one file, and opposite
  ends of the same finish predicate (record consumable ↔ work resumed) — merge into the
  session-pickup playbook as its suspend half, per the merge rule (identical artifact lifecycle).

### PB-U21 — Multi-Phase Plan

- Corpus status: `ADAPT` · corpus lines 15523–15545; corpus instruction: integrate with the Playbook
  Engine, not a separate planner system.
- Purpose: task spans phases or stacked PRs.
- Trigger / example: work too large for one run — phased delivery, milestone-gated execution.
- Mandatory sequence: decompose into ordered phases with per-phase finish predicates → execute
  phase-by-phase with checkpoints → carry forward state between phases.
- Finish condition: all phases verified in order; final acceptance met.
- Evidence expected: per-phase verification + the phase ledger.
- Cost: medium planning overhead + N× execution cost.
- When not to use: single-phase work; when decomposition is premature.
- UKit equivalent: `docs/AI_HANDOFF/` pipeline (task files, `## Progress` milestones, INDEX/RUN
  cursor, `src/core/taskProgressGuard.js`) — UKit already runs multi-phase execution; what is
  missing is exposing it as a playbook rather than a maintainer-only pipeline.
- Cursor dependency → fallback: none.
- Work-group: autonomous-run (primary — a multi-phase run is a phased autonomous run); secondary:
  feature-implementation.
- Decision: merge.
- Reason: corpus ADAPT + explicit "integrate with Playbook Engine" — merge the phase-contract into
  the autonomous-run playbook (phase = checkpointed segment of a long run) and reuse the existing
  handoff milestone format rather than build a second planner.
- Escalation note (owner directive #3): PARTIAL — phase checkpoints are natural escalation gates;
  a phase that keeps failing its own finish predicate should escalate into the deeper
  debug+verify lane before the next phase starts, not just retry.

### PB-U22 — Worktree Cleanup

- Corpus status: `LATER` · corpus lines 15548–15574; corpus constraint: cleanup must be
  safety-gated.
- Purpose: safe reclamation of stale/merged worktrees and related local resources.
- Trigger / example: accumulated `.worktrees/*` entries after completed/abandoned runs.
- Mandatory sequence: enumerate candidates → classify (merged / stale / active) → gate on
  no-uncommitted-work + no-active-run → remove only classified-safe entries.
- Finish condition: all stale/merged worktrees reclaimed; nothing active or dirty touched.
- Evidence expected: the classification list + per-entry gate verdict before any removal.
- Cost: low — git porcelain reads + removals.
- When not to use: never run as a blanket sweep — only with the safety gate.
- UKit equivalent: `template_project/.claude/skills/file-organizer/` (cleanup discipline) and
  `repo-maintenance/` exist as skills; no worktree-specific reclamation playbook; the handoff
  pipeline creates the worktrees this would clean.
- Cursor dependency → fallback: none (pure `git worktree` + `git branch --merged`).
- Work-group: session-pickup (workspace-hygiene tail of session continuity — reclaims the
  resources prior sessions spawned); secondary: autonomous-run.
- Decision: defer.
- Reason: corpus LATER + the safety gate is a destructive-operation authorization design that
  deserves its own pass; low urgency — stale worktrees are a cost, not a correctness risk.
  Deferred, not dropped: the handoff pipeline's worktree habit makes this eventually necessary.

### PB-U23 — Opening a PR

- Corpus status: `LATER` · corpus lines 15577–15598.
- Purpose: small ordered commits, conventional title, briefing-style body, ready PR.
- Trigger / example: finished local work that needs packaging into a review-ready PR.
- Mandatory sequence: order/split commits → write conventional title → write briefing body → open
  PR → confirm ready state.
- Finish condition: a PR exists, correctly titled/bodied, in ready state.
- Evidence expected: the PR URL + its title/body.
- Cost: low-medium.
- When not to use: no finished unit of work to package; repos without a PR surface.
- UKit equivalent: `none` (no PR-packaging playbook; maintainer release flow is internal).
- Cursor dependency → fallback: upstream may assume forge integration; fallback = `gh pr create`
  or forge REST over Bash — available on all three engines.
- Work-group: release.
- Decision: defer.
- Contract: RCC-01 (`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`).
- Reason: corpus LATER; simplest of the release cluster and the natural first release playbook to
  implement when the group is built out (its fallback is trivial) — defer with the cluster but mark
  it the group's lead entry.

## Work-Group Coverage

Coverage target: each of the 15 round-2 work groups (SPEC §1) has ≥1 source playbook or an
explicit `no-source` note. Groups marked `no-source` get their playbook from the owner-mandated
additions / UKit-side design in TASK-004, not from pstack.

| Work group | Covering playbooks (decision) | Source status |
|---|---|---|
| small-feature | — | `no-source` — owner-mandated addition (SPEC §1); fast path derives from bug-fix/feature fast lanes, not from any PB-U |
| feature-implementation | PB-U07 (merge) | covered |
| bug-fix | PB-U02 (merge) | covered — escalation-relevant (owner directive #3): fix→still-broken loops must auto-escalate into a deeper debug+verify lane; PB-U02 carries the hypothesis ledger that detects the loop |
| investigation | PB-U01 (adopt) | covered |
| refactor | PB-U08 (adopt) | covered |
| performance | PB-U03 (adopt), PB-U04 (defer) | covered |
| runtime-forensics | PB-U05 (adopt), PB-U06 (merge) | covered — escalation-relevant (owner directive #3): the escalation *destination* group when fast bug-fix fails repeatedly (live capture / artifact analysis instead of blind retry) |
| architecture-decision | PB-U09 adjacent only (settles design forks empirically) | `no-source` — no dedicated upstream playbook; PB-U09 is the decision *tool*, the group still needs its own UKit-side playbook in TASK-004 |
| prototype | PB-U09 (adopt) | covered |
| migration | — | `no-source` — no PB-U covers migration; PB-U08's pin-behavior discipline is the nearest doctrine but is not a migration playbook |
| verification | PB-U10 (merge — visual evidence channel) | covered; the group's non-visual core is owner-side (review decision policy / adaptive cross-check, SPEC §5 FR-004c-d) |
| skill-evaluation | PB-U11 (adopt — authoring half), PB-U12 (adopt — measurement half) | covered |
| session-pickup | PB-U19 (adopt), PB-U20 (merge), PB-U22 (defer — hygiene tail) | covered |
| autonomous-run | PB-U15 (adopt), PB-U16 (defer), PB-U21 (merge) | covered |
| release | PB-U13 (defer), PB-U14 (defer), PB-U17 (defer), PB-U18 (defer), PB-U23 (defer) | covered — all deferred; PB-U23 flagged as the group's lead entry |

Decision tally: **9 adopt** (U01, U03, U05, U08, U09, U11, U12, U15, U19),
**6 merge** (U02, U06, U07, U10, U20, U21),
**8 defer** (U04, U13, U14, U16, U17, U18, U22, U23), **0 drop**.

Downstream notes for TASK-004/005/010/011:

- The `adopt` set (9 playbooks across investigation, bug-fix-adjacent, performance,
  runtime-forensics, refactor, prototype, skill-evaluation, session-pickup, autonomous-run) is the
  recommended first implementation wave — every one reuses running-real UKit machinery per
  GROUND_TRUTH_AUDIT.
- The `defer` cluster concentrates in `release` (5 of 8) — all gated on the same two prerequisites:
  a `gh`/forge-CLI fallback contract and a land-authorization policy. One design unblocks five
  playbooks.
- `merge` decisions (6) all cite the SPEC §1 merge rule inline; TASK-004 must honor or explicitly
  reject each with counter-evidence.
- No playbook was dropped: the corpus intake goal ("capture each concept even if implementation is
  postponed", Master §551) is satisfied by `defer` rows carrying their trigger/sequence so future
  cycles need not re-read upstream.
- Owner directive #3 (escalate-on-repeated-failure): escalation-relevant playbooks are PB-U02
  (loop detection via recorded rejected hypotheses — the trigger), PB-U05 + PB-U06 (the
  escalation destinations for live/captured evidence), PB-U15 (the chassis hosting the
  repeated-failure counter), PB-U12 (measurement backstop proving the escalated lane fixed it),
  PB-U21 (partial — phase checkpoints as escalation gates). The pattern itself is cross-cutting:
  it belongs in the review decision policy (SPEC §5 FR-004c suspicion signals — "repeated fixes
  of same bug" is already listed there) wired into routing, not as a 24th playbook.
