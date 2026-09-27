# TASK-006 — Eval matrix + routing/behavior fixtures

- Status: `pending_review`
- Size: `M`
- Owner: `omp:task Exec006-3`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-011, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Design the eval harness and the fixture corpus inside one file (they share the routing table):
`EVAL_MATRIX.md` — `## Case Corpus` with ≥15 cases covering all work-group classes,
baseline-vs-proposed comparison on the same fixture, metric definitions, measured failure modes
(unnecessary escalation, unnecessary review loops, escaped defects, false blocks, review cost vs
caught defects, simple-ops handoff overhead), anti-test-soi rules, blind arm assignment — and a
`## Fixture Corpus` section holding the prompt→route→steps→evidence→outcome matrix incl.
confusable pairs + cross-check cases + the 2 worked sequences.

## Target Files

- `docs/pstack/c82/EVAL_MATRIX.md` (new) — eval design + `## Fixture Corpus` section in one file.
- Read-only inputs: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`,
  `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md`, `docs/pstack/c82/GAP_ANALYSIS.md`.

## Progress

<!-- append milestone entries per RULES.md -->

- 2026-09-27T12:07:07+0700 · milestone: EVAL_MATRIX.md written — 28 cases, all 15 work groups, metrics + failure modes + arm assignment + fixture corpus + both worked sequences; all doc-contract greps green; last-green: Verification Commands 1-5 · files: docs/pstack/c82/EVAL_MATRIX.md, docs/AI_HANDOFF/tasks/TASK-006.md · drift: none

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Case Corpus` + `## Metrics` + `## Failure Modes` + `## Arm Assignment` + `## Fixture Corpus` + `## Worked Sequences` sections | `test -f` + `grep -q` ×6 pass | TASK-004/010 outputs on disk |
| 2 | doc-contract-edge | ≥15 eval cases, all work groups covered | `grep -c '^| *E-'` ≥ 15 AND `grep -qiE` each of: `small.risky`, `ambiguous`, `no-code`, `unreproducible`, `flaky`, `missing hook`, `interrupt`, `concurrent`, `missing outcome`, plus ≥1 case naming each of the 15 work groups | doc written |
| 3 | doc-anti-pattern | required failure modes + metrics | `grep -qiE 'unnecessary escalation'` AND `escaped.defect` AND `unnecessary.review` AND `handoff overhead\|unnecessary.ceremony` all hit; metrics list includes `correct completion` + `done-claims lacking evidence` + `route-outcome join` | doc written |
| 4 | doc-contract-edge | rigor specifics + fixtures | `grep -qiE 'root cause'` AND `failing.before\|regression` hit inside bug-fix case rows; `## Fixture Corpus` contains ≥2 `confusable` rows and ≥1 `cross-check` case; both worked sequences present (`danh sách có tìm kiếm`, `nút Save`) each step annotated with a real engine event/caller or `new adapter` | doc written |
| 5 | doc-anti-pattern | no implementation-mirroring tests | `grep -qiE 'implementation.mirror\|not internal'` hit; blind/randomized arm assignment addressed | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/EVAL_MATRIX.md && for s in '## Case Corpus' '## Metrics' '## Failure Modes' '## Arm Assignment' '## Fixture Corpus' '## Worked Sequences'; do grep -q "$s" docs/pstack/c82/EVAL_MATRIX.md || echo "MISSING: $s"; done
grep -c '^| *E-' docs/pstack/c82/EVAL_MATRIX.md                                     # >= 15
for c in 'small' 'ambiguous' 'no-code' 'unreproducible' 'flaky' 'missing hook' 'interrupt' 'concurrent' 'missing outcome'; do grep -qi "$c" docs/pstack/c82/EVAL_MATRIX.md || echo "MISSING CASE: $c"; done
grep -qiE 'unnecessary escalation' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'escaped.defect' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.review' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'handoff overhead|unnecessary.ceremony' docs/pstack/c82/EVAL_MATRIX.md
grep -qiE 'root cause' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'blind|random' docs/pstack/c82/EVAL_MATRIX.md && grep -c 'confusable' docs/pstack/c82/EVAL_MATRIX.md && grep -q 'danh sách' docs/pstack/c82/EVAL_MATRIX.md && grep -qi 'nút Save' docs/pstack/c82/EVAL_MATRIX.md
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] ≥15 eval cases; all 15 work groups covered; baseline-vs-proposed runs on the same fixture;
      fast-path cases measure usable-feature rate, time-to-done, unnecessary-question count, cost,
      verification evidence.
- [ ] Review-policy + cross-check failure modes measurable (cost vs caught defects, escaped-defect
      rate, unnecessary-review rate).
- [ ] Simple-ops cases assert NO handoff overhead; bug-fix cases assert root cause + regression
      proof even on fast path.
- [ ] No implementation-mirroring tests — cases assert user-visible outcomes; blind arm assignment
      (or honest infeasibility note + randomized assignment + fixed rubric) present.
- [ ] `## Fixture Corpus`: every work group has ≥1 fixture row; confusable pairs + cross-check
      triggers included; both worked sequences annotate real engine events/callers or mark
      `new adapter`.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-010

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` state machine, review-policy
  actions, cross-check matrix, routing-taxonomy triggers, routing decision table, verification
  map; `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` playbook IDs + step lists;
  `docs/pstack/c82/GAP_ANALYSIS.md` decisions.
- Produces: `docs/pstack/c82/EVAL_MATRIX.md` `## Metrics` table (metric name + definition +
  measurement point) — consumed by TASK-007 (GO/NO-GO gates reuse metric names) and TASK-008;
  `## Fixture Corpus` — consumed by TASK-008 and future executor cycles implementing the catalog.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
"Anti-test-soi" = rules preventing the eval from gaming itself: no evaluating on the tuning set,
frozen case corpus before arms run, no cherry-picking successful replays. Blind arm assignment is
preferred; if engine constraints make true blinding impossible, state that and use randomized
assignment + fixed rubric. Round-2: fixtures folded into this file as `## Fixture Corpus` (SPEC
§14) — the fixture matrix's `expected route` column must match TASK-004's routing decision table
verbatim; the two worked sequences are the brief's exact prompts — keep the Vietnamese text so
the fixtures stay copy-paste runnable.

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp task
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec006-3
SUMMARY: Wrote docs/pstack/c82/EVAL_MATRIX.md — eval harness design + fixture corpus in one
  file: ## Case Corpus (28 cases E-01..E-28 covering all 15 work groups, all brief edge
  classes, confusable pairs incl. cross-check fire/suppress pair), ## Metrics (18 metrics
  with name/definition/measurement-point for TASK-007 gates), ## Failure Modes (all brief
  modes incl. unnecessary escalation, escaped defect, unnecessary review, handoff overhead,
  review cost vs caught defects), ## Arm Assignment (Arm A baseline vs Arm B proposed on the
  same frozen corpus; scorer-side blinding feasible, executor blinding honestly infeasible
  → randomized assignment + fixed rubric; 8 anti-test-soi rules), ## Fixture Corpus
  (F-01..F-23, prompt→route→steps→evidence→outcome; expected-route cells quote the ARCH
  routing decision table verbatim; expected-steps cite DRAFTS ordinals), ## Worked
  Sequences (WS-1 'tạo component danh sách có tìm kiếm' + WS-2 'fix nút Save không hoạt
  động' — every step annotated with the real engine event/caller per engine or marked
  'new adapter' with its BL- ID).
TEST_PLAN_FOLLOWED: task §Test Cases — doc-contract checks only (no code-under-test);
  pre-write marker = file absent (RED confirmed by `test -f` failure before write).
FILES_CHANGED:
  - docs/pstack/c82/EVAL_MATRIX.md: new deliverable (all sections above)
  - docs/AI_HANDOFF/tasks/TASK-006.md: status in_progress→pending_review, owner, Progress milestone, this report
  - docs/AI_HANDOFF/INDEX.md: TASK-006 row status → pending_review
TESTS_ADDED:
  - none (doc/research deliverable; doc-contract checks run via Verification Commands)
VERIFICATION:
  command: all six Verification Commands run verbatim in the worktree
  result: doc-contract commands all PASS; yarn test:release-core exit 1 — environmental only
  output_excerpt: |
    sections: all 6 required ## sections present, no MISSING lines
    grep -c '^| *E-' → 28 (>=15); all 9 case-class greps hit (small, ambiguous, no-code,
      unreproducible, flaky, missing hook, interrupt, concurrent, missing outcome)
    failure-mode greps: unnecessary escalation / escaped.defect / unnecessary.review /
      handoff overhead|unnecessary.ceremony — all hit
    rigor greps: root cause + blind|random hit; confusable count = 19; both Vietnamese
      prompts present
    work-group coverage: all 15 playbookIds appear inside E-rows (grep per group = 0 misses)
    yarn test:release-core: Test Files 43 failed | 369 passed; Tests 77 failed | 5683 passed
      — ALL failures are environment artifacts of the worktree: missing generated files
      (CLAUDE.md, AGENTS.md, .codex/README.md, .omp/, .ukit/README.md registry entries),
      template↔live byte parity on absent installed twins, realpath guards against the
      symlinked node_modules (worktree had no node_modules; symlinked to main's to run).
      Identical failure class as TASK-005's recorded environmental baseline; zero failures
      reference EVAL_MATRIX or any doc under docs/pstack/c82/. Docs-only diff cannot affect
      product tests.
ISSUES: worktree lacks installed/generated artifacts so release-core cannot go green in-tree;
  the env-note symlink node_modules → main repo is left in place so reviewer re-runs work
  (node_modules is gitignored — not part of the diff).
HANDOFF_TO_REVIEWER: yes — Status set to pending_review in INDEX.md; executor model
  devin/swe-2, reviewer must differ per host capability.
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: task §Verification Commands 1-5 re-run verbatim + `yarn test:release-core` in main tree
  result: doc-contract greps all PASS (sections 6/6; E-rows 28 ≥15; all 9 case classes; failure-mode + rigor greps hit; confusable=19); release-core 8 fail/5916 — ALL pre-existing CLAUDE.md/AGENTS.md render byte-parity drift (DOC-102/DOC-104), zero touch docs/pstack or this task's files
TEST_PLAN_COVERAGE: all-followed — all 5 §Test Cases doc-contract checks verified by direct re-run; RED_OUTPUT acceptable (doc deliverable, pre-write `test -f` absence is the documented RED marker)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/pstack/c82/EVAL_MATRIX.md:248 — WS-1 intake cites `settings.json:77` for UserPromptSubmit; that line is the PreToolUse Edit|Write command in shipped files (live .claude/settings.json:127-132; template .claude/settings.json:130). Correct anchor: :130 (template) / :132 (live).
    - file: docs/pstack/c82/EVAL_MATRIX.md:252 — WS-1 s02 cites `settings.json:130` for PreToolUse Edit|Write; that line is the UserPromptSubmit command (template :77, live :79). The two citations are swapped.
    - file: docs/pstack/c82/EVAL_MATRIX.md:267 — WS-2 s05 cites `route-task.mjs:1875-1877` for "deterministic tier-bump fallback semantics"; those lines are the M07 decision-shadow comment. The real deterministic fallback consumers are route-task.mjs:1614-1643 (per TASKS BL-018). Wrong code anchor; right mechanism name.
    - file: docs/pstack/c82/EVAL_MATRIX.md:255 — `unverified` subagent consumption echoes ARCH's term; hostCapabilities.yaml:22 actually says `subagents: { state: unknown }`. Inherited ARCH drift, not a new error — flag for TASK-008/011 to reconcile terminology.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor==reviewer model (devin/swe-2) expected on this single-model host per PLAN.md §Model-Tier Guard Override (since C52); independence preserved via subagent separation + fresh re-run — doc-contract commands re-run, DRAFTS step ordinals + ARCH Path cells + TM baselines + ARCH scenario/case labels verified directly; 4 citation-precision defects found that greps can't catch. Release-core failures are a pre-existing repo defect (stale rendered artifacts committed pre-range) — unrelated to this docs-only diff; flag for the wave-boundary pass.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
