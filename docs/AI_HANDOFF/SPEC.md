# SPEC — C83 pstack-mechanisms→UKit advisor study (docs/research only)

## 1. Problem and context

`docs/pstack/` contains a large prior research corpus (`uKit_pstack_Master_v6.md` ~18.4k lines, F001–F130
capabilities, M01–M07 roadmaps, SPEC-* docs) describing mechanisms pstack uses to steer agents:
intake+playbook routing, evidence-based investigation, rigor-tiered design, verification maps,
independent review, eval harnesses, hillclimb tuning, autonomous runs, release verification,
role-based model routing. That corpus was written against an earlier UKit state. Cycle 82 shipped
Agent-VM phase 2 (3.2.0) and decisionRuntime stages are in shadow mode — the corpus may be stale.

The user needs a **fresh, evidence-anchored advisor study**: which of the 10 candidate pstack
mechanisms UKit already has (and in what real state), which are worth adopting, in what order, and
exactly what work that implies — plus three owner-mandated additions:

- **Small-feature fast path** — natural "create X doing Y" requests produce a wired, verified
  feature without spec/design ceremony; distinct from the bug-fix fast path.
- **Review decision policy** — "is one more verification round needed?" decided from checkable
  signals at checkpoints and before declaring done, never from self-declared confidence.
- **Adaptive cross-check** — verification *depth* decided per change-risk × implementer-reliability ×
  evidence-quality, configurable per role/model × project; the rigor dimension of the review policy.

This cycle produces **docs only**. No product code, no default changes, no flag flips, no publish.

## 2. Goals

- A ground-truth audit of UKit's current runtime path whose every claim is anchored to
  `path:symbol` or a pasted command+output, classified per module and per engine
  (Claude Code / Codex / omp).
- A gap analysis of the 10 candidate mechanisms + the 3 owner additions (13 rows), each ending in an
  explicit reuse/fix/wire/replace/drop decision with a falsifying experiment.
- A unified architecture spec (IDs, task contract, state machine, evidence schema, done criteria,
  rigor selection, 3-engine parity, safety boundary, fast-path separation, review decision policy,
  adaptive cross-check matrix, anti-bloat).
- A phased roadmap with measurable gates, an executable backlog, and an eval/test-matrix design.
- A consolidated advisor report + `docs/pstack/STATUS.md` pointer update.

## 3. Non-goals

- NO product code changes (nothing under `src/`, `scripts/`, `.claude/`, `template_project/`,
  `bin/`, `package.json`).
- NO changes to defaults, config values, feature flags, `.ukit/storage/config.json`.
- NO releases, pushes of product code, or npm publish.
- NO new implementation of any pstack mechanism — this cycle only decides and designs.
- NO re-citing historical baselines (1 telemetry record, 0 memory records, 22.2% join) as current —
  they must be re-measured.
- Nothing else pending: INDEX was empty at Phase 0 sweep; no stale tasks, no `docs/TASKS.md`,
  WIP = only the RUN.md cursor.

## 4. User journeys

- Owner reads `ADVISOR_REPORT.md` → sees per-mechanism decision + phase plan + backlog → picks a
  phase to fund. Unhappy path: a mechanism marked `unverified` in audit → gap analysis MUST carry
  it as `unverified` and its backlog entry is an *investigation* task, not a fix task.
- Future planner imports `TASK_BACKLOG.md` → each entry is already in executable format
  (§5 format) → drops straight into a later handoff cycle.
- Evaluator runs `EVAL_MATRIX.md` → has concrete cases, metrics and arm-assignment rules → can
  build the eval harness without re-deriving the design.
- Implementer facing a "create a login form" request → the arch spec's fast-path section defines
  exactly when ceremony applies and when it doesn't — including which cross-check depth applies.

## 5. Functional requirements

- FR-001: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` traces the production call path — engine
  adapters → router → skill/agent selection → hooks → execution ledger → verification/completion
  gate → telemetry → memory → self-improve — with a per-module status table using exactly:
  `running-real | coded-not-wired | config-only | docs-only | unverified`. Every claim carries
  `path:symbol` or pasted command+output. Status is stated **per engine** (Claude Code, Codex, omp);
  no inferring one engine's behavior from another's.
  - Given: current `main` at HEAD.
  - When: executor traces each path segment.
  - Then: doc exists; every table row has an anchor; unverifiable claims say `unverified`.
  - Error cases: a path segment that cannot be resolved → row marked `unverified` + reason, never guessed.
- FR-002: `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` re-measures route↔outcome join stats, telemetry
  record counts and memory record counts from live `.ukit/storage/` (observability,
  cache/exec-ledger, memory dirs), pastes the exact commands + outputs, and restates the
  historical baselines (1 telemetry record / 0 memory records / 22.2% join) explicitly labelled
  *historical*.
- FR-003: `docs/pstack/c82/GAP_ANALYSIS.md` covers all 10 mechanisms in the advisor brief §2 **plus 3
  owner-mandated rows — small-feature fast path, review decision policy, adaptive cross-check**
  (13 rows total; details in §6 Frontend). Each entry has fixed fields: pstack source evidence
  (file+section; `none — owner-mandated` allowed for the three additions), UKit equivalent status
  (from TASK-001/002 findings), real user gap, decision (`reuse | fix | wire | replace | drop`),
  minimal design sketch, cost estimate, failure modes, falsifying experiment. Additionally, each
  routing-relevant row (fast path, review policy, cross-check, mechanism 1 intake/playbook) must
  explicitly answer: **does UKit today conflate the direct/fast path with the handoff pipeline?**
- FR-004: `docs/pstack/c82/UNIFIED_ARCH_SPEC.md` contains: stable IDs (task/run/session/route/attempt);
  task contract; module boundaries (router, decision-plane, Agent-VM, adapter, verification,
  ledger, observability, memory, self-improve); state machine including
  `INCONCLUSIVE | BLOCKED | FAILED | VERIFIED | INTERRUPTED` + resume; evidence schema; done
  criteria split (sync pre-reply vs background post-session); rigor selection by risk; honest
  3-engine parity incl. missing-hook fallbacks; safety boundary (model proposes within
  code-allowed set; authorization deterministic); anti-bloat rule; **plus four mandated sections:**
  - **(a) Fast-path separation** — small-feature fast path vs bug-fix fast path: different
    done-criteria (bug fix proves old failure gone; feature proves new behavior appears and works).
  - **(b) Review decision policy** — evaluated at important checkpoints and before declaring done:
    minimum inputs (original request, inferred done-criteria, diff, file scope, tool/test output,
    behavioral evidence, agent-stated assumptions, fix-retry history, model×task-type track record
    once joined outcome data exists); finite action outputs `Finish | Run targeted check |
    Independent review | Escalate | Inconclusive` (each non-Finish action names the exact check or
    exactly what the reviewer must verify); suspicion-signal catalogue (request details never
    cross-checked in diff; change wider than goal; component not wired into usage flow;
    verification claimed with no output; tests checking only implementation details; many tool
    errors; repeated fixes of same bug; important unconfirmed assumptions); safety boundary (no
    self-declared confidence as sole basis — a decision model MAY rank next-check actions within a
    finite allowed set, but safety conditions and evidence confirmation stay deterministic);
    calibration plan (log review-request reasons, confirmed findings, escaped defects, useless
    reviews, latency, cost; start with explainable rules; learn per-model/project/task thresholds
    only after outcomes join; small random-sampling audit rate on passed tasks); **≥10 concrete
    scenarios**, each with observed signals, decision, named next check, stop rationale — including
    both a simple task needing a cross-check and an apparently-complex task where evidence is
    already sufficient to stop.
  - **(c) Adaptive cross-check** — the verification-depth dimension of (b). Two independent
    decisions: implementation depth (small work uses fast path, no spec/long architecture process)
    and verification depth (an extra cross-check round may apply even on fast path when the
    implementing model has low measured reliability, the task lacks real-run evidence, or the
    change contains error-prone logic). Policy configurable per **role/model × project**. This is a
    verification-level policy, NOT a default judgment that any model is always weak — actual
    quality measured from UKit's own outcome data adjusts policy over time. Lean small-task
    cross-check rules: reviewer gets original request + diff + needed context files + run evidence
    (never just the agent's summary); short checklist (request satisfied; component wired into
    usage flow when needed; empty/error/interaction states correct; no convention break or
    old-behavior regression); findings only — concrete file/location, impact, reproduction, no
    vague aesthetic demands; prefer a reviewer of a different model/model-family than the
    implementer — no independent reviewer available → runnable behavioral checks + honest stated
    limit; a model re-reading its own answer is NOT independent review; one round default-sufficient
    for small tasks, expand only on critical finding, failing check, or post-fix bugs remaining;
    no infinite blocking — round cap, timeout, `INCONCLUSIVE`, report verified-vs-not; track
    true-finding rate, escaped defects, latency, cost per implementer–reviewer pair to decide when
    cross-check pays. Required: the matrix **change-risk × implementer-reliability × evidence-quality**
    with **≥3 illustrated cases** — (a) small task by trusted model + good checks; (b) small task
    by model needing oversight; (c) high-risk task even by strong model — each naming who checks,
    what, and the end condition.
  - **(d) Routing taxonomy — handoff is NOT the universal path** — a section distinguishing
    `direct/fast path` from `handoff pipeline` triggers: simple end-user operations (small asks,
    trivial edits, one-off actions) run directly in-session — no handoff ceremony, no task files,
    no worktree; handoff-fullstack is reserved for work that genuinely needs it (multi-task
    cycles, gated changes). The floor that applies EVEN on the fast path: bug fixes require
    identified+reviewed root cause (not symptom-patching) and a failing-before→passing-after
    proof; features require working-slice evidence. Verification depth then scales with risk per
    the adaptive cross-check matrix — handoff is a routing decision, not a verification quality bar.
- FR-005: `docs/pstack/c82/PHASED_ROADMAP.md` has exactly 5 phases in brief order
  (measurement foundation → task contract + minimal playbooks → verification map + evidence gate →
  review/eval/hillclimb → autonomous run + release verification). Each phase: hypothesis, scope,
  smallest experiment, measurable acceptance, GO/NO-GO gate, rollback, per-engine impact, cost
  estimate. Fast path, review policy + cross-check, and routing-taxonomy work get explicit phase
  placement. Every threshold marked `proposed` with a stated baseline-measurement method — no
  arbitrary numbers.
- FR-006: `docs/pstack/c82/TASK_BACKLOG.md` entries use the fixed format (ID | title | type
  [confirmed-bug-fix | foundation-fix | investigation | new-capability] | spec-ref |
  depends-on | acceptance | size). Confirmed-bug/foundation fixes are a separate section from new
  capabilities; where root cause is unproven the entry is `investigation` and precedes any fix
  entry; entries prefer end-to-end slices; ≥1 entry covers fast-path design + eval criteria
  (including the routing-taxonomy/handoff-trigger definition); ≥1 entry covers review-policy
  design (signals + calibration + scenario table); ≥1 entry covers adaptive cross-check (policy
  matrix + per-role/model×project config schema + outcome tracking).
- FR-007: `docs/pstack/c82/EVAL_MATRIX.md` covers: small+risky case per first playbooks, ambiguous
  prompts, no-code tasks, unreproducible bugs, flaky tests, missing hooks, interrupted sessions,
  concurrent runs, missing outcomes; baseline-vs-proposed comparison; metrics (correct completion,
  done-claims lacking evidence, route-outcome join by engine, false blocks, latency, tokens,
  storage, resume success); **measured failure modes: "unnecessary escalation to heavy workflow"
  (fast path), unnecessary review loops, missed defects, false blocks, review cost vs caught
  defects, escaped-defect rate, unnecessary-review rate (review policy + cross-check)**;
  anti-test-soi rules; blind arm assignment where feasible. Simple-ops cases must measure that
  they do NOT receive handoff overhead (latency, cost, unnecessary-ceremony metric); bug-fix cases
  must measure that even on the fast path they produce identified root cause +
  failing-before→passing-after regression evidence.
- FR-008: `docs/pstack/c82/ADVISOR_REPORT.md` consolidates per-mechanism decisions + phase plan +
  backlog summary into a readable report; `docs/pstack/STATUS.md` gains a dated C83 pointer block.
  No other existing pstack file is modified.

## 6. Fullstack scope

### Backend
N/A — docs only. Audit tasks *read* backend sources: entry points under `bin/ukit`, `src/cli/`,
`src/core/` (observability/adapters/*, memory/*, reviewPanelAggregate.js, skillProfile.js,
gatewayProbe.js), `src/decision/`, `src/learning/`, `src/skill/`, hooks under `.claude/` +
`template_project/.claude/`, `.ukit/storage/` (observability, cache/exec-ledger, memory).
### Database / schema / migrations
N/A — storage is read-only inspected; schema descriptions go in the audit doc.
### API contract
N/A.
### Frontend UI and state

**Small-feature fast path (owner requirement):**
1. Infer scope + done criteria from request + repo conventions; routine choices (file name, style,
   component split, state pattern) decided by agent.
2. Deliver a *usable* slice — everything needed for the component to appear/work, not an unwired file.
3. Verify per changed surface — UI: run app and observe render/interaction if a harness exists;
   pure function: concrete input-output cases; **build-pass alone proves nothing**.
4. Escalate to deep design workflow only for: multi-screen scope, public API, persistent data,
   authorization, complex state architecture, hard-to-reverse change.
5. Unspecified detail with clear repo convention → follow it and state the assumption; ask the user
   only when choices diverge into materially different product behavior.
6. Evaluate on real "create X doing Y" requests: usable-feature rate, time-to-done,
   unnecessary-question count, cost, verification evidence.

**Review decision policy + adaptive cross-check + routing taxonomy (owner requirements):** see
FR-004(b)/(c)/(d) — the arch spec carries the normative sections; the gap-analysis rows decide
adoption (including the "does UKit conflate direct path with handoff pipeline?" check); the eval
matrix measures them.

### Integration
Doc dependencies only: GAP_ANALYSIS consumes audit+measurement; ARCH_SPEC consumes gap decisions;
BACKLOG + EVAL_MATRIX consume arch spec; ROADMAP consumes backlog + eval matrix; ADVISOR_REPORT
consumes all.
### Security and permissions
Deliverables must not leak secrets: audit quotes config only after redacting credential-shaped
values; safety boundary sections keep authorization deterministic (non-model) in both the runtime
boundary and the review policy (model ranks within a finite allowed set only).
### Performance
N/A — docs. Cost estimates appear in gap analysis + roadmap + eval metrics.
### Observability / logging
FR-002 measures the existing observability pipeline; no changes.
### Deployment and rollback
Docs only; rollback = revert the doc commit. Roadmap phases each carry a rollback entry.

## 7. Data model

New docs under `docs/pstack/c82/` (new dir — marked `(new)`):
`GROUND_TRUTH_AUDIT.md`, `TELEMETRY_MEASUREMENT.md`, `GAP_ANALYSIS.md`, `UNIFIED_ARCH_SPEC.md`,
`TASK_BACKLOG.md`, `EVAL_MATRIX.md`, `PHASED_ROADMAP.md`, `ADVISOR_REPORT.md`.
Modified: `docs/pstack/STATUS.md` (one dated block only). No other writes outside
`docs/AI_HANDOFF/`.

## 8. API contract

N/A — no endpoints. Backlog entry format is the only fixed schema (FR-006).

## 9. UI behavior

N/A — docs.

## 10. Edge cases

- Module status cannot be proven → `unverified`, never inferred (FR-001).
- Engine without a hook surface → parity section records the *fallback*, not an assumed hook.
- Storage dirs empty/absent on this machine → FR-002 reports that as the measurement, with the
  commands shown; it does not substitute historical numbers.
- pstack corpus contradicts current source → current source wins; contradiction noted in the doc.
- Mechanism with no honest adoption case → decision `drop` is a valid, complete answer.
- No independent reviewer available for cross-check → runnable behavioral checks + stated limit;
  self-re-read is not independent review (FR-004c).
- Review policy environment cannot verify → `Inconclusive` action stating the limit honestly.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| doc contract | each deliverable: required section markers present, evidence anchors ≥ floor, forbidden patterns absent (arbitrary thresholds, blank `unverified`) | N/A — doc/research deliverables verified by Verification Commands (grep/file-existence) + `yarn test:release-core` floor per RULES §test-selection; repo has no lint/typecheck script |

## 12. Acceptance criteria

- [ ] All 8 deliverables exist under `docs/pstack/c82/` + STATUS.md block.
- [ ] `grep -cE 'running-real|coded-not-wired|config-only|docs-only|unverified' docs/pstack/c82/GROUND_TRUTH_AUDIT.md` ≥ 9 (one per path segment).
- [ ] GAP_ANALYSIS decision column covers all 13 mechanism rows.
- [ ] Arch spec contains fast-path separation, review decision policy (5 finite actions + ≥10
      scenarios), adaptive cross-check (matrix + ≥3 cases), and routing-taxonomy
      (direct path vs handoff triggers) sections.
- [ ] Roadmap has 5 `### Phase` blocks each containing `GO/NO-GO` and `proposed` thresholds.
- [ ] Eval matrix contains `unnecessary escalation`, `escaped-defect`, `unnecessary-review` modes,
      all 9 required case classes, and a simple-ops-no-handoff-overhead metric.
- [ ] No diff under `src/`, `scripts/`, `.claude/`, `template_project/`, `bin/` (`git status`).
- [ ] `yarn test:release-core` green at cycle end.

## 13. Migration / upgrade steps

N/A — docs only.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Where do deliverables live? | `docs/pstack/c82/` new subdir | Brief allows planner placement; flat corpus already has 20+ files — a dated cycle dir keeps 8 related docs grouped and linkable from STATUS.md. |
| Audit machine data thin — still measure? | Yes; report what the machine actually holds | FR-002 treats empty storage as the honest measurement, not a reason to re-cite baselines. |
| Fast path — separate mechanism row or folded into M01? | Separate row + dedicated arch-spec section | Owner requirement: fast-path verification differs from bug-fix (new behavior appears vs old failure gone); folding would blur the distinct done-criteria. |
| Review decision policy — new mechanism or part of pstack mechanism (5)? | Separate row; cross-referenced to mechanism 5 | The gap is in *trigger* logic (when to verify), not review execution; merging would hide that. |
| Adaptive cross-check — part of review policy or separate row? | Separate row, specified as the review policy's rigor dimension | Owner frames two independent decisions (implementation depth vs verification depth); separate row keeps the matrix + config schema visible. |
| Backlog before or after roadmap? | Backlog (TASK-005) before roadmap (TASK-007) | Roadmap phases need concrete entries to size experiments and GO/NO-GO gates. |
| Thresholds in roadmap | Marked `proposed` + baseline method | Brief forbids arbitrary numbers. |
| Routing taxonomy — gap row or arch-spec only? | Arch-spec section (d) + explicit conflation check inside the 3 mechanism rows | Owner asks gap analysis to *check* conflation; the check lives inside the affected rows rather than as a 14th row. |
| Model tier for this cycle | `devin/swe-2` plans, standing Model-Tier Guard Override (human-approved since C52) applies | Single-model host; identical to C78/C79/C81 precedent — separation preserved via independent subagents. |

## 15. Review checklist

- [x] Mọi FR testable (Given/When/Then hoặc command).
- [x] Mọi layer fullstack được cover hoặc ghi N/A có lý do.
- [x] Không còn instruction mơ hồ — every FR names exact file + required markers.
- [x] Dependencies giữa các phần đã ghi rõ (§6 Integration).
- [x] Phase 0 sweep: INDEX empty, no stale task files, no `docs/TASKS.md`, WIP = only RUN.md cursor — nothing legacy to fold in.
